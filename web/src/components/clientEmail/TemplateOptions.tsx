import type { Schemas } from "../../api/client";

type Template = Schemas["EmailTemplate"];

/** A template picker's choices: the person's own apart from the company's, once they have some (1.269.0). */
export function TemplateOptions({ items = [] }: { items?: Template[] }) {
  const own = items.filter((t) => !t.shared);
  const company = items.filter((t) => t.shared);
  const options = (list: Template[]) => list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>);
  if (own.length === 0) return <>{options(company)}</>;
  return (
    <>
      <optgroup label="Your own">{options(own)}</optgroup>
      {company.length > 0 && <optgroup label="The company&apos;s">{options(company)}</optgroup>}
    </>
  );
}
