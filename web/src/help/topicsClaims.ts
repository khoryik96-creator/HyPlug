// The help topic on expense claims (one of the tool topics, topicsTools.ts).
import type { HelpTopic } from "./help";

export const CLAIMS_TOPIC: HelpTopic = {
  id: "claims",
  title: "Expense claims",
  summary: "Claim expenses from receipt photos, and approve your team's claims.",
  words: "claim claims expense expenses receipt receipts grab mileage parking reimbursement approve",
  needs: ["claims:create", "claims:approve"],
  links: [{ label: "Claims", href: "#/claims" }],
  sections: [
    {
      heading: "Claims",
      points: [
        "More › Claims: drop receipt photos or PDFs; each becomes a draft claim with the date, total and merchant read from it.",
        "Check the suggested values (striped until you change them), add the purpose and claim type, then submit.",
        "Approvers approve or reject with a reason, and mark approved claims paid.",
      ],
    },
    {
      heading: "Where receipts are kept",
      needs: ["claims.storage:manage"],
      points: ["Settings › Claims storage files every submitted receipt in your Google Drive, OneDrive or Dropbox."],
    },
  ],
};
