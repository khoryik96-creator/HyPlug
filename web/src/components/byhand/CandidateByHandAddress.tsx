// The candidates page opened to add someone by hand, by its address:
// #/candidates?add=hand&linkedin=<their profile's link>, for a link from
// elsewhere (the LinkedIn companion's side panel). Only a linkedin.com/in link
// is taken: it is put in the form's box as text, never opened.
import { useEffect, useState } from "react";

import { hashParam } from "../../hashQuery";
import { profilePage } from "../contactLinkedin";
import { CandidateByHandDialog } from "./CandidateByHand";

const asked = () => (hashParam("add") === "hand" ? { linkedin: profilePage(hashParam("linkedin")) } : null);

/** The address without it, so closing the form and reloading (or going back) does not open it again. */
function clearAddress() {
  try {
    const hash = window.location.hash;
    const at = hash.indexOf("?");
    if (at < 0) return;
    const params = new URLSearchParams(hash.slice(at + 1));
    params.delete("add");
    params.delete("linkedin");
    const rest = params.toString().replace(/%2C/g, ",");
    window.history.replaceState(window.history.state, "", `${hash.slice(0, at)}${rest ? `?${rest}` : ""}`);
  } catch { /* the address stays as it was */ }
}

export function CandidateByHandAddress() {
  const [open, setOpen] = useState(asked);
  // The address given again while the page is open (another profile from the side panel).
  useEffect(() => {
    const given = () => { const next = asked(); if (next) setOpen(next); };
    window.addEventListener("hashchange", given);
    return () => { window.removeEventListener("hashchange", given); };
  }, []);
  if (!open) return null;
  return (
    <CandidateByHandDialog key={open.linkedin} linkedin={open.linkedin} onClose={() => { clearAddress(); setOpen(null); }}
      onAdded={(candidate) => { setOpen(null); window.location.hash = `#/candidates/${candidate.id}`; }} />
  );
}
