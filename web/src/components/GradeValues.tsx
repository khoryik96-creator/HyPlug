// A benefit's values by grade, to compare at a glance (1.297.0): short ones as
// pills, longer ones that name the same things ("Outpatient: ...; Hospital:
// ...") as a table with a column for each grade, any other a grade at a time.
import type { Benefit } from "./benefitRows";
import { FactLines, Words } from "./FactLines";
import { type Fact, factsOf } from "./facts";

/** A value longer than this is not for a pill (1.254.1). */
const LONG = 40;
/** More columns than this are too narrow to read, but for cells as short as these. */
const COLUMNS = 4;
const SHORT_COLUMNS = 6;
const SHORT_CELL = 30;

type Same = { grades: string; value: string };

/** Grades with the same value together, in the grades' order. */
export function sameTogether(byGrade: { grade: string; value: string }[]): Same[] {
  const out: Same[] = [];
  for (const { grade, value } of byGrade) {
    const same = out.find((x) => x.value === value);
    if (same) same.grades += `, ${grade}`;
    else out.push({ grades: grade, value });
  }
  return out;
}

const key = (f: Fact) => f.name?.toLowerCase();

/** The things the grades' values name, with what each grade gets; null when they do not name the same ones. */
export function compared(values: Same[]): { name: string; cells: string[][] }[] | null {
  if (values.length < 2 || values.length > SHORT_COLUMNS) return null;
  const columns = values.map((v) => {
    const facts: { fact: Fact; texts: string[] }[] = [];
    for (const fact of factsOf(v.value)) {
      const last = facts.at(-1);
      if (fact.goesOn && last) last.texts.push(fact.text);
      else facts.push({ fact, texts: [fact.text] });
    }
    return facts;
  });
  const names = new Map<string | undefined, string>();
  for (const { fact } of columns.flat()) if (fact.name && !names.has(key(fact))) names.set(key(fact), fact.name);
  const clear = columns.every((facts) => facts.every(({ fact }) => fact.name) && new Set(facts.map(({ fact }) => key(fact))).size === facts.length);
  // Grades that name different things would leave most of a table empty.
  if (!clear || names.size > 1.5 * Math.max(...columns.map((c) => c.length))) return null;
  if (values.length > COLUMNS && columns.flat().some(({ texts }) => texts.some((t) => t.length > SHORT_CELL))) return null;
  return [...names].map(([k, name]) => ({ name, cells: columns.map((facts) => facts.find(({ fact }) => key(fact) === k)?.texts ?? []) }));
}

export function GradeValues({ item, grade }: { item: Benefit; /** Only this grade's. */ grade: string | null }) {
  const values = sameTogether((item.byGrade ?? []).filter((x) => grade === null || x.grade === grade));
  if (values.length === 0) return <span className="muted">Not for {grade}</span>;
  if (values.every((v) => v.value.length <= LONG)) {
    return <span className="grade-values">{values.map((v) => <span key={v.value} className="grade-value"><i>{v.grades}</i><span><Words text={v.value.replace(/\s*\n\s*/g, "; ")} /></span></span>)}</span>;
  }
  const rows = compared(values);
  if (rows) {
    return (
      <div className="table-scroll">
        <table className="grade-table">
          <thead><tr><td />{values.map((v) => <th key={v.grades} scope="col"><i>{v.grades}</i></th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row">{r.name}</th>
                {r.cells.map((texts, i) => <td key={i} data-grade={values[i]?.grades}>{texts.length > 0 ? texts.map((t, j) => <span key={j}><Words text={t} /></span>) : "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <ul className="grade-lines">
      {values.map((v) => <li key={v.value}><i>{v.grades}</i><div><FactLines value={v.value} about={`${item.label}, ${v.grades}`} /></div></li>)}
    </ul>
  );
}
