import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import type { Schemas } from "../../api/client";
import { movable, movedTimes, STEP_MINUTES, stepsFor, whyFixed } from "./blockMove";
import { addDays, dateLabel, sameDay, startDay, timeLabel } from "./dates";
import { UnsentMark } from "./UnsentInvites";

type Event = Schemas["CalendarEvent"];
const hour = 3600000;
const rowHeight = 64;

type Column = {
  day: Date;
  from: number;
  to: number;
  events: Event[];
};
type Block = { event: Event; start: number; end: number; lane: number; columns: number };
/** A meeting being dragged: from where, how far (in 15-minute steps and days), and whether by its bottom edge. */
type Drag = { id: string; x: number; y: number; width: number; steps: number; days: number; stretch: boolean; moved: boolean };

function offset(instant: number, column: Column, week: boolean) {
  if (instant <= column.from) return 0;
  if (instant >= column.to) return week ? 24 : (column.to - column.from) / hour;
  if (!week) return (instant - column.from) / hour;
  const wall = new Date(instant);
  return wall.getHours() + wall.getMinutes() / 60 + wall.getSeconds() / 3600;
}

function placeEvents(column: Column, week: boolean, hours: number): Block[] {
  const blocks = column.events.filter((event) => !event.allDay).map((event) => {
    const from = offset(Date.parse(event.startsAt), column, week);
    const to = Math.min(hours, Math.max(offset(Date.parse(event.endsAt), column, week), from + .5));
    return { event, start: from, end: to, lane: 0, columns: 1 };
  }).sort((a, b) => a.start - b.start || b.end - a.end);

  let group: Block[] = [];
  let laneEnds: number[] = [];
  for (const block of blocks) {
    if (laneEnds.every((due) => due <= block.start)) {
      for (const member of group) member.columns = laneEnds.length;
      group = [];
      laneEnds = [];
    }
    const available = laneEnds.findIndex((due) => due <= block.start);
    block.lane = available < 0 ? laneEnds.length : available;
    laneEnds[block.lane] = block.end;
    group.push(block);
  }
  for (const block of group) block.columns = laneEnds.length;
  return blocks;
}

function atHour(from: number, index: number, week: boolean) {
  if (!week) return new Date(from + index * hour);
  const date = new Date(from);
  date.setHours(index);
  return date;
}

export function CalendarTimeGrid({ days, events, onOpen, onCreate, onMove, canMoveInterviews = false }: {
  days: Date[];
  events: Event[];
  onOpen: (event: Event) => void;
  onCreate?: (start: Date) => void;
  /** Moves or stretches a meeting (1.173.0): its new start and end. */
  onMove?: (event: Event, start: Date, end: Date) => void;
  /** Interviews move too (interviews:schedule). */
  canMoveInterviews?: boolean;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragged = useRef(false); // the click that ends a drag opens nothing
  const week = days.length > 1;
  const [today] = useState(() => startDay(new Date()));
  const first = days[0] ?? today;
  const from = first.getTime();
  const hours = week ? 24 : (addDays(first, 1).getTime() - from) / hour;
  const columns = days.map((day): Column => {
    const from = day.getTime();
    const to = addDays(day, 1).getTime();
    return { day, from, to, events: events.filter((event) => Date.parse(event.startsAt) < to && Date.parse(event.endsAt) > from) };
  });
  const rows = Array.from({ length: Math.ceil(hours) }, (_, index) => index);
  const height = (index: number) => rowHeight * Math.min(1, hours - index);
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const morning = startDay(new Date(from));
    morning.setHours(8);
    if (viewport.current) viewport.current.scrollTop = (week ? 8 : (morning.getTime() - from) / hour) * rowHeight;
  }, [from, week]);
  const allDay = columns.map((column) => column.events.filter((event) => event.allDay));
  const gridTemplateColumns = `var(--day-label-width) repeat(${days.length}, minmax(0,1fr))`;
  // Week columns share a wall-clock axis. Use a fixed UTC reference for its
  // labels so a lost or repeated DST hour cannot shift the other days' rows.
  const weekHour = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", hour: "2-digit", minute: "2-digit" });
  const labelFor = (index: number, half = false) => week ? weekHour.format(index * hour + (half ? hour / 2 : 0)) : timeLabel(new Date(atHour(from, index, false).getTime() + (half ? hour / 2 : 0)).toISOString());
  // What the hour rows show: "9 AM", as Outlook writes them (labelFor names the slot buttons).
  const weekHourShort = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", hour: "numeric" });
  const shownHour = (index: number) => week ? weekHourShort.format(index * hour) : atHour(from, index, false).toLocaleTimeString(undefined, { hour: "numeric" });
  const dayIndex = (event: Event) => columns.findIndex((c) => Date.parse(event.startsAt) >= c.from && Date.parse(event.startsAt) < c.to);
  function begin(e: PointerEvent<HTMLElement>, event: Event, stretch: boolean) {
    // Mouse and pen only: a finger on a meeting scrolls the calendar, as on a phone it should.
    if (!onMove || !movable(event, canMoveInterviews) || e.button !== 0 || e.pointerType === "touch") return;
    const column = e.currentTarget.closest(".calendar-time-column");
    try { e.currentTarget.closest("button")?.setPointerCapture(e.pointerId); } catch { /* the drag still follows while the pointer stays on it */ }
    dragged.current = false;
    setDrag({ id: event.id, x: e.clientX, y: e.clientY, width: column?.getBoundingClientRect().width ?? 0, steps: 0, days: 0, stretch, moved: false });
  }
  function follow(e: PointerEvent<HTMLElement>, event: Event) {
    if (drag?.id !== event.id) return;
    const at = dayIndex(event);
    const wanted = week && drag.width > 0 && !drag.stretch ? Math.round((e.clientX - drag.x) / drag.width) : 0;
    // Within the days shown; a meeting that began before them moves in time only.
    const shift = at < 0 ? 0 : Math.max(-at, Math.min(columns.length - 1 - at, wanted));
    const moved = drag.moved || Math.abs(e.clientY - drag.y) > 4 || Math.abs(e.clientX - drag.x) > 4;
    setDrag({ ...drag, steps: stepsFor(e.clientY - drag.y, rowHeight), days: shift, moved });
  }
  function finish(event: Event) {
    if (drag?.id !== event.id) return;
    setDrag(null);
    if (!drag.moved || !onMove) return;
    dragged.current = true;
    if (drag.steps === 0 && drag.days === 0) return;
    const { start, end } = movedTimes(event.startsAt, event.endsAt, drag.steps, drag.days, drag.stretch);
    onMove(event, start, end);
  }
  // Alt+arrows: up and down by 15 minutes, left and right a day (Week); with Shift, the end only.
  function byKeys(e: KeyboardEvent<HTMLButtonElement>, event: Event) {
    if (!onMove || !movable(event, canMoveInterviews) || !e.altKey) return;
    const steps = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    const shift = week && !e.shiftKey ? (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0) : 0;
    const at = dayIndex(event);
    if (steps === 0 && (shift === 0 || at < 0 || at + shift < 0 || at + shift >= columns.length)) return;
    e.preventDefault();
    const { start, end } = movedTimes(event.startsAt, event.endsAt, steps, at < 0 ? 0 : shift, e.shiftKey);
    onMove(event, start, end);
  }
  return <section aria-label={week ? "Week calendar" : "Day calendar"} className="calendar-day-view">
    <div ref={viewport} className="calendar-day-scroll">
      <div className={week ? "calendar-time-width" : undefined}>
        {week && <div className="calendar-time-head" style={{ gridTemplateColumns }}>
          <div />
          {columns.map((column) => <strong key={column.from} className={sameDay(column.day, today) ? "calendar-time-today" : undefined}>{dateLabel(column.day)}</strong>)}
        </div>}
        {allDay.some((day) => day.length > 0) && <div className="calendar-day-all" style={{ gridTemplateColumns }}>
          <span className="small muted">All day</span>
          {allDay.map((day, index) => <div key={columns[index]?.from}>{day.map((event) => <button key={event.id} type="button" className={eventClass(event)} onClick={() => { onOpen(event); }}>{event.title}<UnsentMark event={event} /></button>)}</div>)}
        </div>}
        <div className="calendar-time-body" style={{ gridTemplateColumns }}>
          <div className="calendar-time-labels">
            {rows.map((index) => <time key={index} style={{ height: height(index) }}>{shownHour(index)}</time>)}
          </div>
          {columns.map((column) => <div key={column.from} className="calendar-time-column" role={week ? "group" : undefined} aria-label={week ? dateLabel(column.day) : undefined}>
            {rows.map((index) => {
              const slot = atHour(column.from, index, week);
              const available = !week || slot.getHours() === index;
              return <div key={index} className="calendar-hour" style={{ height: height(index) }}>
                {/* The hour's top half starts at :00, its bottom half at :30 (1.228.3). */}
                {onCreate && available && <button type="button" aria-label={`New appointment ${week ? dateLabel(column.day) + " " : ""}at ${labelFor(index)}`}
                  onClick={() => { onCreate(slot); }}/>}
                {onCreate && available && <button type="button" aria-label={`New appointment ${week ? dateLabel(column.day) + " " : ""}at ${labelFor(index, true)}`}
                  onClick={() => { onCreate(new Date(slot.getTime() + hour / 2)); }}/>}
              </div>;
            })}
            <div className="calendar-day-timed">
              {placeEvents(column, week, hours).map(({ event, start, end, lane, columns }) => {
                const moving = drag?.id === event.id && drag.moved ? drag : null;
                const step = STEP_MINUTES / 60 * rowHeight;
                const height = Math.max(step, (end - start) * rowHeight + (moving?.stretch ? moving.steps * step : 0));
                // As Outlook: the title first, then the time; one line when the meeting is short.
                const short = height < 44;
                const can = onMove ? movable(event, canMoveInterviews) : null;
                const shown = moving ? movedTimes(event.startsAt, event.endsAt, moving.steps, moving.days, moving.stretch) : null;
                const fixed = onMove ? whyFixed(event, canMoveInterviews) : "";
                return <button key={event.id} type="button"
                  className={`${eventClass(event)}${short ? " calendar-event-short" : ""}${short && columns > 1 ? " calendar-event-narrow" : ""}${can ? " calendar-event-movable" : ""}${moving ? " calendar-event-moving" : ""}`}
                  onClick={() => { if (dragged.current) { dragged.current = false; return; } onOpen(event); }}
                  onPointerDown={(e) => { begin(e, event, false); }} onPointerMove={(e) => { follow(e, event); }}
                  onPointerUp={() => { finish(event); }} onPointerCancel={() => { setDrag(null); }} onKeyDown={(e) => { byKeys(e, event); }}
                  style={{ top: start * rowHeight, height, left: `${lane / columns * 100}%`, width: `calc(${100 / columns}% - 4px)`,
                    transform: moving && !moving.stretch ? `translate(${String(moving.days * moving.width)}px, ${String(moving.steps * step)}px)` : undefined }}
                  title={`${timeLabel(event.startsAt)}–${timeLabel(event.endsAt)} · ${event.title}${can ? " · Drag to move, or its bottom edge to change its length (Alt+arrows with keys)" : fixed ? ` · ${fixed}` : ""}`}>
                  <span className="calendar-event-title">{event.title}</span>
                  <span className="calendar-event-time">{shown ? clockRange(shown.start.toISOString(), shown.end.toISOString()) : clockRange(event.startsAt, event.endsAt)}</span>
                  <UnsentMark event={event} />
                  {can && <span className="calendar-event-stretch" aria-hidden="true" onPointerDown={(e) => { e.stopPropagation(); begin(e, event, true); }} />}
                </button>;
              })}
            </div>
          </div>)}
        </div>
      </div>
    </div>
  </section>;
}

/** "9:00 – 9:30 AM", or "11:30 AM – 1:00 PM" across noon. */
export function clockRange(from: string, to: string): string {
  const at = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const [a, b] = [at(from), at(to)];
  const period = (s: string) => /\s?([AP]M)$/i.exec(s)?.[1];
  return period(a) && period(a) === period(b) ? `${a.replace(/\s?[AP]M$/i, "")} – ${b}` : `${a} – ${b}`;
}

function eventClass(event: Event) {
  return `calendar-event calendar-source-${event.source}${event.status === "cancelled" ? " calendar-cancelled" : ""}`;
}
