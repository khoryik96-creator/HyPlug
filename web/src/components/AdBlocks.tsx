import type { AdBlock } from "../careersAd";
import { Inline } from "./AdText";

/** What stands in one section of an ad: its paragraphs and its points. Plain text only, never HTML. */
export function AdBlocks({ blocks, list }: {
  blocks: AdBlock[];
  /** The class of its lists of points. */
  list?: string;
}) {
  return blocks.map((b, i) => b.kind === "bullets" ? (
    <ul key={i} className={list}>{b.items.map((item, j) => <li key={j}><Inline text={item} /></li>)}</ul>
  ) : (
    <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Inline text={l} /></span>)}</p>
  ));
}
