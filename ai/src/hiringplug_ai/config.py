"""Settings, read once from HP_AI_* environment variables (see .env.example),
and HP_TIME_ZONE, HP_LOG_LEVEL and HP_MAX_UPLOAD_BYTES as the API reads them.

Every problem is reported at once, and the worker refuses to start with any.
"""

from __future__ import annotations

import os
import socket
import zoneinfo
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

from .dictation import folder as dictation_folder
from .meaning.folder import default_folder


@dataclass(frozen=True)
class Config:
    # The Python worker's own database role: it may only call the job queue
    # functions, never read candidate tables.
    database_url: str
    worker_id: str
    log_level: str
    poll_seconds: float
    lease_seconds: int
    # How many jobs run at once (threads, each with its own connection): a slow
    # AI call or PDF does not hold up reading a newly uploaded CV.
    concurrency: int
    ocr_enabled: bool
    ocr_languages: str  # e.g. "eng", or "eng+msa" for English and Malay
    max_download_bytes: int
    # The AI provider: "off", or "openai_compatible" (DeepSeek's API, a host
    # running its open model, or your own server).
    ai_provider: str = "off"
    ai_url: str = ""
    ai_key: str = field(default="", repr=False)  # never printed
    ai_model: str = ""
    ai_timeout_seconds: float = 90.0
    # One long AI answer: CV Studio reads a whole CV into JSON and writes it
    # again anonymised, several minutes for a long CV (CV Studio allows 180 s).
    ai_long_timeout_seconds: float = 300.0
    # Opens the API keys companies save in Settings (the API seals them with
    # the same secret). Empty: those keys cannot be used.
    ai_keys_secret: str = field(default="", repr=False)  # never printed
    # Search by meaning's model (HP_AI_MEANING_MODEL_DIR; empty: ai/.models in a checkout).
    meaning_model_dir: Path = field(default_factory=default_folder)
    # Dictation's speech model (HP_AI_DICTATION_MODEL: turbo, small or tiny;
    # HP_AI_DICTATION_MODEL_DIR, empty: ai/.models in a checkout), let go of
    # (its memory freed) after HP_AI_DICTATION_IDLE_MINUTES without use.
    dictation_model: str = dictation_folder.DEFAULT
    dictation_model_dir: Path = field(default_factory=dictation_folder.default_folder)
    dictation_idle_minutes: float = 10.0
    # whisper.cpp (HP_AI_DICTATION_CPP; empty: ai/.whisper.cpp in a checkout,
    # when built there): the speech check tries it too. None: not built.
    dictation_cpp: Path | None = None
    # How many recordings are read at the same time (HP_AI_DICTATION_READERS):
    # more people speak at once without waiting on each other. They share the
    # model; each reading at once adds its working memory. whisper.cpp reads
    # that many only with 3 CPUs for each and one over; in full arithmetic (a
    # processor whose 8-bit maths goes wrong) one is read at a time.
    dictation_readers: int = dictation_folder.READERS
    # The fast English reader (HP_AI_DICTATION_PARAKEET: on, or off for all by
    # Whisper; HP_AI_DICTATION_PARAKEET_DIR, empty: ai/.models in a checkout).
    # Not there: off.
    dictation_parakeet: bool = True
    dictation_parakeet_dir: Path = field(default_factory=dictation_folder.parakeet_folder)
    # Who reads with it (HP_AI_SPEECH): empty, this worker; apart, a program
    # of its own (speech_worker.py), many recordings at once. Whisper reads
    # here all the same, and takes what nobody has read for a while.
    speech_apart: bool = False
    # Where the worker keeps what it learnt between restarts (HP_AI_STATE_DIR:
    # the speech check's choice). None: nothing is kept (checked at each start).
    state_dir: Path | None = None
    # HP_AI_PAID=off: no paid AI call at all (company keys too), whatever
    # Settings > System says; local work goes on.
    ai_paid: bool = True
    # The allowance asked before each paid call, as the API counts it: the
    # monthly limit of a company that set none (HP_AI_MONTHLY_TOKENS), and
    # the agency's time zone the month and the day are counted in.
    monthly_tokens: int = 2_000_000
    time_zone: str = "Asia/Kuala_Lumpur"


class ConfigError(ValueError):
    pass


def _dictation(env: Mapping[str, str], idle: float, problems: list[str]) -> tuple[str, float]:
    """Dictation's speech model and idle minutes, with what is wrong with them."""
    name = dictation_folder.DEFAULT
    try:
        name = dictation_folder.model_name(dict(env))
    except ValueError as exc:
        problems.append(str(exc))
    if idle < 0:
        problems.append("HP_AI_DICTATION_IDLE_MINUTES must not be negative")
    return name, idle


def _speech_apart(env: Mapping[str, str], problems: list[str]) -> bool:
    """Whether a program of its own reads recordings."""
    speech = env.get("HP_AI_SPEECH", "").strip().lower()
    if speech not in ("", "apart"):
        problems.append(f"HP_AI_SPEECH must be empty or apart, got {speech!r}")
    return speech == "apart"


def load_config(env: Mapping[str, str]) -> Config:
    problems: list[str] = []

    def number(key: str, default: float) -> float:
        raw = env.get(key, "").strip()
        if not raw:
            return default
        try:
            return float(raw)
        except ValueError:
            problems.append(f"{key} must be a number, got {raw!r}")
            return default

    database_url = env.get("HP_AI_DATABASE_URL", "").strip()
    if not database_url:
        problems.append("HP_AI_DATABASE_URL is required (the AI worker's restricted database role)")
    level = env.get("HP_LOG_LEVEL", "info").strip().upper() or "INFO"
    if level not in {"DEBUG", "INFO", "WARN", "WARNING", "ERROR"}:
        problems.append(f"HP_LOG_LEVEL must be debug, info, warn or error, got {level.lower()!r}")
    ocr = env.get("HP_AI_OCR", "on").strip().lower()
    if ocr not in {"on", "off"}:
        problems.append(f"HP_AI_OCR must be on or off, got {ocr!r}")

    paid = env.get("HP_AI_PAID", "on").strip().lower() or "on"
    if paid not in {"on", "off"}:
        problems.append(f"HP_AI_PAID must be on or off, got {paid!r}")
    provider = env.get("HP_AI_PROVIDER", "off").strip().lower() or "off"
    if provider not in {"off", "openai_compatible"}:
        problems.append(f"HP_AI_PROVIDER must be off or openai_compatible, got {provider!r}")
    ai_url = env.get("HP_AI_PROVIDER_URL", "").strip()
    ai_model = env.get("HP_AI_MODEL", "").strip()
    if provider == "openai_compatible":
        if not ai_url.startswith(("https://", "http://")):
            problems.append(
                "HP_AI_PROVIDER_URL must be the provider's address, e.g. https://api.deepseek.com/v1"
            )
        if not ai_model:
            problems.append("HP_AI_MODEL is required with an AI provider, e.g. deepseek-flash")

    zone = env.get("HP_TIME_ZONE", "").strip() or "Asia/Kuala_Lumpur"
    try:
        zoneinfo.ZoneInfo(zone)
    except (zoneinfo.ZoneInfoNotFoundError, ValueError):
        problems.append(f"HP_TIME_ZONE must be a time zone name, e.g. Asia/Kuala_Lumpur, got {zone!r}")
    monthly = number("HP_AI_MONTHLY_TOKENS", 2_000_000)
    if monthly < 0:
        problems.append("HP_AI_MONTHLY_TOKENS must not be negative")

    parakeet = env.get("HP_AI_DICTATION_PARAKEET", "").strip().lower() or "on"
    if parakeet not in ("on", "off"):
        problems.append("HP_AI_DICTATION_PARAKEET must be on or off")
    dictation_model, idle = _dictation(env, number("HP_AI_DICTATION_IDLE_MINUTES", 10.0), problems)

    config = Config(
        database_url=database_url,
        worker_id=env.get("HP_AI_WORKER_ID", "").strip() or f"py:{socket.gethostname()}:{os.getpid()}",
        log_level="WARNING" if level == "WARN" else level,
        poll_seconds=number("HP_AI_POLL_SECONDS", 2.0),
        lease_seconds=int(number("HP_AI_LEASE_SECONDS", 600)),
        concurrency=int(number("HP_AI_CONCURRENCY", 3)),
        ocr_enabled=ocr == "on",
        ocr_languages=env.get("HP_AI_OCR_LANGUAGES", "eng").strip() or "eng",
        max_download_bytes=int(number("HP_MAX_UPLOAD_BYTES", 10 * 1024 * 1024)),
        ai_provider=provider,
        ai_url=ai_url,
        ai_key=env.get("HP_AI_PROVIDER_KEY", "").strip(),
        ai_model=ai_model,
        ai_timeout_seconds=number("HP_AI_TIMEOUT_SECONDS", 90.0),
        ai_long_timeout_seconds=number("HP_AI_LONG_TIMEOUT_SECONDS", 300.0),
        ai_keys_secret=env.get("HP_AI_KEYS_SECRET", "").strip(),
        meaning_model_dir=default_folder(dict(env)),
        dictation_model=dictation_model,
        dictation_model_dir=dictation_folder.default_folder(
            {**env, "HP_AI_DICTATION_MODEL": dictation_model}
        ),
        dictation_idle_minutes=idle,
        dictation_cpp=dictation_folder.cpp_home(dict(env)),
        dictation_readers=int(number("HP_AI_DICTATION_READERS", dictation_folder.READERS)),
        dictation_parakeet=parakeet == "on",
        dictation_parakeet_dir=dictation_folder.parakeet_folder(dict(env)),
        speech_apart=_speech_apart(env, problems),
        state_dir=Path(state) if (state := env.get("HP_AI_STATE_DIR", "").strip()) else None,
        ai_paid=paid != "off",
        monthly_tokens=int(monthly),
        time_zone=zone,
    )
    _check_limits(config, problems)
    if problems:
        raise ConfigError("invalid configuration:\n  - " + "\n  - ".join(problems))
    return config


def _check_limits(config: Config, problems: list[str]) -> None:
    if 0 < len(config.ai_keys_secret) < 32:
        problems.append("HP_AI_KEYS_SECRET must be at least 32 characters (or empty)")
    if config.ai_timeout_seconds <= 0 or config.ai_timeout_seconds * 2 >= config.lease_seconds:
        problems.append("HP_AI_TIMEOUT_SECONDS must be positive and well under HP_AI_LEASE_SECONDS")
    if config.ai_long_timeout_seconds <= 0 or config.ai_long_timeout_seconds + 60 >= config.lease_seconds:
        # The lease is extended before each long call, so one call must fit in it.
        problems.append(
            "HP_AI_LONG_TIMEOUT_SECONDS must be positive and at least a minute under HP_AI_LEASE_SECONDS"
        )
    if not 1 <= config.concurrency <= 16:
        problems.append("HP_AI_CONCURRENCY must be 1 to 16")
    if not 1 <= config.dictation_readers <= 8:
        problems.append("HP_AI_DICTATION_READERS must be 1 to 8")
    if config.lease_seconds < 30:
        problems.append("HP_AI_LEASE_SECONDS must be at least 30")
