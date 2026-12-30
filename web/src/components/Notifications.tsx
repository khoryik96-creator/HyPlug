// The bell in the top bar: new applicants on your jobs, your tasks due,
// offers waiting for your approval, your interviews today and tomorrow, the
// CVs you had formatted (green the moment one is ready) and, for those who
// may see the company's AI use, this month's use reaching its warning level
// or its limit, with how many are new since you last opened it; and the CVs
// you import from Outlook (CvImportsInBell); a client's answer on a shortlist
// link offers to tell the candidate (TellCandidate). Open, it is marked as the one
// clicked, and it closes by itself after 30 seconds. And their settings in
// Settings › Your account: which kinds you get, and the morning email.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { GearIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import { CvImportList, cvImportsSaid, useCvImportCounts } from "./outlook/CvImportsInBell";
import { markCvImportsSeen } from "./outlook/outlookCvImports";
import { SaveError } from "./SaveError";
import { TellActions, TellCandidate, type Telling } from "./shortlists/TellCandidate";
import { useTopbarPanel } from "./topbarPanel";

type Kind = Schemas["NotificationKind"];
type List = Schemas["NotificationList"];

export const notificationsKey = ["notifications"] as const;

/** Each kind as Settings and the bell show it, and who can get it (with any of its permissions). */
export const KINDS: { kind: Kind; label: string; short: string; permission: Permission | Permission[] }[] = [
  { kind: "applicant", label: "New applicants on jobs you own", short: "Applicant", permission: "pipeline:read" },
  { kind: "task", label: "Your tasks and note reminders (/date) due today or overdue", short: "Task", permission: "automations.tasks:read" },
  { kind: "offer_approval", label: "Offers waiting for your approval", short: "Offer", permission: "offers:approve" },
  { kind: "interview", label: "Your interviews today and tomorrow", short: "Interview", permission: "interviews:read" },
  { kind: "cv_formatted", label: "CVs you had formatted, ready or failed", short: "CV ready", permission: "cvformats:create" },
  { kind: "profile_created", label: "Profiles made from CVs you uploaded, any way (drop box, Import, Outlook, LinkedIn)", short: "Profile", permission: "intake:create" },
  { kind: "job_created", label: "Jobs you made from a job description (dropped or from an email)", short: "Job", permission: "jobs:create" },
  { kind: "company_created", label: "Companies you added from Leads (Find HR's Add to HyPlug)", short: "Company", permission: "companies:create" },
  { kind: "client_answer", label: "Clients' answers on shortlist links you sent", short: "Client", permission: "shortlists:share" },
  { kind: "ai_limit", label: "The company's AI use near or at this month's limit", short: "AI limit", permission: "aiusage:read" },
  { kind: "mention", label: "Notes that tag you with @, and client meetings and internal interviews you are tagged on", short: "Tagged", permission: "notes:read" },
  { kind: "note_reply", label: "Replies to your notes, and to notes you replied to or are tagged in", short: "Reply", permission: "notes:read" },
  { kind: "blind_ad", label: "Blind ads the AI wrote for you, ready or not written", short: "Blind ad", permission: "jobs:read" },
  { kind: "ad_published", label: "Ads on the careers page: ones you published, or on jobs you own", short: "Ad live", permission: "jobs:read" },
  { kind: "jobadder_brought", label: "The JobAdder archive you brought in: done, or paused", short: "JobAdder", permission: "jobadder.bring_all:manage" },
  { kind: "security", label: "Security: repeated failed sign-ins, role changes, new API keys, two-step turned off, big exports", short: "Security",
    permission: "auditlog:read" },
  { kind: "linkedin_fix", label: "LinkedIn companion: a fix HyPlug tried by itself was kept or stopped, waits for you, or needs a developer", short: "LinkedIn",
    permission: "companion.actions:manage" },
  // Only in the morning email, on the 1st: never in the bell.
  { kind: "stale_records", label: "Contacts and companies nobody touched for a year (in the morning email on the 1st)", short: "Stale",
    permission: ["contacts:read", "companies:read"] },
];
const SHORT = Object.fromEntries(KINDS.map((k) => [k.kind, k.short])) as Record<Kind, string>;

/** The bell's list (shared: the open-record tabs read it too, with no request of their own). */
export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: notificationsKey,
    enabled,
    queryFn: async () => unwrap(await api.GET("/v1/notifications")),
    refetchInterval: 30_000, // a formatted CV is said soon after it is ready
    retry: false,
  });
}

function BellIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

/** notifications: whether the person gets them; cvImportsFor: whose CV imports (from Outlook, WhatsApp and the LinkedIn side panel) it shows too. */
export function NotificationBell({ notifications = true, cvImportsFor }: { notifications?: boolean; cvImportsFor?: string }) {
  const queryClient = useQueryClient();
  const list = useNotifications(notifications);
  const imports = useCvImportCounts(cvImportsFor);
  const menu = useRef<HTMLDetailsElement>(null);
  // What was new when it was opened stays marked while it is open.
  const [shown, setShown] = useState<List | null>(null);
  const [telling, setTelling] = useState<Telling | null>(null);
  const seen = useMutation({
    // Up to the list shown (asOf): what came after it stays new. A refresh
    // already on its way would bring the old count back: it is cancelled.
    mutationFn: async (upTo: string) => {
      await queryClient.cancelQueries({ queryKey: notificationsKey });
      unwrap(await api.POST("/v1/notifications/seen", { body: { upTo } }));
    },
    onSuccess: () => {
      queryClient.setQueryData<List>(notificationsKey, (old) => old && { ...old, unseen: 0, items: old.items.map((i) => ({ ...i, new: false })) });
    },
  });
  // Marked while open; a click elsewhere or 30 seconds closes it.
  const { open, track } = useTopbarPanel(menu);
  // A profile made from an Outlook attachment shows among the CV imports above: not twice.
  const shownAbove = new Set(imports.views.map((v) => v.candidateId).filter(Boolean));
  const twice = (it: Schemas["Notification"]) => it.kind === "profile_created" && shownAbove.has(it.href.replace("#/candidates/", ""));
  const all = notifications ? list.data : undefined;
  const data = all && { ...all, items: all.items.filter((it) => !twice(it)), unseen: Math.max(0, all.unseen - all.items.filter((it) => it.new && twice(it)).length) };
  // Nothing to show yet; and the notifications first, when the person gets them, so the bell is never opened without them.
  if ((!data && imports.views.length === 0) || (notifications && list.isPending)) return null;
  // New: notifications, and CVs imported or failed since last looked at.
  const unseen = (data?.unseen ?? 0) + imports.done + imports.failed;
  const view = shown ?? data;
  // As the CV-imports icon did: one importing, orange (it is under way); else one failed, red; else a CV
  // imported or formatted since last looked, green.
  const cvReady = (data?.items.some((i) => (i.kind === "cv_formatted" || i.kind === "profile_created") && i.new) ?? false) || imports.done > 0;
  const cvState = imports.importing > 0 ? " cv-importing" : imports.failed > 0 ? " cv-failed" : cvReady ? " cv-ready" : "";
  const said = [unseen > 0 && `${String(unseen)} new`, data?.items.some((i) => i.kind === "cv_formatted" && i.new) && "a CV is formatted",
    cvImportsSaid(imports)].filter(Boolean).join(", ");
  const label = said ? `Notifications: ${said}` : "Notifications";
  return (
    <details ref={menu} className="bell" onToggle={(e) => {
      track(e);
      if (e.currentTarget.open) {
        if (data) setShown(data);
        if (data && data.unseen > 0) seen.mutate(data.asOf);
      } else {
        setShown(null);
        if (cvImportsFor) markCvImportsSeen(cvImportsFor);
        if (notifications) void queryClient.invalidateQueries({ queryKey: notificationsKey });
      }
    }}>
      <summary className={`settings-link topbar-shortcut bell-button${unseen > 0 ? " has-new" : ""}${cvState}`}
        aria-label={label} title={label} aria-expanded={open}>
        <BellIcon />
        {unseen > 0 && <span className="bell-count" aria-hidden="true">{unseen > 9 ? "9+" : unseen}</span>}
      </summary>
      <div className="bell-menu" role="dialog" aria-label="Notifications">
        {imports.views.length > 0 && <CvImportList views={imports.views} onOpen={() => { if (menu.current) menu.current.open = false; }} />}
        {view && <>
        <div className="bell-head">
          <strong>Notifications</strong>
          <a className="icon-action" href="#/account" aria-label="Choose what you get" data-tip="Choose what you get"
            onClick={() => { if (menu.current) menu.current.open = false; }}><GearIcon /></a>
        </div>
        {view.items.length === 0 ? (
          <p className="muted">Nothing needs you right now.</p>
        ) : (
          <ul>
            {view.items.map((it) => (
              <li key={it.id} className={`bell-item kind-${it.kind}${it.new ? " new" : ""}`}>
                <a href={it.href} onClick={() => { if (menu.current) menu.current.open = false; }}>
                  <span className="bell-kind">{SHORT[it.kind]}</span>
                  <span className="bell-title">{it.title}</span>
                  <span className="bell-detail muted">{it.detail}</span>
                </a>
                {it.tell && <TellActions tell={it.tell} onTell={(via) => {
                  if (menu.current) menu.current.open = false;
                  if (it.tell) setTelling({ tell: it.tell, via });
                }} />}
              </li>
            ))}
          </ul>
        )}
        </>}
      </div>
      {telling && <TellCandidate telling={telling} onClose={() => { setTelling(null); }} />}
    </details>
  );
}

/** Settings › Your account: which notifications you get, and the morning email. */
export function NotificationSettings({ permissions }: { permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const list = useNotifications();
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async (body: Schemas["NotificationSettings"]) => unwrap(await api.PUT("/v1/notifications/settings", { body })),
    onSuccess: (s) => {
      queryClient.setQueryData<List>(notificationsKey, (old) => old && { ...old, ...s });
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
      setSaved(true);
    },
  });
  const data = list.data;
  if (!data) {
    return list.isError ? (
      <section className="panel notification-settings" aria-label="Notifications">
        <h3>Notifications</h3>
        <ErrorMessage error={list.error} />
        <button type="button" className="link" onClick={() => { void list.refetch(); }}>Try again</button>
      </section>
    ) : null;
  }
  const kinds = KINDS.filter((k) => [k.permission].flat().some((p) => permissions.includes(p)));
  const put = (change: Partial<Schemas["NotificationSettings"]>) => {
    setSaved(false);
    save.mutate({ morningEmail: data.morningEmail, mutedKinds: data.mutedKinds, ...change });
  };
  return (
    <section className="panel notification-settings" aria-label="Notifications">
      <h3>Notifications</h3>
      <p className="muted">What shows in the bell at the top of every page, and in the morning email.</p>
      {kinds.map((k) => {
        const on = !data.mutedKinds.includes(k.kind);
        return (
          <label key={k.kind} className="switch-row">
            <input type="checkbox" role="switch" checked={on} disabled={save.isPending}
              onChange={() => { put({ mutedKinds: on ? [...data.mutedKinds, k.kind] : data.mutedKinds.filter((m) => m !== k.kind) }); }} />
            {k.label}
          </label>
        );
      })}
      <label className="switch-row morning">
        <input type="checkbox" role="switch" checked={data.morningEmail} disabled={save.isPending}
          onChange={() => { put({ morningEmail: !data.morningEmail }); }} />
        <span>Email me this list at 8:00 each morning <span className="muted">(only on mornings when there is something)</span></span>
      </label>
      {saved && <p role="status" className="muted">Saved.</p>}
      <SaveError error={save.error} shown={[]} onReload={() => { void list.refetch(); }} />
    </section>
  );
}
