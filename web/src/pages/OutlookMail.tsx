import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type CSSProperties, Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { ClockIcon, DockRightIcon, FileIcon, IconActions, IconButton, IconLink, PowerIcon, RefreshIcon, StepsIcon } from "../components/ActionIcons";
import { askDock } from "../components/docking";
import { ErrorMessage } from "../components/ErrorMessage";
import { Splitter, useStoredWidth } from "../components/Splitter";
import { WithPreviewBeside } from "../components/outlook/AttachmentPreview";
import { OutlookATSComposer } from "../components/outlook/OutlookATSComposer";
import { OutlookCommandBar, useOutlookChange } from "../components/outlook/OutlookCommandBar";
import { OutlookFolderPane, OutlookGroup, OutlookMessageRow } from "../components/outlook/OutlookMessageList";
import { OutlookFolderRail } from "../components/outlook/OutlookFolderRail";
import type { OutlookProfile } from "../components/outlook/OutlookProfileMail";
import { OutlookDraftEditor } from "../components/outlook/OutlookDraftEditor";
import { OutlookScheduledList } from "../components/outlook/OutlookScheduledList";
import { OutlookSendNote } from "../components/outlook/OutlookSendNote";
import { OutlookReadingPane, outlookBodyQuery } from "../components/outlook/OutlookReadingPane";
import { OutlookRules } from "../components/outlook/OutlookRules";
import { messageState, useCvImports, useGreenClock } from "../components/outlook/outlookCvImports";
import { loadPlace, savePlace } from "../components/outlook/outlookPlace";
import { localMail } from "../components/outlook/localMail";
import { useMailList } from "../components/outlook/mailList";
import { mailChecking, showInboxChecking, useInboxRefreshAsked } from "../components/outlook/inboxRefresh";
import { usePageHidden } from "../components/keptPages";
import "./outlook-workspace.css";

type Folder = Schemas["OutlookMailFolder"];

/** How many of the newest emails in a list are saved to this browser ahead of a click. */
export const SAVED_AHEAD = 20;

function watchWidth(change: () => void) {
  window.addEventListener("resize", change);
  return () => { window.removeEventListener("resize", change); };
}

/** The widest the message list may be: about half of what the folders leave, so the reading pane keeps room. */
export function listLimit(screen: number, folders: number): number {
  return Math.max(260, Math.min(760, Math.round((screen - folders - 80) * 0.55)));
}

export function OutlookMail({ canImportCv = false, permissions = [], userId, docked = false }: {
  canImportCv?: boolean; permissions?: Permission[];
  /** The signed-in person: the CVs they imported from their mail show on it. */
  userId?: string;
  /** In the side dock, beside another page: compact, and the address is that page's, not the mail's. */
  docked?: boolean;
}) {
  if (docked) return <OutlookWorkspace docked canImportCv={canImportCv} permissions={permissions} userId={userId} initialSearch="" initialThread="" />;
  const params = new URLSearchParams(window.location.hash.split("?")[1]);
  if (params.has("rules")) return <OutlookRules />;
  const candidateId = params.get("candidateId");
  const contactId = params.get("contactId");
  const profile = candidateId ? { candidateId } : contactId ? { contactId } : undefined;
  return <OutlookWorkspace key={params.toString()} profile={profile} canImportCv={canImportCv} permissions={permissions} userId={userId}
    initialSearch={params.get("search") ?? ""} initialThread={params.get("conversation") ?? ""}/>;
}

function OutlookWorkspace({ profile, canImportCv, initialSearch, initialThread, permissions, userId, docked = false }: {
  docked?: boolean;
  profile?: OutlookProfile;
  canImportCv: boolean;
  initialSearch: string;
  initialThread: string;
  permissions: Permission[];
  userId?: string;
}) {
  const client = useQueryClient();
  // Opened plainly (not for a profile, a search or a thread): back where they last were.
  const [last] = useState(() => (!profile && !initialSearch && !initialThread ? loadPlace(userId) : null));
  const [search, setSearch] = useState(initialSearch);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [linked, setLinked] = useState(!!profile && !initialSearch);
  const [folder, setFolder] = useState(last?.folder ?? "");
  const [thread, setThread] = useState(last?.thread || initialThread);
  const [offset, setOffset] = useState(0);
  const [previewing, setPreviewing] = useState(false); // an attachment beside the message: the folders and list make room
  const [selected, setSelected] = useState<string | undefined>(last?.selected || undefined);
  const [opened, setOpened] = useState<Schemas["OutlookMessage"]>(); // as it was listed: a search's fuller answer may leave it to a later page
  // The draft that was open: opened again once the mail shows it is still there.
  const [draftToReopen, setDraftToReopen] = useState(last?.draft ?? "");
  const [scheduled, setScheduled] = useState(false);
  const [sentNote, setSentNote] = useState<{ operation: "send" | "schedule"; sendId?: string } | null>(null);
  const [atsComposer, setATSComposer] = useState(false);
  // A null message starts a new draft.
  // fresh: just created here (new, reply, forward), so the signature goes in.
  const [draft, setDraft] = useState<{ id: string | null; focusMessage: boolean; fresh: boolean }>();
  const openDraft = (id: string | null, focusMessage = false, fresh = id === null || focusMessage) => { setDraft({ id, focusMessage, fresh }); };

  const result = useMailList({
    ...(linked ? profile : {}),
    folder: folder || undefined,
    search: search || undefined,
    conversation: thread || undefined,
    offset,
  });
  const sync = useMutation({
    mutationFn: async (disable: boolean) => {
      if (disable) {
        unwrap(await api.DELETE("/v1/outlook/mail"));
      } else {
        // The folder on screen is checked right after the Inbox (the Inbox when none is chosen).
        unwrap(await api.POST("/v1/outlook/mail", { params: { query: { folder: folder || undefined } } }));
      }
      return disable;
    },
    onSuccess: async (disabled) => {
      if (disabled) {
        setSelected(undefined);
        client.removeQueries({ queryKey: ["outlook", "body"] });
        void localMail.forget(); // nor kept in this browser
      }
      await client.invalidateQueries({ queryKey: ["outlook"] });
    },
  });
  const data = result.data;
  // The Outlook icon clicked (this page opened by it, or already open): new mail is asked for.
  // A candidate's mail (profile) or a page kept hidden leaves it to the mailbox on screen.
  const keptBehind = usePageHidden(); // kept behind another page of HyPlug: nothing is loaded ahead
  const refresh = useInboxRefreshAsked(keptBehind || !!profile);
  useEffect(() => {
    if (!refresh.wanted || !data) return;
    // Sync off or Outlook disconnected: the click does not turn it on, nor show an error.
    if (refresh.take() && data.connected && data.enabled && !sync.isPending) sync.mutate(false); // even while a folder still loads
  }, [refresh.wanted, data]); // eslint-disable-line react-hooks/exhaustive-deps -- asked once per click
  const checking = (mailChecking(data) || (sync.isPending && !sync.variables)) && !profile;
  useEffect(() => { if (!profile) showInboxChecking(checking); }, [checking, profile]);
  useEffect(() => () => { if (!profile) showInboxChecking(false); }, [profile]);
  if (draftToReopen && data) {
    setDraftToReopen("");
    if (data.items.some((m) => m.id === draftToReopen && m.isDraft)) setDraft({ id: draftToReopen, focusMessage: false, fresh: false });
  }
  useEffect(() => {
    if (profile || search) return; // a profile's or a search's mail is not where they work from
    savePlace(userId, { folder, thread, selected: selected ?? "", draft: draft?.id ?? "" });
  }, [profile, search, userId, folder, thread, selected, draft?.id]);
  const folders = data?.folders ?? [];
  const active = data?.items.find((item) => item.id === selected) ?? (search && opened?.id === selected ? opened : undefined);
  // Loaded ahead of a click, as Outlook does: the message below the open one,
  // and one the pointer rests on (a moment, not every row it passes over).
  const below = active && data ? data.items[data.items.indexOf(active) + 1] : undefined;
  const belowId = below && !below.isDraft ? below.id : undefined;
  useEffect(() => { if (belowId) client.query(outlookBodyQuery(belowId)).catch(() => undefined); }, [client, belowId]);
  // The newest of the list saved to this browser's copy meanwhile, one at a
  // time and only while the page is seen (the tab, and in HyPlug), so they
  // open at once (localMail).
  const newest = (data?.items ?? []).filter((m) => !m.isDraft).slice(0, SAVED_AHEAD).map((m) => m.id).join(",");
  useEffect(() => {
    if (!localMail.available || !newest || keptBehind) return;
    let stopped = false;
    const start = window.setTimeout(() => {
      void (async () => {
        for (const id of newest.split(",")) {
          if (stopped || document.hidden) return;
          await client.query(outlookBodyQuery(id)).catch(() => undefined);
        }
      })();
    }, 2000);
    return () => { stopped = true; window.clearTimeout(start); };
  }, [client, newest, keptBehind]);
  const resting = useRef<number | undefined>(undefined);
  const aboutToOpen = (item: Schemas["OutlookMessage"]) => {
    window.clearTimeout(resting.current);
    if (!item.isDraft) resting.current = window.setTimeout(() => { client.query(outlookBodyQuery(item.id)).catch(() => undefined); }, 150);
  };
  const inbox = folders.find((item) => item.kind === "inbox")?.id;
  const activeFolder = folder || (!search && !thread && !linked ? inbox : undefined);

  function chooseFolder(item: Folder) {
    setFolder(item.id);
    setThread("");
    setSearch("");
    setSearchInput("");
    setLinked(false);
    setOffset(0);
    setSelected(undefined);
  }

  const change = useOutlookChange();
  // The folder pane and the message list are as wide as last dragged.
  const [foldersWidth, setFoldersWidth] = useStoredWidth("hiringplug.outlook.foldersWidth", 200, 140, 360);
  const [storedList, setListWidth] = useStoredWidth("hiringplug.outlook.listWidth", 380, 260, 760);
  const screen = useSyncExternalStore(watchWidth, () => window.innerWidth);
  const listMax = listLimit(screen, foldersWidth);
  const listWidth = Math.min(storedList, listMax); // as shown, so dragging back starts where the bar is
  const imports = useCvImports(userId);
  const greenNow = useGreenClock(imports); // a CV made shows green for a while, then the message is plain again
  const items = data?.items ?? [];
  /** Opens a message; Outlook marks it read as it opens. */
  function open(id: string) {
    setSelected(id);
    const item = items.find((m) => m.id === id);
    setOpened(item && { ...item, isRead: true });
    if (item && !item.isRead && !item.isDraft) change.mutate({ id, change: { isRead: true } });
  }
  /** Moves a message (Delete is a move to Deleted Items), then shows the next one, as Outlook does. */
  function move(id: string, folderId: string) {
    const at = items.findIndex((m) => m.id === id);
    const next = items[at + 1] ?? items[at - 1];
    change.mutate({ id, change: { folderId } });
    if (id === selected) setSelected(next && !next.isDraft ? next.id : undefined);
  }

  const Root = docked ? "div" : "main";
  // Docked with its folders shown: the folders as a rail of icons, these actions at its foot (no row above).
  const railed = docked && !scheduled && data?.enabled === true && folders.length > 0;
  const actions = (
  <IconActions label="Outlook actions" glow>
    {data?.enabled && <IconButton label="Write with HyPlug" icon={<FileIcon />} onClick={() => { setATSComposer(true); }} />}
    <IconButton label={scheduled ? "Back to mail" : "Scheduled"} icon={<ClockIcon />} pressed={scheduled}
      onClick={() => { setScheduled(!scheduled); }} />
    {!docked && <IconButton label="Dock mail" tip="Dock mail: beside the page you were on" icon={<DockRightIcon />} onClick={() => { askDock("mail"); }} />}
    {data?.enabled && <>
      {!docked && <IconLink label="Inbox rules" icon={<StepsIcon />} href="#/outlook?rules=1" />}
      {!docked && <IconButton label="Refresh" tip={checking ? "Checking for new mail…" : "Refresh"} className={checking ? "spinning" : ""}
        icon={<RefreshIcon />} disabled={sync.isPending} onClick={() => { sync.mutate(false); }} />}
      {!docked && <IconButton label="Turn off sync" icon={<PowerIcon />} danger disabled={sync.isPending} onClick={() => {
        if (window.confirm("Turn off Outlook sync? Pending sends will be cancelled and HyPlug’s profile links removed. Mail and drafts stay in Outlook.")) sync.mutate(true);
      }} />}
    </>}
  </IconActions>
  );
  return <Root className={docked ? "outlook-page outlook-docked" : "outlook-page"}>
    {!railed && <div className="row spread">
      {!docked && <h2>Outlook Mail</h2>}
      {actions}
    </div>}
    <ErrorMessage error={result.error ?? sync.error}/>
    {sentNote && <OutlookSendNote key={sentNote.sendId} operation={sentNote.operation} sendId={sentNote.sendId}
      onDismiss={() => { setSentNote(null); }} />}
    {result.isPending && <p className="muted">Loading Outlook Mail…</p>}
    {!scheduled && data && !data.connected && <section className="panel">
      <p>Connect your Microsoft mailbox to use Outlook Mail.</p>
      <a className="button" href="#/email-connection">Email connection</a>
    </section>}
    {!scheduled && data?.connected && !data.enabled && <section className="panel">
      <p>Sync your folders and recent messages. Only you can see your Outlook mail here.</p>
      <button className="primary" type="button" disabled={sync.isPending} onClick={() => { sync.mutate(false); }}>Enable sync</button>
    </section>}
    {!scheduled && data?.enabled && <>
      {data.error && <p className="warning" role="alert">{data.error}</p>}
      {data.syncing && <p className="muted" role="status">Syncing Outlook folders…</p>}
      {checking && !data.syncing && <p className="muted" role="status">Checking Outlook for new mail…</p>}
      <section className={`panel outlook-workspace${previewing ? " previewing" : ""}`} style={{ "--outlook-folders": `${String(foldersWidth)}px`, "--outlook-list": `${String(listWidth)}px` } as CSSProperties}>
        {!docked && <>
          <OutlookFolderPane folders={folders} active={activeFolder} onChoose={chooseFolder} />
          <Splitter label="Folder pane width" value={foldersWidth} min={140} max={360} onChange={setFoldersWidth} />
        </>}
        {/* Docked beside a page: the folders as a narrow rail of icons, named on hover. */}
        {railed && <OutlookFolderRail folders={folders} active={activeFolder} onChoose={chooseFolder} footer={actions} />}
        <div className="outlook-content">
          <div className="outlook-topbar">
          <OutlookCommandBar message={active} folders={folders} busy={change.isPending}
            canCompose={folders.some((item) => item.kind === "drafts")} onNew={() => { openDraft(null); }}
            onMove={(folderId) => { if (active) move(active.id, folderId); }}
            onRead={(isRead) => { if (active) change.mutate({ id: active.id, change: { isRead } }); }} />
          <form className="row outlook-search" role="search" onSubmit={(e) => { e.preventDefault(); setSearch(searchInput.trim()); setFolder(""); setThread(""); setLinked(false); setOffset(0); setSelected(undefined); }}>
            <input type="search" aria-label="Search Outlook mail" placeholder="Search mail: words, names or addresses" maxLength={254} value={searchInput} onChange={(e) => { setSearchInput(e.target.value); }}/>
            <button type="submit">Search</button>
            {profile && <button type="button" aria-pressed={linked} onClick={() => {
              setLinked(true); setThread(""); setFolder(""); setSearch(""); setSearchInput(""); setOffset(0); setSelected(undefined);
            }}>Linked to profile</button>}
            {thread && <button type="button" onClick={() => { setThread(""); setOffset(0); }}>Back to messages</button>}
          </form>
          </div>
          <ErrorMessage error={change.error} />
          <div className="outlook-columns">
            <div className="outlook-messages" aria-label="Messages">
              {search && data.searchNote && <p className="muted outlook-search-note" role="status">{data.searchNote}</p>}
              {!result.waiting && data.items.length === 0 && <p className="muted">No messages to display.</p>}
              {data.items.map((item, i) => <Fragment key={item.id}>
                <OutlookGroup item={item} before={data.items[i - 1]} />
                <OutlookMessageRow item={item} selected={item.id === selected} folders={folders} search={search}
                  cvImport={messageState(imports, item.id, greenNow)}
                  onOpen={() => { if (item.isDraft) openDraft(item.id); else open(item.id); }} onAboutToOpen={() => { aboutToOpen(item); }}
                  onMove={(folderId) => { move(item.id, folderId); }}
                  onFlag={() => { change.mutate({ id: item.id, change: { flagged: !item.flagged } }); }} />
              </Fragment>)}
              {result.waiting && <p className="muted outlook-waiting" role="status">{search ? "Searching Outlook…" : "Loading…"}</p>}
              {(offset > 0 || data.nextOffset != null) && <div className="row outlook-actions">
                <button type="button" disabled={!offset} onClick={() => { setOffset(Math.max(0, offset - 50)); }}>Previous</button>
                <button type="button" disabled={data.nextOffset == null} onClick={() => { setOffset(data.nextOffset ?? offset); }}>Next</button>
              </div>}
            </div>
            {!docked && <Splitter label="Message list width" value={listWidth} min={260} max={listMax} onChange={(w) => { setListWidth(Math.min(w, listMax)); }} />}
            {active ? <WithPreviewBeside key={active.id} enabled={!docked} onShowing={setPreviewing}>
              <OutlookReadingPane message={active} folders={folders} profile={profile} linked={linked}
                canImportCv={canImportCv} userId={userId} onOpenDraft={openDraft}
                onThread={() => { setThread(active.conversation); setSearch(""); setFolder(""); setOffset(0); }} />
            </WithPreviewBeside> : <p className="outlook-empty muted">Select a message to read it.</p>}
          </div>
        </div>
      </section>
    </>}
    {scheduled && <OutlookScheduledList onOpen={(id) => { openDraft(id); }}/>}
    {atsComposer && <OutlookATSComposer inDock={docked} permissions={permissions} profile={profile} onClose={() => { setATSComposer(false); }} />}
    {draft && <OutlookDraftEditor inDock={docked} key={draft.id ?? "new"} id={draft.id} focusMessage={draft.focusMessage} fresh={draft.fresh}
      permissions={permissions} about={profile ?? {}} onClose={(operation, sendId) => {
      setDraft(undefined);
      // Stay where you were (as Outlook does); a line says how the send goes.
      if (operation === "send" || operation === "schedule") setSentNote({ operation, sendId });
    }}/>}
  </Root>;
}
