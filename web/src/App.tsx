import { onlineManager, QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

import { api, ApiError, type Permission, unwrap } from "./api/client";
import { askSignIn, authLinkRoute, clearToken, getToken, setToken, shareSignIn, shareSignOut } from "./auth";
import { AiLimitNotice } from "./components/AiLimitNotice";
import { AiNotice } from "./components/AiNotice";
import { CalendarIcon, CloseIcon, IconActions, IconButton, IconLink, OutlookIcon, RefreshIcon } from "./components/ActionIcons";
import { TopbarDockMenu } from "./components/TopbarDockMenu";
import { isFullDockPage, useDockAsks } from "./components/docking";
import { glowClicked } from "./components/topbarGlow";
import { ErrorMessage } from "./components/ErrorMessage";
import { forgetPlace } from "./components/outlook/outlookPlace";
import { askInboxRefresh, useInboxChecking } from "./components/outlook/inboxRefresh";
import { NewVersionNotice } from "./components/NewVersionNotice";
import { NotificationBell } from "./components/Notifications";
import { ProfileMenu } from "./components/ProfileMenu";
import { careersRoute } from "./careersRoute";
import { PageErrorBoundary } from "./components/PageErrorBoundary";
import { OpenTabs } from "./components/OpenTabs";
import { forgetTabs, setTabsOwner } from "./components/openRecords";
import { clearCallDrafts, setDraftsOwner } from "./components/callDraft";
import { forgetPages } from "./components/keptPages";
import { PageSlots } from "./components/PageSlots";
import { SessionKeeper } from "./components/SessionKeeper";
import { SettingsLayout } from "./components/SettingsLayout";
import { BookingPage, bookingRoute } from "./pages/BookingPage";
import { ClientShortlistPage, shortlistRoute } from "./pages/ClientShortlistPage";
import { Careers } from "./pages/Careers";
import { ChoosePassword } from "./pages/ChoosePassword";
import { MicrosoftSignIn } from "./pages/MicrosoftSignIn";
import { microsoftRoute } from "./microsoft";
import { SignIn } from "./pages/SignIn";
import { Menu } from "./components/Menu";
import { localMail } from "./components/outlook/localMail";
import { stayIfGuarded } from "./leaveGuard";
import { Calendar, menu, OutlookMail, resolve, ROUTES, type Route } from "./routes";
import { SectionTitle } from "./pageTitle";
import { GlobalSearch } from "./components/GlobalSearch";

const newSessionQueries = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = (e: HashChangeEvent) => { if (!stayIfGuarded(e)) setHash(window.location.hash); }; // a page may ask to stay
    window.addEventListener("hashchange", onChange);
    return () => { window.removeEventListener("hashchange", onChange); };
  }, []);
  return hash;
}

/** Stops the app's reads (those going, and new ones) while a session ends. */
export async function pauseReads(client: QueryClient): Promise<void> {
  onlineManager.setOnline(false);
  await client.cancelQueries();
}

/** Lets reads go again (signed out: the sign-in page's). */
export function resumeReads(): void {
  onlineManager.setOnline(true);
}

/** Ends this session on the server too, so a copied token stops working; signing out locally never waits on it failing. */
async function endSession(): Promise<void> {
  try {
    await api.POST("/v1/auth/sign-out");
  } catch {
    // Offline or already signed out: the token still expires on its own.
  }
}

const calendarOverlayWidth = "(max-width: 1050px)";
function watchCalendarWidth(change: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(calendarOverlayWidth);
  media.addEventListener("change", change);
  return () => { media.removeEventListener("change", change); };
}
const calendarOverlaysPage = () => typeof window.matchMedia === "function" && window.matchMedia(calendarOverlayWidth).matches;

function Shell({ onSignOut }: { onSignOut: () => void }) {
  const client = useQueryClient();
  const hash = useHash();
  // One side dock at a time: the calendar or the mail, beside whatever page is open.
  const [dock, setDock] = useState<"calendar" | "mail" | null>(null);
  const setCalendarDocked = (on: boolean) => { setDock(on ? "calendar" : null); };
  // On a phone the pages are under a Menu button; opened at a page, it closes on going to another.
  const [menuOpenAt, setMenuOpenAt] = useState<string | null>(null);
  const calendarOverlay = useSyncExternalStore(watchCalendarWidth, calendarOverlaysPage);
  // Each dock's button shows under its top-bar icon (1.111.0); closing a dock goes back to the icon.
  const calendarLink = useRef<HTMLAnchorElement>(null);
  const mailLink = useRef<HTMLAnchorElement>(null);
  // The page before the full mail or calendar: docking either goes back to it, with the dock beside it.
  const lastPage = useRef(isFullDockPage(hash) ? "#/" : hash || "#/");
  useEffect(() => { if (!isFullDockPage(hash)) lastPage.current = hash || "#/"; }, [hash]);
  useDockAsks((kind) => {
    setDock(kind);
    window.location.hash = lastPage.current;
  });
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  if (me.error instanceof ApiError && me.error.code === "UNAUTHENTICATED") {
    onSignOut();
    return null;
  }
  // Only without data: a failed background refresh must not unmount the page
  // (and any form being filled in) for the last loaded profile.
  if (!me.data) return me.error ? <ErrorMessage error={me.error} /> : <p className="muted">Loading…</p>;

  // The open-record tabs are this user's own, and the call pages' drafts (another person's left here go).
  setTabsOwner(`${me.data.tenant.id}:${me.data.user.id}`); setDraftsOwner(`${me.data.tenant.id}:${me.data.user.id}`);
  const permissions = me.data.permissions;
  // Signing out (the button, or the countdown's): this person's tabs, place
  // in their mail and call pages' drafts (what was typed and not saved) are
  // forgotten, the session ends on the server, and every other tab of it signs
  // out too. A sign-in that lapsed keeps the drafts, for signing back in.
  const userId = me.data.user.id;
  const signOutEverywhere = () => {
    const token = getToken();
    forgetTabs(); forgetPlace(userId); clearCallDrafts();
    // The page's own reads stop first: one sent once the session has ended
    // would be refused (a 401) on its way out (1.129.1).
    void pauseReads(client).then(endSession).finally(() => { shareSignOut(token); onSignOut(); resumeReads(); });
  };
  const { route, id } = resolve(hash, permissions);
  // The browser tab names the section open (a record's page names the record instead: useTabName).
  const sectionName = route.menu?.label ?? ROUTES.find((r) => r.section === route.section && r.menu)?.menu?.label ?? "";
  const settingsPages = menu("settings", permissions);
  const inSettings = route.menu?.in === "settings";
  // Links to editors within a settings page should keep its forms mounted.
  const pageKey = inSettings ? hash.split("#", 2).join("#") : hash;
  const canUseCalendar = permissions.includes("calendars:use"), onCalendar = route.section === "calendar";
  const canUseMail = permissions.includes("emails:send");
  const showCalendarDock = canUseCalendar && dock === "calendar" && !onCalendar;
  // The mail beside other pages; on the mail page itself, the page is the mail.
  const showMailDock = canUseMail && dock === "mail" && route.section !== "outlook";
  const calendarModal = (showCalendarDock || showMailDock) && calendarOverlay;
  const closeMailDock = () => {
    setDock(null);
    requestAnimationFrame(() => { mailLink.current?.focus(); });
  };
  const closeCalendarDock = () => {
    setCalendarDocked(false);
    if (calendarModal) {
      requestAnimationFrame(() => { calendarLink.current?.focus(); });
    } else calendarLink.current?.focus();
  };
  // The dock button under an icon: beside the page shown, or, from its own full page, beside the page before.
  const dockBeside = (kind: "mail" | "calendar") => {
    if (kind === "mail") askInboxRefresh();
    setDock(kind);
    if (kind === "mail" ? route.section === "outlook" : onCalendar) window.location.hash = lastPage.current;
  };
  const menuOpen = menuOpenAt === hash;
  return (
    <div className={showMailDock ? "app-shell calendar-docked mail-docked" : showCalendarDock ? "app-shell calendar-docked" : "app-shell"}>
      {/* A sign-in that ended on its own ends here only: nothing to end on the server, and other tabs keep working. */}
      <SessionKeeper onSignOut={signOutEverywhere} onExpired={onSignOut} />
      <header className={menuOpen ? "topbar menu-open" : "topbar"} inert={calendarModal}>
        <span className="brand">Hy<span>Plug</span></span>
        <span className="app-version" title="HyPlug version">v{__APP_VERSION__}</span>
        <MainMenu routes={menu("main", permissions)} current={route.section} />
        <GlobalSearch permissions={permissions} />
        <div className="topbar-tools" onClickCapture={glowClicked}>
          {canUseMail && <TopbarDockMenu name="Outlook" href="#/outlook" icon={<OutlookIcon />} iconRef={mailLink} current={route.section === "outlook"} docked={showMailDock}
            onOpen={() => { askInboxRefresh(); if (dock === "mail") setDock(null); }} onDock={() => { dockBeside("mail"); }} onUndock={closeMailDock} />}
          {canUseCalendar && <TopbarDockMenu name="Calendar" href="#/calendar" icon={<CalendarIcon />} iconRef={calendarLink} current={onCalendar} docked={showCalendarDock}
            onOpen={() => { setCalendarDocked(false); }} onDock={() => { dockBeside("calendar"); }} onUndock={closeCalendarDock} />}
          {(permissions.includes("notifications:read") || permissions.includes("intake:create")) && <NotificationBell
            notifications={permissions.includes("notifications:read")} cvImportsFor={permissions.includes("intake:create") ? me.data.user.id : undefined} />}
          <button type="button" className="settings-link topbar-shortcut topbar-menu-button" aria-expanded={menuOpen} aria-controls="topbar-menu"
            aria-label={menuOpen ? "Close menu" : "Menu"} onClick={() => { setMenuOpenAt(menuOpen ? null : hash); }}>
            {menuOpen ? <CloseIcon /> : <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>}
          </button>
        </div>
        <ProfileMenu name={me.data.user.name} detail={`${me.data.role.replace("_", " ")} · ${me.data.tenant.name}`} initials={initials(me.data.user.name)}
          current={route.section === "account" || route.section === "help" ? route.section : inSettings ? "settings" : null} onSignOut={signOutEverywhere} />
      </header>
      <div className="shell-content">
        <div className="shell-page" inert={calendarModal}>
          <NewVersionNotice />
          <AiNotice permissions={permissions} />
          <AiLimitNotice permissions={permissions} />
          <OpenTabs hash={hash} />
          <SectionTitle name={sectionName} />
          <PageSlots shown={pageKey} render={(key) => {
            const page = key === pageKey ? { route, id } : resolve(key, permissions), content = page.route.render({ permissions, me: me.data, id: page.id });
            return page.route.menu?.in === "settings"
              ? <SettingsLayout section={page.route.section} pages={settingsPages} permissions={permissions}>{content}</SettingsLayout>
              : content;
          }} />
        </div>
        {calendarModal && <div className="calendar-dock-backdrop" aria-hidden="true" />}
        {showCalendarDock && <CalendarDock canMoveInterviews={permissions.includes("interviews:schedule")} userId={me.data.user.id} modal={calendarModal} onClose={closeCalendarDock} onOpenFull={() => { setDock(null); }} />}
        {showMailDock && <MailDock userId={me.data.user.id} permissions={permissions} modal={calendarModal} onClose={closeMailDock} onOpenFull={() => { setDock(null); }} />}
      </div>
    </div>
  );
}

function CalendarDock({ userId, canMoveInterviews, modal, onClose, onOpenFull }: { userId: string; canMoveInterviews: boolean; modal: boolean; onClose: () => void; onOpenFull?: () => void }) {
  const dock = useRef<HTMLElement>(null);
  useEffect(() => { dock.current?.focus(); }, []);
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && !event.defaultPrevented) onClose();
    // An appointment is a separate dialog rendered in a portal.
    if (!modal || event.key !== "Tab" || !event.currentTarget.contains(event.target as Node)) return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, summary, [tabindex]"))
      .filter((element) => element.tabIndex >= 0 && !element.matches(":disabled") && element.getClientRects().length > 0);
    const boundary = event.shiftKey ? controls[0] : controls.at(-1);
    if (event.target === boundary || event.target === event.currentTarget) {
      event.preventDefault();
      (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
    }
  };
  return (
    <aside ref={dock} id="calendar-dock" className="calendar-dock" aria-label="Calendar dock" tabIndex={-1}
      role={modal ? "dialog" : undefined} aria-modal={modal || undefined} onKeyDown={onKey}>
      <header className="calendar-dock-head">
        <h2>Calendar</h2>
        <IconActions label="Calendar dock">
          <IconLink label="Open full calendar" icon={<CalendarIcon />} href="#/calendar" onClick={onOpenFull} />
          <IconButton label="Close calendar dock" icon={<CloseIcon />} onClick={onClose} />
        </IconActions>
      </header>
      <PageErrorBoundary>
        <Suspense fallback={<p className="muted" role="status">Loading calendar…</p>}><Calendar docked userId={userId} canMoveInterviews={canMoveInterviews} /></Suspense>
      </PageErrorBoundary>
    </aside>
  );
}

/** The mailbox beside whatever page is open (inbox, reading, replying), kept as one moves around. */
export function MailDock({ userId, permissions, modal, onClose, onOpenFull }: { userId: string; permissions: Permission[]; modal: boolean; onClose: () => void; onOpenFull?: () => void }) {
  const dock = useRef<HTMLElement>(null);
  useEffect(() => { dock.current?.focus(); }, []);
  const checking = useInboxChecking();
  return (
    <aside ref={dock} id="mail-dock" className="calendar-dock mail-dock" aria-label="Mail dock" tabIndex={-1}
      role={modal ? "dialog" : undefined} aria-modal={modal || undefined}
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented && event.target === event.currentTarget) onClose(); }}>
      <header className="calendar-dock-head">
        <h2>Mail</h2>
        <IconActions label="Mail dock">
          <IconButton label="Refresh mail" tip={checking ? "Checking for new mail…" : "Refresh"} className={checking ? "spinning" : ""}
            icon={<RefreshIcon />} onClick={askInboxRefresh} />
          <IconLink label="Open full mail" icon={<OutlookIcon />} href="#/outlook" onClick={onOpenFull} />
          <IconButton label="Close mail dock" icon={<CloseIcon />} onClick={onClose} />
        </IconActions>
      </header>
      <PageErrorBoundary>
        <Suspense fallback={<p className="muted" role="status">Loading mail…</p>}>
          <OutlookMail docked userId={userId} permissions={permissions} canImportCv={permissions.includes("intake:create")} />
        </Suspense>
      </PageErrorBoundary>
    </aside>
  );
}

export function App() {
  useHash(); // re-render on navigation
  const [signedIn, setSignedIn] = useState(getToken() !== null);
  // A new browser tab (a record dragged out): another signed-in tab's sign-in, if one is open.
  // Never on a public page (careers, booking, a client's shortlist, an invitation).
  const isPublic = () => !!(careersRoute(window.location) || bookingRoute(window.location) || shortlistRoute(window.location)
    || authLinkRoute(window.location.hash) || microsoftRoute(window.location.hash));
  const [asking, setAsking] = useState(() => !signedIn && !isPublic());
  useEffect(() => {
    if (!asking) return;
    let live = true;
    void askSignIn().then((token) => {
      if (!live) return;
      if (token) { setToken(token); setSignedIn(true); }
      setAsking(false);
    });
    return () => { live = false; };
  }, [asking]);
  // Signed in: other new tabs may take this sign-in, renewals are shared, and
  // signing out in another tab of this session signs this one out.
  const signedOutElsewhere = useRef(() => {});
  useEffect(() => (signedIn ? shareSignIn(() => { signedOutElsewhere.current(); }) : undefined), [signedIn]);
  const [queryClient, setQueryClient] = useState(newSessionQueries);
  // The public careers page: never behind sign-in. (hash re-renders on change.)
  const careers = careersRoute(window.location);
  // A booking page: also public.
  const booking = bookingRoute(window.location);
  // A client's shortlist page: also public.
  const shortlist = shortlistRoute(window.location);
  // Invitation and password reset links: also never behind sign-in.
  const link = authLinkRoute(window.location.hash);
  // Back from Microsoft's sign-in: finished here, signed in or not.
  const microsoft = microsoftRoute(window.location.hash);
  const changeSession = (signedIn: boolean) => {
    // Pending mutations retain their original client. Give the next sign-in
    // a separate client so late responses cannot populate its cache.
    queryClient.clear();
    forgetPages(); // before the pages close: none is kept for the next sign-in
    setQueryClient(newSessionQueries());
    setSignedIn(signedIn);
  };
  // (Signing out with the button also forgets the open-record tabs, so the
  // next person on this browser never sees them; a sign-in that lapsed keeps them.)
  const signOut = () => { clearToken(); void localMail.forget(); changeSession(false); }; // the emails kept in this browser go too
  useEffect(() => { signedOutElsewhere.current = () => { forgetTabs(); clearCallDrafts(); signOut(); }; });
  return (
    <QueryClientProvider client={queryClient}>
      {booking ? (
        <BookingPage key={booking} token={booking} />
      ) : shortlist ? (
        <ClientShortlistPage key={shortlist} token={shortlist} />
      ) : careers ? (
        // Public: candidates are never asked to sign in.
        <Careers key={careers.slug} route={careers} pathStyle={!window.location.hash.startsWith("#/careers/")} />
      ) : microsoft ? (
        <MicrosoftSignIn onSignedIn={() => { changeSession(true); }} />
      ) : link ? (
        <ChoosePassword key={link.token} token={link.token} onSignedIn={() => { changeSession(true); }} />
      ) : signedIn ? (
        <Shell onSignOut={signOut} />
      ) : asking ? (
        <p className="muted page-loading" role="status">Opening…</p>
      ) : (
        <SignIn onSignedIn={() => { changeSession(true); }} />
      )}
    </QueryClientProvider>
  );
}

/** "Demo Recruiter" → "DR": the letters on the account button. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
}

/** The top bar's pages; the less used ones (Leads, Reports, Import) under "More". */
function MainMenu({ routes, current }: { routes: Route[]; current: string }) {
  const link = (r: Route, close?: () => void) => (
    <a key={r.section} href={r.menu?.href} aria-current={current === r.section ? "page" : undefined} onClick={close}>{r.menu?.label}</a>
  );
  const more = routes.filter((r) => r.menu?.more);
  const open = more.find((r) => r.section === current);
  return (
    <nav id="topbar-menu" aria-label="Main">
      {routes.filter((r) => !r.menu?.more).map((r) => link(r))}
      {more.length > 0 && (
        <Menu label={<>{open?.menu?.label ?? "More"} <span aria-hidden="true">▾</span></>} ariaLabel="More pages"
          className={open ? "more-pages here" : "more-pages"}>
          {(close) => more.map((r) => link(r, close))}
        </Menu>
      )}
    </nav>
  );
}
