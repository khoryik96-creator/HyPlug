"""The AI worker: claims jobs from the `ai` queue and runs their handlers.

    uv run hiringplug-ai        (settings: HP_AI_* environment variables)

Each job is processed with its job_id, kind, tenant_id and the original
request_id on every log line. A handler's follow-up jobs and the job's
completion are committed together; any exception records a failure, and the
queue retries the job later (or marks it dead after its last attempt).
"""

from __future__ import annotations

import dataclasses
import functools
import logging
import os
import signal
import sys
import threading
import time
from collections.abc import Callable

import psycopg

from . import lane, logs
from .allowance import FEATURE_OF_KIND, Allowance
from .config import Config, ConfigError, load_config
from .contracts import JobKind
from .cv_budget import CvBudget
from .dictation import check as dictation_check
from .dictation import cpp as dictation_cpp
from .dictation import engine as dictation_engine
from .dictation import parakeet as dictation_parakeet
from .dictation import remember as dictation_remember
from .download import GiveUpError, download
from .extraction import DEFAULT_LIMITS, TesseractOcr
from .heartbeat import Heartbeat
from .heartbeat import version as heartbeat_version
from .jobs import (
    DICTATION_KINDS,
    HANDLERS,
    MEANING_KINDS,
    WAITED_KINDS,
    WHISPER_KINDS,
    Deps,
    ProviderLog,
    ReportGate,
)
from .meaning import model as meaning_model
from .paid_switch import PaidSwitch
from .providers import OpenAICompatible, connect
from .queue import BACKGROUND, UPKEEP, ClaimedJob, FollowUp, LeaseLostError, Queue

log = logging.getLogger("hiringplug_ai.worker")


# Which provider outcomes are told to the app (see ReportGate).
GATE = ReportGate()


def process(
    queue: Queue, job: ClaimedJob, deps: Deps, lease_seconds: int | None = None, gate: ReportGate = GATE
) -> None:
    with logs.context(
        job_id=job.id,
        job_kind=job.kind,
        tenant_id=job.tenant_id,
        request_id=job.request_id,
        attempt=job.attempts,
    ):
        started = time.monotonic()
        calls = ProviderLog()  # what the AI provider did, told to the app with the result
        try:
            handler = HANDLERS[JobKind(job.kind)]
            payload = handler.payload_model.model_validate(job.payload)
            deps = dataclasses.replace(
                deps, log=calls, tell=lambda f: _tell(queue, job, f, "part of an answer")
            )
            feature = FEATURE_OF_KIND.get(job.kind)
            if feature is not None:
                of = deps.allowance_of
                budget_of = deps.cv_budget_of
                deps = dataclasses.replace(
                    deps,
                    allowance=lambda: of(job.tenant_id, feature),
                    cv_budget=lambda person, run, tokens: budget_of(job.tenant_id, person, run, tokens),
                )
            if lease_seconds:
                deps = dataclasses.replace(deps, keep_alive=lambda: queue.extend(job, lease_seconds))
            follow_ups = handler.run(payload, deps)
            if job.kind == JobKind.aiprovider_check:
                gate.forget(job.tenant_id)
            report = (
                calls.report()
                if calls.ok is not None and gate.should(job.tenant_id, calls.provider, calls.ok)
                else None
            )
            queue.complete(job, [*follow_ups, report] if report else follow_ups)
            log.info("job done", extra={"duration_ms": int((time.monotonic() - started) * 1000)})
        except LeaseLostError:
            log.warning("job outlived its lease; its results were discarded and another worker owns it")
            # Its result, with what it spent, was rolled back; the provider
            # charged the calls all the same (on its own transaction).
            spent = calls.spent_report(job.id, job.kind, job.attempts)
            _tell(queue, job, spent, "the lost attempt's AI use")
        except Exception as exc:  # every failure must be recorded on the job
            reason = f"{type(exc).__name__}: {exc}"
            # A file too large, gone, or behind a dead link stays so: no retries
            # (the app shows why, and reading again signs a new link).
            permanent = isinstance(exc, GiveUpError)
            status = queue.give_up(job, reason) if permanent else queue.fail(job, reason)
            log.exception("job failed", extra={"new_status": status, "max_attempts": job.max_attempts})
            # The provider is why: say so now, not after the retries.
            failed = calls.ok is False and gate.should(job.tenant_id, calls.provider, False)
            report = calls.report() if failed else None
            # What the attempt's answered calls spent still counts (the provider charged it).
            _tell(queue, job, report, "the AI provider's failure")
            spent = calls.spent_report(job.id, job.kind, job.attempts)
            _tell(queue, job, spent, "the failed attempt's AI use")


def _tell(queue: Queue, job: ClaimedJob, follow_up: FollowUp | None, what: str) -> None:
    """Queues a follow-up on its own (best effort: the failure itself is recorded)."""
    if follow_up is None:
        return
    try:
        queue.enqueue(job, follow_up)
    except psycopg.Error:
        log.warning("could not report %s", what)


def main() -> None:
    try:
        config = load_config(os.environ)
    except ConfigError as exc:
        print(f"ai-worker: {exc}", file=sys.stderr)  # logging is not configured yet
        sys.exit(1)
    logs.configure(config.log_level)

    ocr = TesseractOcr(config.ocr_languages) if config.ocr_enabled else None
    if ocr is not None and not ocr.available():
        log.warning("OCR is on but Tesseract is not installed; scanned documents will be marked needs_ocr")
    ai = (
        OpenAICompatible(config.ai_url, config.ai_key, config.ai_model, config.ai_timeout_seconds)
        if config.ai_provider == "openai_compatible"
        else None
    )
    # Dictation's speech models: each checked on this processor, then loaded
    # ahead (below) so the first words do not wait; let go when idle. The
    # check stops when the worker does.
    stop = threading.Event()
    speech = speech_engine(config, stop)
    fast = fast_reader(config)
    deps = Deps(
        download=download,
        ocr=ocr,
        limits=DEFAULT_LIMITS,
        max_download_bytes=config.max_download_bytes,
        ai=ai,
        long_timeout_seconds=config.ai_long_timeout_seconds,
        connect=(
            (lambda access: connect(access, config.ai_keys_secret, config.ai_timeout_seconds))
            if config.ai_keys_secret
            else None
        ),
        meaning=lambda: meaning_model.load(config.meaning_model_dir),
        dictation=lambda: speech,
        parakeet=lambda: fast,
        paid_paused=PaidSwitch(config.database_url, env_off=not config.ai_paid).paused,
        allowance_of=Allowance(
            config.database_url, default_tokens=config.monthly_tokens, time_zone=config.time_zone
        ).reached,
        cv_budget_of=CvBudget(config.database_url).take,
    )
    if not meaning_model.installed(config.meaning_model_dir):
        log.warning(
            "search by meaning is off: no meaning model in %s (task setup downloads it)",
            config.meaning_model_dir,
        )
    if speech is None:
        log.warning(
            "dictation is off: no speech model in %s (task setup downloads it)", config.dictation_model_dir
        )
    if speech is not None and speech.cpp is None:
        log.info(
            "whisper.cpp is not built (HP_AI_DICTATION_CPP: %s): the speech check tries faster-whisper only",
            config.dictation_cpp,
        )
    threading.Thread(target=warm, args=(fast, speech, stop), name="dictation-warm", daemon=True).start()
    idle = (fast, speech, stop)
    threading.Thread(target=let_go_when_idle, args=idle, name="dictation-idle", daemon=True).start()
    stop_on_signals(stop)

    log.info(
        "worker started",
        extra={
            "worker_id": config.worker_id,
            "ocr": ocr.name if ocr else "off",
            "ai": config.ai_model or "off",
            "company_keys": "on" if config.ai_keys_secret else "off",
            "paid_ai": "on" if config.ai_paid else "off (HP_AI_PAID)",
            "concurrency": config.concurrency,
        },
    )
    queues, slots = general_slots(config, deps, stop)
    others = list(zip(slots, queues, strict=True))  # given back if still running at a stop
    # And some for dictation: someone waits for their words to appear.
    waited = []
    ready = speech.ready if speech is not None else None
    for q, slot in dictation_slots(config, deps, stop, ready=ready, fast=fast.ready if fast else None):
        queues.append(q)
        waited.append(slot)
    # And the lane, for what someone waits for while the AI provider writes.
    reading, begin = tuple(waited), functools.partial(lower_priority, NICE_MEANING)
    goes_on = lambda: any(t.is_alive() for t in reading)  # noqa: E731 - read by the lane alone
    waited.append(lane.thread(config, deps, process, begin, stop, goes_on=goes_on))
    # Says every half minute that it runs, and which version (Settings > System).
    beat = Heartbeat(config.database_url, heartbeat_version)  # read at every beat
    threading.Thread(target=beat.run, args=(stop,), name="heartbeat", daemon=True).start()
    for t in slots + waited:
        t.start()
    wait_for(waited, others, stop)
    log.info("worker stopped")


def general_slots(
    config: Config, deps: Deps, stop: threading.Event, queue: Callable[[str, str], Queue] = Queue
) -> tuple[list[Queue], list[threading.Thread]]:
    """The slots for everything but dictation and the lane's (HP_AI_CONCURRENCY
    of them), and one more for search by meaning, which only it reads: a recruiter's
    search is read at once, even while the other slots format CVs for
    minutes, and the background read-through never takes every slot.
    HyPlug's upkeep and an import's work (thousands of CVs, some of them
    waiting on the paid AI) have one slot at a time, upkeep first (UPKEEP);
    the others are kept for people's own, so a CV just uploaded never waits
    for one of those to end.
    Daemon threads: a stopping worker waits for them only a little, then
    gives their jobs back (wait_for)."""
    n = config.concurrency
    queues = [queue(config.database_url, slot_id(config.worker_id, i, n)) for i in range(n)]
    slots = [
        threading.Thread(
            target=run_slot,
            args=(q, deps, config, stop),
            kwargs={"nice": NICE_GENERAL, "lowest": UPKEEP - 1 if i < n - 1 else BACKGROUND},
            name=f"slot-{i + 1}",
            daemon=True,
        )
        for i, q in enumerate(queues)
    ]
    meaning_queue = queue(config.database_url, f"{config.worker_id}/meaning")
    queues.append(meaning_queue)
    slots.append(
        threading.Thread(
            target=run_slot,
            args=(meaning_queue, deps, config, stop),
            kwargs={"only": MEANING_KINDS, "nice": NICE_MEANING},
            name="slot-meaning",
            daemon=True,
        )
    )
    return queues, slots


# How long a stopping worker waits for its other work (a CV being formatted,
# an AI call) once the pieces of calls are read, before giving it back to the
# queue: well within the stop grace period compose gives (deploy/).
OTHERS_GRACE_SECONDS = 15.0


def wait_for(
    waited: list[threading.Thread],
    others: list[tuple[threading.Thread, Queue]],
    stop: threading.Event,
    grace_seconds: float = OTHERS_GRACE_SECONDS,
) -> None:
    """Runs until stop is set (or every slot has ended), then waits for the
    slots in waited (each finishes the piece of a call it reads: someone
    waits for those words; the lane gives back what it has within seconds:
    lane.py), and for the others (their queues beside them) up
    to grace_seconds from the stop. A job still running then is given back
    (Queue.give_back: its attempt refunded, taken again at once by the next
    worker), not left to wait out its lease. So an update that restarts the
    worker waits seconds for it, not minutes (compose stops every changed
    container before starting any: the app too)."""
    everything = waited + [t for t, _ in others]
    while not stop.is_set() and any(t.is_alive() for t in everything):
        stop.wait(0.5)  # wakes for signals
    until = time.monotonic() + grace_seconds
    for t in waited:
        while t.is_alive():
            t.join(timeout=0.5)
    for t, _ in others:
        t.join(timeout=max(0.0, until - time.monotonic()))
    for t, q in others:
        job = q.running
        if not t.is_alive() or job is None:
            continue
        try:
            given = q.give_back(job)
        except psycopg.Error:
            log.warning("a job could not be given back: it is taken again after its lease", exc_info=True)
            continue
        if given:
            log.info(
                "job given back to the queue as the worker stops", extra={"job_id": job.id, "kind": job.kind}
            )


def stop_on_signals(stop: threading.Event) -> None:
    """SIGTERM (docker stop, an update) or SIGINT sets stop: no slot takes a
    new job, and the worker stops once each dictation slot has finished the
    piece of a call it reads, and its other work is done or given back
    (wait_for), within the stop grace period compose gives (deploy/)."""
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: stop.set())


# How much lower than dictation's (0) each slot's work runs, with what it
# starts (LibreOffice, CV Studio's renderer): the speech reader, which
# someone waits for word by word, keeps its CPUs while CVs are formatted.
# Search by meaning, which a recruiter waits for too, less so.
NICE_GENERAL = 10
NICE_MEANING = 5


def lower_priority(nice: int) -> None:
    """Runs this thread (on Linux each thread has its own priority), and the
    programs it starts, at least `nice` lower (best effort: never raised)."""
    try:
        tid = threading.get_native_id()
        if os.getpriority(os.PRIO_PROCESS, tid) < nice:
            os.setpriority(os.PRIO_PROCESS, tid, nice)
    except (OSError, AttributeError):  # not Linux, or not allowed: as it is
        log.debug("could not lower a slot's priority", exc_info=True)


def speech_engine(config: Config, stop: threading.Event) -> dictation_engine.Engine | None:
    """Dictation's speech model, None when it is not installed. whisper.cpp,
    when built with the model's files (cpp.py), is given to the check (which
    may choose it) and to the engine (which reads with it then). The check
    stops when the worker does; its choice is remembered across restarts
    (HP_AI_STATE_DIR: remember.py), so after an update dictation is ready at once."""
    if not dictation_engine.installed(config.dictation_model_dir):
        return None
    cpp = dictation_cpp.Cpp.found(
        config.dictation_cpp, config.dictation_model_dir, config.dictation_model, config.dictation_readers
    )
    return dictation_engine.Engine(
        config.dictation_model_dir,
        idle_seconds=config.dictation_idle_minutes * 60,
        readers=config.dictation_readers,
        prepare=dictation_remember.remembered(
            functools.partial(dictation_check.choose, stop=stop, cpp=cpp),
            dictation_remember.Memory(config.state_dir) if config.state_dir is not None else None,
            cpp,
        ),
        cpp=cpp,
    )


def fast_reader(config: Config) -> dictation_parakeet.Parakeet | None:
    """The fast English reader (parakeet.py); None when it is turned off or not installed."""
    if not config.dictation_parakeet:
        log.info("the fast English reader is off (HP_AI_DICTATION_PARAKEET): Whisper reads all")
        return None
    if not dictation_parakeet.installed(config.dictation_parakeet_dir):
        log.info("no fast English reader in %s: Whisper reads all", config.dictation_parakeet_dir)
        return None
    return dictation_parakeet.Parakeet(
        config.dictation_parakeet_dir, idle_seconds=config.dictation_idle_minutes * 60
    )


def warm(
    fast: dictation_parakeet.Parakeet | None, speech: dictation_engine.Engine | None, stop: threading.Event
) -> None:
    """Checks and loads the speech models, the fast one first: it takes
    seconds, and calls are read by it while Whisper's check goes on. Whisper's
    model is loaded ahead only when it reads the English ones too. A check of
    the fast one that did not finish is then made again, until stop is set (a
    daemon thread)."""
    if fast is not None:
        fast.warm()
    if speech is not None:
        speech.warm(load=fast is None or not fast.usable)
    if fast is not None:
        fast.check_again(stop)


def let_go_when_idle(
    fast: dictation_parakeet.Parakeet | None,
    speech: dictation_engine.Engine | None,
    stop: threading.Event,
    every: float = 30.0,
) -> None:
    """Lets each speech model go when idle, until stop is set (a daemon thread)."""
    while not stop.wait(every):
        for reader in (fast, speech):
            if reader is not None:
                reader.let_go_if_idle()


def dictation_slots(
    config: Config,
    deps: Deps,
    stop: threading.Event,
    queue: Callable[[str, str], Queue] = Queue,
    *,
    ready: threading.Event | None = None,
    fast: threading.Event | None = None,
) -> list[tuple[Queue, threading.Thread]]:
    """One slot per speech reader (HP_AI_DICTATION_READERS): that many
    recordings are read at the same time, whoever sent them, so people who
    speak at once do not wait on each other. They take only dictation's
    jobs, on a short lease, once the speech model is ready (ready: its check
    made and model loaded), so none waits minutes on it holding a job. With
    the fast English reader in use (fast: when it is ready), as many slots
    again are Whisper's own, so what it reads slowly never holds up what is
    read fast."""
    kinds: list[tuple[str, tuple[JobKind, ...], threading.Event | None]] = (
        [("dictation", DICTATION_KINDS, ready)]
        if fast is None
        else [("dictation", (JobKind.dictation_transcribe,), fast), ("whisper", WHISPER_KINDS, ready)]
    )
    out = []
    for name, only, when in kinds:
        for i in range(config.dictation_readers):
            q = queue(config.database_url, f"{config.worker_id}/{name}-{i + 1}")
            slot = threading.Thread(
                target=run_slot,
                args=(q, deps, config, stop),
                kwargs={"only": only, "lease_seconds": DICTATION_LEASE_SECONDS, "ready": when},
                name=f"slot-{name}-{i + 1}",
            )
            out.append((q, slot))
    return out


def slot_id(worker_id: str, i: int, n: int) -> str:
    """Each slot holds its own leases, so it needs its own worker ID."""
    return worker_id if n == 1 else f"{worker_id}/{i + 1}"


# A speech read is kept as long as it goes on (its lease renewed as each
# stretch is read), so its lease is short: when the worker stops mid-read
# (restarted, or out of memory), the piece is read again within minutes,
# not after the usual lease, while a recorded call waits on it.
DICTATION_LEASE_SECONDS = 120


def run_slot(
    queue: Queue,
    deps: Deps,
    config: Config,
    stop: threading.Event,
    *,
    only: tuple[JobKind, ...] = (),
    lease_seconds: int | None = None,
    ready: threading.Event | None = None,
    nice: int = 0,
    lowest: int = BACKGROUND,
) -> None:
    """Runs jobs one after another until stop is set (one of several slots):
    a slot given kinds (search by meaning's, dictation's) only those, the
    others all but the kinds those and the lane take. lease_seconds: this slot's
    lease, when not the usual one; nice: how much lower its work runs;
    lowest: the least urgent work it takes (all of it, unless said)."""
    if nice:
        lower_priority(nice)
    lease = lease_seconds or config.lease_seconds
    kinds = [k.value for k in only]
    while (
        ready is not None and not ready.is_set() and not stop.is_set()
    ):  # nothing taken until it can be read
        ready.wait(1)
    others = [k.value for k in (*MEANING_KINDS, *DICTATION_KINDS, *WAITED_KINDS)]
    while not stop.is_set():
        try:
            job = (
                queue.claim_kinds(lease, kinds) if only else queue.claim_except(lease, others, lowest=lowest)
            )
            if job is None:
                queue.wait_for_work(config.poll_seconds)
                continue
            queue.running = job
            try:
                process(queue, job, deps, lease)
            finally:
                queue.running = None
        except psycopg.OperationalError:
            log.exception("database unavailable; retrying shortly")
            queue.close()
            stop.wait(config.poll_seconds)
    queue.close()


if __name__ == "__main__":
    main()
