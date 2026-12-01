// A CV Studio formatted CV drawn as its page (the Hyppies layout), every
// word typed on in place: the header, About Him / Her, each job and role,
// education, certifications and skills. What is typed stays in the page (it
// is read back on Save); adding or removing a whole job or school redraws it.
import type { KeyboardEvent } from "react";

import { IconButton, PlusIcon, TrashIcon } from "../ActionIcons";
import { type Cv, getPath, matchKey, toHtml } from "./pageText";

type Levels = Map<string, number>;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** No new lines in a one-line value: Enter does nothing there. */
const oneLine = (e: KeyboardEvent) => { if (e.key === "Enter") e.preventDefault(); };

function Field({ path, cv, label, className = "" }: { path: string; cv: Cv; label: string; className?: string }) {
  return <span className={`cvp-field ${className}`} contentEditable suppressContentEditableWarning role="textbox" aria-label={label}
    data-field={path} data-placeholder={label} onKeyDown={oneLine} dangerouslySetInnerHTML={{ __html: toHtml(getPath(cv, path)) }} />;
}

/** The items of a list as editable lines: Enter starts the next. */
function itemsHtml(items: unknown[], levels: Levels): string {
  const shown = items.filter((i) => typeof i === "string");
  if (shown.length === 0) return "<li><br></li>";
  return shown.map((i) => {
    const level = Math.min(levels.get(matchKey(text(i))) ?? 0, 8);
    return `<li data-level="${String(level)}" class="lvl-${String(level)}">${toHtml(i)}</li>`;
  }).join("");
}

/**
 * An editable box holding a real list (so its lines are still read out as a
 * list). joined: the value is one text of lines (CV Studio keeps some parts so,
 * e.g. a skills group's awards one per line), read back as lines again.
 */
function Lines({ path, items, levels, label, joined = false }: { path?: string; items: unknown[]; levels: Levels; label: string; joined?: boolean }) {
  return <div className="cvp-list" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label}
    data-list={path} data-joined={joined ? "true" : undefined} dangerouslySetInnerHTML={{ __html: `<ul>${itemsHtml(items, levels)}</ul>` }} />;
}

/** A text value: on one line, or as its lines when it has several (kept as lines). */
function Text({ path, cv, label, levels, className = "" }: { path: string; cv: Cv; label: string; levels: Levels; className?: string }) {
  const value = text(getPath(cv, path));
  return value.includes("\n")
    ? <Lines path={path} items={value.split("\n").filter((l) => l.trim() !== "")} levels={levels} label={label} joined />
    : <p className="cvp-line"><Field path={path} cv={cv} label={label} className={className} /></p>;
}

/** A role's bullets: runs of lines, and headings with their own lines (a project). */
function Bullets({ path, bullets, levels, label }: { path: string; bullets: unknown[]; levels: Levels; label: string }) {
  const parts: ({ lines: unknown[] } | { heading: string; under: unknown[]; at: number })[] = [];
  bullets.forEach((b, at) => {
    if (b !== null && typeof b === "object") {
      const g = b as { heading?: unknown; bullets?: unknown };
      parts.push({ heading: text(g.heading), under: list(g.bullets), at });
    } else {
      const last = parts[parts.length - 1];
      if (last && "lines" in last) last.lines.push(b);
      else parts.push({ lines: [b] });
    }
  });
  if (parts.length === 0) parts.push({ lines: [] });
  return (
    <div className="cvp-bullets" data-bullets={path}>
      {parts.map((p, i) => "lines" in p
        ? <Lines key={i} items={p.lines} levels={levels} label={label} />
        : <div key={i} className="cvp-group">
          <span className="cvp-field cvp-heading" contentEditable suppressContentEditableWarning role="textbox" aria-label={`${label}: heading`}
            data-heading="" onKeyDown={oneLine} dangerouslySetInnerHTML={{ __html: toHtml(p.heading) }} />
          <Lines items={p.under} levels={levels} label={`${label}: ${p.heading}`} />
        </div>)}
    </div>
  );
}

function Section({ title, onAdd, addLabel, children }: { title: string; onAdd?: () => void; addLabel?: string; children: React.ReactNode }) {
  return (
    <section className="cvp-section">
      <h3 className="cvp-sec"><span>{title}</span>{onAdd && addLabel && <IconButton label={addLabel} icon={<PlusIcon />} onClick={onAdd} className="cvp-add" />}</h3>
      {children}
    </section>
  );
}

export interface PageActions {
  addJob: () => void; removeJob: (i: number) => void; addSchool: () => void; removeSchool: (i: number) => void;
}

export function CvPage({ cv, levels, actions }: { cv: Cv; levels: Levels; actions: PageActions }) {
  const jobs = list(cv.work_experiences);
  const schools = list(cv.education);
  const skills = list(cv.skills);
  return (
    <article className="cvp-page" aria-label="The formatted CV">
      <div className="cvp-head">
        <div className="cvp-row">
          <div className="cvp-cell cvp-name"><Field path="candidate.name" cv={cv} label="Name" /></div>
          <div className="cvp-cell"><b>NOTICE PERIOD:</b><Field path="candidate.notice_period" cv={cv} label="Notice period" /></div>
        </div>
        <div className="cvp-row">
          <div className="cvp-cell"><b>CURRENT POSITION:</b><Field path="candidate.current_position" cv={cv} label="Current position" /></div>
          <div className="cvp-cell"><b>CURRENT COMPANY:</b><Field path="candidate.current_company" cv={cv} label="Current company" /></div>
        </div>
        <div className="cvp-row"><div className="cvp-cell"><b>LANGUAGES: </b><Field path="candidate.languages" cv={cv} label="Languages" /></div></div>
      </div>
      <div className="cvp-about"><Lines path="summary_bullets" items={list(cv.summary_bullets)} levels={levels} label="About Him / Her" /></div>

      <Section title="WORK EXPERIENCES" onAdd={actions.addJob} addLabel="Add a job">
        {jobs.map((_, i) => (
          <div key={i} className="cvp-entry">
            <IconButton label={`Remove job ${String(i + 1)}`} icon={<TrashIcon />} danger className="cvp-remove" onClick={() => { actions.removeJob(i); }} />
            <p className="cvp-line"><Field path={`work_experiences.${String(i)}.date_range`} cv={cv} label="Dates" /> | <Field path={`work_experiences.${String(i)}.company`} cv={cv} label="Company" /></p>
            {list(getPath(cv, `work_experiences.${String(i)}.roles`)).map((role, j) => {
              const at = `work_experiences.${String(i)}.roles.${String(j)}`;
              const reason = (role as Record<string, unknown> | null)?.reason_for_leaving;
              const hasReason = typeof reason === "string" && reason !== "";
              return (
                <div key={j} className="cvp-role">
                  <p className="cvp-line"><Field path={`${at}.title`} cv={cv} label="Job title" className="cvp-title" /></p>
                  {/* Under every title, to fill in; left blank, the Word file has no such line. */}
                  <p className={`cvp-line cvp-reason${hasReason ? "" : " cvp-unset"}`}><b>Reason for Leaving: </b><i><Field path={`${at}.reason_for_leaving`} cv={cv} label="Reason for leaving" /></i></p>
                  <Bullets path={`${at}.bullets`} bullets={list((role as Record<string, unknown> | null)?.bullets)} levels={levels} label={`Job ${String(i + 1)} bullets`} />
                </div>
              );
            })}
          </div>
        ))}
      </Section>

      <Section title="EDUCATION" onAdd={actions.addSchool} addLabel="Add education">
        {schools.map((_, i) => {
          const at = `education.${String(i)}`;
          return (
            <div key={i} className="cvp-entry">
              <IconButton label={`Remove education ${String(i + 1)}`} icon={<TrashIcon />} danger className="cvp-remove" onClick={() => { actions.removeSchool(i); }} />
              <p className="cvp-line"><Field path={`${at}.date_range`} cv={cv} label="Dates" /> | <Field path={`${at}.institution`} cv={cv} label="School" /></p>
              <p className="cvp-line"><Field path={`${at}.degree`} cv={cv} label="Degree" className="cvp-title" /></p>
              {["major", "cgpa", "honors", "description"].filter((k) => text(getPath(cv, `${at}.${k}`)) !== "").map((k) =>
                <Text key={k} path={`${at}.${k}`} cv={cv} levels={levels} label={k === "cgpa" ? "CGPA" : k.charAt(0).toUpperCase() + k.slice(1)} />)}
            </div>
          );
        })}
      </Section>

      <Section title="CERTIFICATIONS"><Lines path="certifications" items={list(cv.certifications)} levels={levels} label="Certifications" /></Section>

      {skills.length > 0 && <Section title="SKILLS">
        {skills.map((g, i) => {
          const items = (g as Record<string, unknown> | null)?.items;
          return (
            <div key={i} className="cvp-entry">
              <p className="cvp-line"><Field path={`skills.${String(i)}.category`} cv={cv} label="Skill group" className="cvp-title" /></p>
              {Array.isArray(items)
                ? <Lines path={`skills.${String(i)}.items`} items={items} levels={levels} label="Skills" />
                : <Text path={`skills.${String(i)}.items`} cv={cv} levels={levels} label="Skills" />}
            </div>
          );
        })}
      </Section>}
      <footer className="cvp-foot"><span>Private &amp; Confidential | © Hyppies.com</span><b>Hyppies</b></footer>
    </article>
  );
}
