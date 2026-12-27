/** › or, turned round, ‹. */
export const Chevron = ({ back = false }: { back?: boolean }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={back ? "M10 3 5 8l5 5" : "m6 3 5 5-5 5"} /></svg>
);
