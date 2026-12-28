import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { megabytes, System } from "./System";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lastBackup: NonNullable<Schemas["SystemStatus"]["backup"]> = {
  name: "hiringplug-20261107-020000", startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), status: "done", sizeBytes: 5 * 1024 * 1024, error: null,
  offsiteStatus: "done", offsiteAt: new Date().toISOString(), offsiteError: null,
};

const status = (over: Partial<Schemas["SystemStatus"]> = {}): Schemas["SystemStatus"] => ({
  jobs: [{ kind: "email.send", waiting: 2, running: 1, retrying: 0, failed: 1, oldestWaitingSince: "2026-11-07T06:00:00Z" }],
  failed: [{ id: "job_1", kind: "email.send", attempts: 5, error: "smtp: 550 mailbox unavailable", failedAt: "2026-11-07T05:00:00Z" }],
  backup: lastBackup, backupAuto: true, held: [], heldEveryCompany: false, restore: null, server: null,
  paidAi: { paused: false, reason: null, changedAt: null, pausedByServer: false, canChange: true },
  ...over,
});

const running = (name: Schemas["ServerProcess"]["name"], version = "1.52.0", instance = `${name}-host/1`): Schemas["ServerProcess"] => ({
  name, instance, state: "running", version, startedAt: "2026-11-26T08:00:00Z", seenAt: new Date().toISOString(),
});
const noSpeech: Schemas["SpeechSpeed"] = {
  behind: false, pieces: 0, waiting: 0, wordsAfterSeconds: null, slowestSeconds: null,
  parakeetPieces: 0, parakeetTimesFaster: null, whisperPieces: 0, whisperTimesFaster: null, readAgain: 0, englishByWhisper: 0,
};
const server = (over: Partial<Schemas["ServerChecks"]> = {}): Schemas["ServerChecks"] => ({
  version: "1.52.0", processes: [running("worker"), running("ai-worker")], files: null,
  freeBytes: 40 * 1024 ** 3, totalBytes: 100 * 1024 ** 3, speech: noSpeech, problems: [], ...over,
});

describe("System › server checks", () => {
  it("says all is well when the workers run, files work and the disk has room", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ heldEveryCompany: true, server: server() })));
    renderWithClient(<System />);
    const panel = await screen.findByRole("region", { name: "Server checks" });
    expect(panel.textContent).toContain("All is well. HyPlug 1.52.0.");
    expect(panel.textContent).toContain("40.0 GB free of 100.0 GB.");
    expect(panel.textContent).toContain("Files can be saved and opened.");
  });

  it("shows a worker left on the old version, a files folder it cannot use and what the alerts say", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({
      heldEveryCompany: true,
      server: server({
        processes: [running("worker"), { ...running("ai-worker", "1.51.0"), state: "old_version" }],
        files: "cannot write: permission denied",
        problems: ["The AI worker still runs version 1.51.0, the rest of HyPlug 1.52.0: restart it after the update."],
      }),
    })));
    renderWithClient(<System />);
    const panel = await screen.findByRole("region", { name: "Server checks" });
    expect(panel.textContent).toContain("Something needs looking at.");
    expect(panel.textContent).toContain("Old version");
    expect(panel.textContent).toContain("Runs 1.51.0, the rest of HyPlug 1.52.0: restart it after the update.");
    expect(panel.textContent).toContain("Files cannot be saved or opened: cannot write: permission denied");
    expect(screen.getByText(/The AI worker still runs version 1\.51\.0/, { selector: "li" })).toBeTruthy();
  });

  // 1.290.0: on a server the recorded calls are read by a program of their own.
  it("shows the reader of recorded calls once it runs, and who reads them when it stopped", async () => {
    const reader = running("speech", "1.52.0", "speech-host");
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ heldEveryCompany: true, server: server({ processes: [running("worker"), running("ai-worker"), reader] }) })));
    renderWithClient(<System />);
    const row = async () => (await screen.findByRole("cell", { name: "Recorded calls reader" })).closest("tr")?.textContent;
    expect(await row()).toContain("RunningVersion 1.52.0");
    expect(screen.getByRole("region", { name: "Server checks" }).textContent).toContain("All is well.");
    cleanup();
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({
      heldEveryCompany: true, server: server({ processes: [running("worker"), running("ai-worker"), { ...reader, state: "stopped" }] }),
    })));
    renderWithClient(<System />);
    expect(await row()).toContain("the AI worker reads recorded calls meanwhile, fewer at the same time. If it was removed for good, forget it.");
  });

  // From the review of 1.62.0: each replica shows on its own, a restarted one
  // is not a problem, and one removed for good can be forgotten.
  it("lists each worker instance and forgets one removed for good", async () => {
    const stopped: Schemas["ServerProcess"] = { ...running("worker", "1.52.0", "host-b/20"), state: "stopped", seenAt: "2026-11-26T09:00:00Z" };
    const replaced: Schemas["ServerProcess"] = { ...running("worker", "1.52.0", "host-a/10"), state: "replaced", seenAt: "2026-11-26T07:59:00Z" };
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({
      heldEveryCompany: true, server: server({ processes: [replaced, stopped, running("worker", "1.52.0", "host-a/11"), running("ai-worker")] }),
    })));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(status({ heldEveryCompany: true, server: server() })));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<System />);
    const panel = await screen.findByRole("region", { name: "Server checks" });
    expect(panel.textContent).toContain("Background worker (host-b/20)");
    expect(panel.textContent).toContain("Replaced");
    expect(panel.textContent).toContain("a restart): nothing to do");
    expect(screen.queryByRole("button", { name: "Forget Background worker (host-a/11)" }), "a running one is never forgotten").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Forget Background worker (host-b/20)" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/v1/settings/system/processes/forget", { body: { name: "worker", instance: "host-b/20" } });
    });
  });

  it("says how fast recordings are read, by which reader, and when they fall behind", async () => {
    const row = async (speech: Schemas["ServerChecks"]["speech"]) => {
      cleanup();
      vi.spyOn(api, "GET").mockResolvedValue(ok(status({ heldEveryCompany: true, server: server({ speech }) })));
      renderWithClient(<System />);
      const panel = await screen.findByRole("region", { name: "Server checks" });
      const tr = screen.getByRole("cell", { name: "Speech reading" }).closest("tr");
      const [, state, detail] = [...(tr?.querySelectorAll("td") ?? [])].map((td) => td.textContent);
      return { state, detail, all: panel.querySelector("[role=status]")?.textContent };
    };
    expect(await row({
      ...noSpeech, pieces: 214, wordsAfterSeconds: 1.8, slowestSeconds: 14.6, parakeetPieces: 202, parakeetTimesFaster: 17.9, readAgain: 12,
    })).toEqual({
      state: "Keeping up", all: "All is well. HyPlug 1.52.0.",
      detail: "214 pieces in the last hour, words back after 2 s (slowest 15 s). "
        + "Read by NVIDIA Parakeet (CC BY 4.0) with small readers of Malay and Chinese, 18 times faster than speech; 12 pieces read again by Whisper.",
    });
    expect((await row({
      ...noSpeech, pieces: 14, wordsAfterSeconds: 2, slowestSeconds: 2, parakeetPieces: 10, whisperPieces: 4, whisperTimesFaster: 1.6, englishByWhisper: 1,
    })).detail, "a small reader is not there").toBe("14 pieces in the last hour, words back after 2 s. "
      + "Read by NVIDIA Parakeet (CC BY 4.0) with small readers of Malay and Chinese. 3 Malay or Chinese pieces read by Whisper alone, which is slower.");
    expect(await row(noSpeech), "an hour with no calls is no trouble").toEqual({
      state: "Keeping up", detail: "No speech in the last hour.", all: "All is well. HyPlug 1.52.0.",
    });
    expect(await row({ ...noSpeech, behind: true, pieces: 30, waiting: 4, wordsAfterSeconds: 70, slowestSeconds: 190.4, whisperPieces: 30, whisperTimesFaster: 0.94, englishByWhisper: 30 })).toEqual({
      state: "Falling behind", all: "Something needs looking at. HyPlug 1.52.0.",
      detail: "4 pieces waiting over 90 s now. 30 pieces in the last hour, words back after 1 min 10 s (slowest 3 min 10 s). "
        + "Whisper reads 0.9 times as fast as speech. Whisper reads everything: the fast readers are off or failed their check (see the AI worker’s log).",
    });
    expect((await row({ ...noSpeech, pieces: 1, wordsAfterSeconds: 9, slowestSeconds: 9, whisperPieces: 1, whisperTimesFaster: 2 })).detail)
      .toBe("1 piece in the last hour, words back after 9 s. Whisper reads 2 times faster than speech. 1 Malay or Chinese piece read by Whisper alone, which is slower.");
    expect((await row(null)).detail, "could not be counted").toBe("The server could not tell how fast recordings are read.");
  });

  it("is not shown to other companies", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status()));
    renderWithClient(<System />);
    await screen.findAllByText("Sending emails");
    expect(screen.queryByRole("region", { name: "Server checks" })).toBeNull();
  });
});

describe("System", () => {
  it("shows what is waiting and tries a failed job again", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status()));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(status({ failed: [] })));
    renderWithClient(<System />);
    expect(await screen.findAllByText("Sending emails")).toHaveLength(2);
    expect(screen.getByText("smtp: 550 mailbox unavailable")).toBeTruthy();
    expect(screen.getByText(/Last backup .*5\.0 MB/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/settings/system/jobs/{jobId}/retry", { params: { path: { jobId: "job_1" } } }); });
    await waitFor(() => { expect(screen.queryByRole("region", { name: "Failed jobs" })).toBeNull(); });
  });

  it("warns when there is no recent backup", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ backup: null })));
    renderWithClient(<System />);
    expect(await screen.findByText(/No backup has been made yet/)).toBeTruthy();
    cleanup();
    const old = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ backup: { ...lastBackup, startedAt: old } })));
    renderWithClient(<System />);
    expect(await screen.findByText(/more than two days ago/)).toBeTruthy();
  });

  it("does not warn about an old backup once the nightly backup is turned off", async () => {
    const old = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ backupAuto: false, backup: { ...lastBackup, startedAt: old } })));
    renderWithClient(<System />);
    expect(await screen.findByText(/The nightly backup is turned off/)).toBeTruthy();
    expect(screen.getByText(/Last backup/)).toBeTruthy();
    expect(screen.queryByText(/more than two days ago/)).toBeNull();
  });

  it("says when the last backup failed", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ backup: { ...lastBackup, status: "failed", error: "pg_dump: disk full" } })));
    renderWithClient(<System />);
    expect((await screen.findByRole("alert")).textContent).toContain("pg_dump: disk full");
  });

  it("says whether the last backup was also copied off the server", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(status()));
    renderWithClient(<System />);
    expect(await screen.findByText(/Also copied off the server/)).toBeTruthy();
    cleanup();
    get.mockResolvedValue(ok(status({ backup: { ...lastBackup, offsiteStatus: "failed", offsiteError: "rclone: access denied" } })));
    renderWithClient(<System />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("copy off the server failed");
    expect(alert.textContent).toContain("rclone: access denied");
    cleanup();
    get.mockResolvedValue(ok(status({ backup: { ...lastBackup, offsiteStatus: "off", offsiteAt: null } })));
    renderWithClient(<System />);
    expect(await screen.findByText(/no off-site storage is set up/)).toBeTruthy();
  });

  // IMP-002: after a restore, what reaches people waits for someone.
  it("lists the jobs a restore held, to release or cancel, and says the alert emails wait", async () => {
    const held: Schemas["SystemStatus"]["held"] = [
      { id: "job_h1", company: "Acme Recruitment", kind: "email.send", recurring: false, attempts: 0, createdAt: "2026-11-24T23:50:00Z", heldAt: "2026-11-25T03:00:00Z", runAfter: "2026-11-24T23:50:00Z" },
      { id: "job_h2", company: "Borneo Talent", kind: "webhook.deliver", recurring: false, attempts: 1, createdAt: "2026-11-24T23:55:00Z", heldAt: "2026-11-25T03:00:00Z", runAfter: "2026-11-24T23:56:00Z" },
    ];
    const restore = { everyCompany: true, backupName: "hiringplug-20261125-023050", restoredAt: "2026-11-25T03:00:00Z", fromAnotherServer: true, held: 2, resumed: false, releasedAt: null };
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ held, heldEveryCompany: true, restore })));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(status({ held: held.slice(1), heldEveryCompany: true, restore })));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<System />);
    const section = await screen.findByRole("region", { name: "Held after the restore" });
    expect(section.textContent).toContain("Sending webhooks to your other systems");
    expect(section.textContent).toContain("Borneo Talent"); // the agency that runs the server sees every company's
    expect(screen.getByRole("status").textContent).toContain("from a backup from another server");
    expect(screen.getByRole("status").textContent).toContain("alert emails wait");
    const [first] = screen.getAllByRole("button", { name: "Release" });
    if (first) fireEvent.click(first);
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/settings/system/jobs/{jobId}/release", { params: { path: { jobId: "job_h1" } } }); });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/settings/system/jobs/{jobId}/cancel", { params: { path: { jobId: "job_h2" } } }); });
    // Releasing them all may email again: asked first, like cancelling them all.
    fireEvent.click(screen.getByRole("button", { name: /^Release all/ }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("may go a second time"));
    expect(post).not.toHaveBeenCalledWith("/v1/settings/system/held", { body: { action: "release" } });
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: /^Release all/ }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/settings/system/held", { body: { action: "release" } }); });
  });

  // From the review of 1.62.0: a staging copy restored from production kept
  // syncing production's mailboxes after its held sync was cancelled.
  it("skips or stops a held repeating job", async () => {
    const held: Schemas["SystemStatus"]["held"] = [
      { id: "job_s1", company: null, kind: "email.outlook_sync", recurring: true, attempts: 0, createdAt: "2026-11-24T23:50:00Z", heldAt: "2026-11-25T03:00:00Z", runAfter: "2026-11-24T23:50:00Z" },
      { id: "job_s2", company: null, kind: "calendar.refresh", recurring: true, attempts: 0, createdAt: "2026-11-24T23:51:00Z", heldAt: "2026-11-25T03:00:00Z", runAfter: "2026-11-24T23:51:00Z" },
    ];
    const restore = { everyCompany: false, backupName: null, restoredAt: "2026-11-25T03:00:00Z", fromAnotherServer: null, held: 2, resumed: false, releasedAt: null };
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ held, restore })));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(status({ held, restore })));
    renderWithClient(<System />);
    const section = await screen.findByRole("region", { name: "Held after the restore" });
    expect(section.textContent).toContain("no more runs until the person reconnects");
    expect(screen.queryByRole("button", { name: "Cancel" }), "a repeating job is skipped or stopped").toBeNull();
    const [skip] = screen.getAllByRole("button", { name: "Skip this run" });
    if (skip) fireEvent.click(skip);
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/settings/system/jobs/{jobId}/cancel", { params: { path: { jobId: "job_s1" } } }); });
    const stops = screen.getAllByRole("button", { name: "Stop" });
    const second = stops[1];
    if (second) fireEvent.click(second);
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/v1/settings/system/jobs/{jobId}/cancel", { params: { path: { jobId: "job_s2" }, query: { stop: true } } });
    });
  });

  // Other companies on the server: only that some of theirs are held, and how many.
  it("tells another company only about its own held jobs", async () => {
    const held: Schemas["SystemStatus"]["held"] = [
      { id: "job_h1", company: null, kind: "email.send", recurring: false, attempts: 0, createdAt: "2026-11-24T23:50:00Z", heldAt: "2026-11-25T03:00:00Z", runAfter: "2026-11-24T23:50:00Z" },
    ];
    const restore = { everyCompany: false, backupName: null, restoredAt: "2026-11-25T03:00:00Z", fromAnotherServer: null, held: 1, resumed: false, releasedAt: null };
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ held, restore })));
    renderWithClient(<System />);
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain("1 job of your company");
    expect(notice.textContent).not.toContain("hiringplug-");
    expect(notice.textContent).not.toContain("alert emails");
    expect(screen.queryByRole("columnheader", { name: "Company" })).toBeNull();
  });

  // IMP-001: the server's paid-AI switch, for the agency that runs it.
  it("pauses paid AI for the whole server, and says what still works", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status()));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const paused = { paused: true, reason: "Paused in Settings > System.", changedAt: "2026-11-25T04:00:00Z", pausedByServer: false, canChange: true };
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(status({ paidAi: paused })));
    renderWithClient(<System />);
    fireEvent.click(await screen.findByRole("button", { name: "Pause paid AI" }));
    await waitFor(() => { expect(put).toHaveBeenCalledWith("/v1/settings/system/paid-ai", { body: { paused: true } }); });
    const panel = await screen.findByRole("region", { name: "Paid AI" });
    await waitFor(() => { expect(panel.textContent).toContain("Paused on this server"); });
    expect(panel.textContent).toContain("read by the rules alone");
    expect(screen.getByRole("button", { name: "Turn paid AI back on" })).toBeTruthy();
  });

  it("shows the switch to other agencies without letting them turn it", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(status({ paidAi: { paused: false, reason: null, changedAt: null, pausedByServer: false, canChange: false } })));
    renderWithClient(<System />);
    const note = await screen.findByText(/Only an owner of the agency that runs this server/);
    expect(note.textContent).toContain("HP_BACKUP_TENANT"); // who that is, and how to turn it back on without them
    expect(note.textContent).toContain("hp paid-ai on");
    expect(screen.queryByRole("button", { name: "Pause paid AI" })).toBeNull();
  });

  it("writes sizes people read", () => {
    expect(megabytes(2048)).toBe("2 KB");
    expect(megabytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
