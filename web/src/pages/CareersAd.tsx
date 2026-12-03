// One job ad on the public careers page (1.110.0): a coloured header with
// the facts at a glance, then a box per section of the ad, every one open,
// and the apply form last. "Apply now" stays at hand until the form is on
// screen.
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { type Schemas, unwrap } from "../api/client";
import { adSections, type AdSection, countryWords } from "../careersAd";
import { Inline } from "../components/AdText";
import { CV_TYPES } from "../components/DropZone";
import { SaveError } from "../components/SaveError";
import { formatDay, timeAgo, WORK_ARRANGEMENT, WORK_TYPE } from "../labels";
import { useRequiredFile } from "../requiredFields";

type Ad = Schemas["PublicJobAd"];

/** The facts in the header: where, type, way of working, pay, when posted, apply by. */
function facts(ad: Ad): [string, string][] {
  const where = [ad.location, ad.country ? countryWords(ad.country) : null].filter(Boolean).join(", ");
  const posted = timeAgo(ad.publishedAt);
  const all: [string, string | null][] = [
    ["Where", where || null],
    ["Type", ad.workType && WORK_TYPE[ad.workType]],
    ["Work", ad.workArrangement && WORK_ARRANGEMENT[ad.workArrangement]],
    ["Pay", ad.salaryText],
    ["Posted", posted.charAt(0).toUpperCase() + posted.slice(1)],
    ["Apply by", ad.closesOn && formatDay(ad.closesOn)],
  ];
  return all.filter((f): f is [string, string] => Boolean(f[1]));
}

export function AdPage({ slug, ad, company, via, back }: { slug: string; ad: Ad; company: string; via: string | undefined; back: string }) {
  useJobPostingData(ad, company);
  const { skills, sections } = useMemo(() => adSections(ad.description), [ad.description]);
  const form = useRef<HTMLElement>(null);
  const formInView = useInView(form);
  const [sent, setSent] = useState(false);
  const toForm = () => {
    form.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    form.current?.querySelector("input")?.focus({ preventScroll: true });
  };
  return (
    <article aria-label={ad.title} className="careers-ad">
      <header className="careers-hero">
        <div className="careers-in">
          <a href={back}>← All jobs</a>
          <h2>{ad.title}</h2>
          <dl className="careers-facts">
            {facts(ad).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div>
      </header>
      <div className="careers-in careers-sections">
        {skills.length > 0 && (
          <section className="careers-card" aria-label="Skills and tools">
            <h3>Skills and tools</h3>
            <ul className="careers-skills">{skills.map((s) => <li key={s}>{s}</li>)}</ul>
          </section>
        )}
        {sections.map((s, i) => <AdBox key={i} section={s} />)}
        <section ref={form} className="careers-card careers-apply" aria-label="Apply">
          <ApplyForm slug={slug} adId={ad.id} company={company} via={via} onSent={() => { setSent(true); }} />
        </section>
      </div>
      {!sent && !formInView && <button type="button" className="careers-apply-now" onClick={toForm}>Apply now</button>}
    </article>
  );
}

/** One section of the ad in its own box, always open: paragraphs, and points with ticks. */
function AdBox({ section }: { section: AdSection }) {
  const heading = section.heading ?? "About this job";
  const points = section.blocks.every((b) => b.kind === "bullets") ? section.blocks.reduce((n, b) => n + b.items.length, 0) : 0;
  return (
    <section className="careers-card" aria-label={heading}>
      <h3>{heading}{points > 1 && <>{" "}<small>{points} points</small></>}</h3>
      {section.blocks.map((b, i) => b.kind === "bullets" ? (
        <ul key={i} className="careers-ticks">{b.items.map((item, j) => <li key={j}><Inline text={item} /></li>)}</ul>
      ) : (
        <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Inline text={l} /></span>)}</p>
      ))}
    </section>
  );
}

/** Whether the element is on screen (always false where the browser cannot tell). */
function useInView(target: React.RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => { setInView(Boolean(entry?.isIntersecting)); }, { threshold: 0.15 });
    watch.observe(el);
    return () => { watch.disconnect(); };
  }, [target]);
  return inView;
}

function ApplyForm({ slug, adId, company, via, onSent }: { slug: string; adId: string; company: string; via: string | undefined; onSent: () => void }) {
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", phone: "", consent: false, website: "" });
  const [file, setFile] = useState<File | null>(null);
  const fileField = useRequiredFile(file);
  const apply = useMutation({
    mutationFn: async () => {
      const body = new FormData();
      body.append("firstName", form.firstName);
      body.append("lastName", form.lastName);
      body.append("email", form.email);
      body.append("phone", form.phone);
      if (form.consent) body.append("consent", "yes");
      body.append("website", form.website);
      if (via) body.append("via", via);
      if (file) body.append("file", file);
      const res = await fetch(`/v1/public/careers/${slug}/ads/${adId}/applications`, { method: "POST", body });
      if (!res.ok) unwrap({ error: await res.json(), response: res }); // throws the API's error
    },
    onSuccess: onSent,
  });
  if (apply.isSuccess) {
    return <p role="status" className="careers-thanks">Thank you. Your application has been received.</p>;
  }
  const text = (name: "firstName" | "lastName" | "email" | "phone", label: string, type = "text") => (
    <label className="field">{label}
      <input type={type} required={name === "firstName" || name === "email"} value={form[name]} autoComplete={name === "phone" ? "tel" : name === "email" ? "email" : name === "firstName" ? "given-name" : "family-name"}
        onChange={(e) => { setForm({ ...form, [name]: e.target.value }); }} />
    </label>
  );
  return (
    <form className="form-grid" aria-label="Apply" onSubmit={(e) => { e.preventDefault(); apply.mutate(); }}>
      <h3 className="full">Apply</h3>
      {text("firstName", "First name")}
      {text("lastName", "Last name")}
      {text("email", "Email", "email")}
      {text("phone", "Phone", "tel")}
      <label className="field full">CV (PDF, Word, text or a photo)
        <input ref={fileField} type="file" accept={CV_TYPES} onChange={(e) => { setFile(e.target.files?.[0] ?? null); }} />
      </label>
      {/* A trap for robots: hidden from people (and screen readers), so it stays empty. */}
      <label className="trap" aria-hidden="true">Website
        <input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => { setForm({ ...form, website: e.target.value }); }} />
      </label>
      <label className="row full">
        <input type="checkbox" required checked={form.consent} onChange={(e) => { setForm({ ...form, consent: e.target.checked }); }} />{" "}
        I agree that {company} keeps my details to handle my application.
      </label>
      <div className="full">
        <button type="submit" disabled={apply.isPending}>Send application</button>
      </div>
      <SaveError error={apply.error} shown={[]} onReload={() => { apply.reset(); }} />
    </form>
  );
}

const EMPLOYMENT: Record<NonNullable<Ad["workType"]>, string> = {
  full_time: "FULL_TIME", part_time: "PART_TIME", contract: "CONTRACTOR", temporary: "TEMPORARY", internship: "INTERN",
};

/**
 * Google for Jobs reads schema.org JobPosting data from the page. It is
 * added to <head> while the ad is shown (as JSON in a script tag, which
 * browsers never run), and removed when the visitor leaves the ad.
 */
export function jobPostingData(ad: Ad, company: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    title: ad.title,
    description: ad.description,
    datePosted: ad.publishedAt.slice(0, 10),
    ...(ad.closesOn ? { validThrough: ad.closesOn } : {}),
    ...(ad.workType ? { employmentType: EMPLOYMENT[ad.workType] } : {}),
    hiringOrganization: { "@type": "Organization", name: company },
    ...(ad.location || ad.country ? { jobLocation: { "@type": "Place", address: {
      "@type": "PostalAddress", ...(ad.location ? { addressLocality: ad.location } : {}), ...(ad.country ? { addressCountry: ad.country } : {}),
    } } } : {}),
    ...(ad.workArrangement === "remote" ? { jobLocationType: "TELECOMMUTE" } : {}),
  };
}

function useJobPostingData(ad: Ad, company: string) {
  useEffect(() => {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    // JSON.stringify cannot end the script element early: "<" is escaped.
    script.textContent = JSON.stringify(jobPostingData(ad, company)).replace(/</g, "\\u003c");
    document.head.appendChild(script);
    const title = document.title;
    document.title = `${ad.title} · ${company}`;
    return () => {
      script.remove();
      document.title = title;
    };
  }, [ad, company]);
}
