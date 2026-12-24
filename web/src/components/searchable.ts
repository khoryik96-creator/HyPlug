/** Words as a search compares them: small letters, and any dash or slash, with or without spaces around it, as one space ("FSI – Banking" is found by "fsi banking"). */
export const searchable = (s: string) => s.toLocaleLowerCase().replace(/[‐‑‒–—−]/g, "-").replace(/\s*[-/]\s*/g, " ").replace(/\s+/g, " ").trim();
