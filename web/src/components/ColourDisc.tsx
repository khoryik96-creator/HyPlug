// A contact's or a company's initials in a disc of its colour (the owner's ask,
// 24 Dec 2026), as a candidate's are in their status's: a contact's by their
// role (HR, Hiring manager...), a company's by its category (Signed client,
// Prospective client...). The colours are those of the role's and category's
// chips (Settings), so a list reads at a glance.
import { initials } from "./candidateColumns";
import { tint } from "./companyCategory";

// Words a company's legal name ends in: not what it is called ("Microlink Solutions Berhad" is MS).
const LEGAL = /^(?:sdn|bhd|berhad|ltd|limited|inc|plc|pte|llc|corp|corporation|co|gmbh|pvt|private|holdings?)\.?$/i;

/** A company's initials: its first two words' first letters, its legal ending left out ("Soft Space" SS, "Binance" B). */
export function companyInitials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s&]/gu, " ").split(/\s+/).filter((w) => w && w !== "&" && !LEGAL.test(w));
  return words.slice(0, 2).map((w) => w.charAt(0)).join("").toUpperCase() || "?";
}

/** The disc: a pale fill of the colour, the colour as a ring, dark letters; says what it stands for. */
export function ColourDisc({ letters, color, said }: { letters: string; color: string; /** e.g. "Role: HR" */ said: string }) {
  return (
    <span className="wa-disc" role="img" aria-label={said} title={said}
      style={{ background: tint(color, 0.78), color: "#1F2937", boxShadow: `0 0 0 2px #fff, 0 0 0 4px ${color}` }}>
      {letters}
    </span>
  );
}

export { initials };
