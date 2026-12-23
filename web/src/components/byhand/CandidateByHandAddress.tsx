// The candidates page opened to add someone by hand, by its address:
// #/candidates?add=hand&linkedin=<their profile's link>, for a link from
// elsewhere (the LinkedIn companion's side panel). Only a linkedin.com/in link
// is taken: it is put in the form's box as text, never opened.
import { useState } from "react";

import { hashParam } from "../../hashQuery";
import { profilePage } from "../contactLinkedin";
import { CandidateByHandDialog } from "./CandidateByHand";

/** The page's address without the form, whatever else it says (whose candidates, a search) kept. */
function without(): string {
  const hash = window.location.hash;
  const at = hash.indexOf("?");
  if (at < 0) return hash || "#/candidates";
  const params = new URLSearchParams(hash.slice(at + 1));
  params.delete("add");
  params.delete("linkedin");
  const rest = params.toString().replace(/%2C/g, ",");
  return `${hash.slice(0, at)}${rest ? `?${rest}` : ""}`;
}

/** Each address is a page of its own (App), so another profile's opens afresh. */
export function CandidateByHandAddress() {
  const [open, setOpen] = useState(() => hashParam("add") === "hand");
  const [linkedin] = useState(() => profilePage(hashParam("linkedin")));
  if (!open) return null;
  return (
    <CandidateByHandDialog linkedin={linkedin}
      // Replaced, not added to: going back does not open the form again, and the same address opens it once more.
      onClose={() => { setOpen(false); window.location.replace(without()); }}
      onAdded={(candidate) => {
        setOpen(false);
        window.history.replaceState(window.history.state, "", without());
        window.location.hash = `#/candidates/${candidate.id}`;
      }} />
  );
}
