// The candidates in the message kept in step with who is chosen: a candidate
// taken off loses their row (or block), and the rest follow the new order.
// A row the writer added to the table themselves (Row above or below, 1.246.0) is
// no candidate's: it stays where it is, between the same places, and its
// writing keeps the table even once every candidate in it is taken off.

/** Takes off the candidates removed and puts the rest in order, in each candidate section of box. */
export function updateCandidates(box: HTMLElement, removeIds: readonly string[] = [], order: readonly string[] = []) {
  for (const section of box.querySelectorAll('[data-candidate-summary="true"]')) {
    for (const row of section.querySelectorAll("[data-candidate-id]")) if (removeIds.includes(row.getAttribute("data-candidate-id") ?? "")) row.remove();
    const rows = [...section.querySelectorAll<HTMLElement>("[data-candidate-id]")];
    if (rows.length === 0) {
      if (!writtenRows(section)) section.remove();
      continue;
    }
    // Each list (a table's body, or the blocks) has its candidates' places: the candidates swap places, other rows stay put.
    for (const parent of new Set(rows.map((r) => r.parentElement))) {
      const places = rows.filter((r) => r.parentElement === parent);
      const placed = (r: HTMLElement) => order.indexOf(r.dataset.candidateId ?? "");
      // Those not in the order first, as they were; then the order's.
      const next = [...places.filter((r) => placed(r) < 0), ...places.filter((r) => placed(r) >= 0).sort((a, b) => placed(a) - placed(b))];
      const marks = places.map((r) => { const mark = document.createComment(""); r.before(mark); return mark; });
      marks.forEach((mark, i) => { const row = next[i]; if (row) mark.replaceWith(row); else mark.remove(); });
    }
    rows.forEach((r) => {
      const at = order.indexOf(r.dataset.candidateId ?? "");
      const title = r.tagName === "TR" ? null : r.querySelector("b"); // a block with a list in it is a <div> (listLook.ts)
      const first = title?.firstChild;
      if (at >= 0 && first?.nodeType === Node.TEXT_NODE) first.textContent = first.textContent?.replace(/^\d+\./, `${String(at + 1)}.`) ?? "";
    });
  }
}

/** Whether the section has a row the writer added and wrote in (not a header row). */
function writtenRows(section: Element): boolean {
  return [...section.querySelectorAll("tr")].some((r) => [...r.children].some((c) => c.tagName === "TD") && r.textContent.trim() !== "");
}
