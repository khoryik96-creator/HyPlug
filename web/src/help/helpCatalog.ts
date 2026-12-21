// HyPlug's own copy of the Help for Bola and Owl (1.242.0): each topic's id,
// title and parts (heading, what they need, points), as the server reads them.
// The browser sends only which topics and parts match a how-to question; the
// server takes their words and what each needs from this copy, never from the
// request. `task gen` writes it (helpCatalog.test.ts), and that test fails
// when the committed copy differs from the topics here. Pure.
import type { Permission } from "../api/client";
import type { HelpTopic } from "./help";
import { HELP_TOPICS } from "./topics";

export interface CatalogPart { heading: string; needs?: Permission[]; points: string[] }
export interface CatalogTopic { id: string; title: string; needs?: Permission[]; parts: CatalogPart[] }

/** Where the server keeps it, from web/. */
export const CATALOG_FILE = "../backend/internal/modules/assistant/help_catalog.json";

/** The Help as the server reads it. */
export const helpCatalog = (topics: readonly HelpTopic[] = HELP_TOPICS): CatalogTopic[] =>
  topics.map((t) => ({
    id: t.id,
    title: t.title,
    ...(t.needs?.length ? { needs: [...t.needs] } : {}),
    parts: t.sections.map((s) => ({ heading: s.heading, ...(s.needs?.length ? { needs: [...s.needs] } : {}), points: [...s.points] })),
  }));

/** The committed file's text: one topic a line, so a change reads as one. */
export const catalogText = (catalog: CatalogTopic[] = helpCatalog()) =>
  `[\n${catalog.map((t) => JSON.stringify(t)).join(",\n")}\n]\n`;
