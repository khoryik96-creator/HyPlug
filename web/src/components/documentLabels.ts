// How a candidate's files are named on CV and files: what each is, and how far its reading got.
import type { Document } from "../api/client";

export const SOURCES = ["original", "jobstreet", "linkedin", "formatted", "other"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<Document["source"], string> = {
  original: "Their CV", jobstreet: "JobStreet", linkedin: "LinkedIn", formatted: "Formatted CV", other: "Other", reference: "Reference",
};
export const STATUS_NOTE: Partial<Record<Document["status"], string>> = {
  queued: "Reading the text…", needs_ocr: "Scanned: no text could be read", failed: "The text could not be read",
};

export const added = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
