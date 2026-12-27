import type { ReactNode } from "react";

import type { Mark } from "./benefitsFill";

/** A field Bola filled in (1.249.0): marked, with what it said before (old → new). */
export function BolaMarked({ mark, label, children }: { mark: Mark | undefined; label: string; children: ReactNode }) {
  if (!mark) return <>{children}</>;
  return (
    <span className="bola-filled" data-testid={`bola-filled ${label}`}>
      {children}
      <small className="bola-was"><span className="bola-tag">Bola</span>{mark.added ? " Added under what was there" : mark.was === null ? " New" : <> Was: <s>{mark.was}</s></>}</small>
    </span>
  );
}
