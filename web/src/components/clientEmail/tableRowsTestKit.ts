// What the tests of a table's rows in the message share: the candidates
// table as the client email puts it in, and the caret put in it.
import { fireEvent } from "@testing-library/react";

import { DETAILS, type Person, tableHtml } from "./shortlistHtml";

const details = DETAILS.filter((d) => ["noticePeriod", "remark"].includes(d.id));
export const people: Person[] = [
  { id: "cand_01hz0000000000000000000001", name: "Dana Lim", values: { "[Notice period]": "1 month" } },
  { id: "cand_01hz0000000000000000000002", name: "Arif Rahman", values: {} },
];
// The candidates table as the client email puts it in, a column resized (1.141.0).
export const TABLE = `<p>Hi Mei,</p><div data-candidate-summary="true">${tableHtml(people, details)}</div>`
  .replace('<td style="border:1px solid #c8c8d0;padding:6px 8px;text-align:left;vertical-align:top">Dana Lim</td>',
    '<td style="border:1px solid #c8c8d0;padding:6px 8px;text-align:left;vertical-align:top;width:150px" width="150">Dana Lim</td>');

/** The caret put in the text, as a click leaves it. */
export function caretIn(box: HTMLElement, text: string, offset = 0) {
  const node = [...box.querySelectorAll("*")].flatMap((n) => [...n.childNodes]).find((n) => n.nodeType === Node.TEXT_NODE && n.textContent === text);
  if (!node) throw new Error(`no "${text}" in the message`);
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  fireEvent.mouseUp(box);
}
export const caretCell = () => {
  const node = window.getSelection()?.getRangeAt(0).startContainer;
  return (node instanceof Element ? node : node?.parentElement)?.closest("td, th");
};
export const rowTexts = (box: HTMLElement) => [...box.querySelectorAll("tbody tr")].map((r) => r.querySelector("td")?.textContent);
