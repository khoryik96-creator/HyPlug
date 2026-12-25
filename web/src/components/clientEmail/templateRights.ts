import type { Schemas } from "../../api/client";

/** May the person change or delete this template: the company's with emails.templates:manage, their own with emails.templates:create (1.269.0). */
export function mayChangeTemplate(t: Schemas["EmailTemplate"] | undefined, can: { manage: boolean; create: boolean }): boolean {
  if (!t) return false;
  return t.shared ? can.manage : can.create;
}
