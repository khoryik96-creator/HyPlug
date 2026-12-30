// Help on WhatsApp messages: beside a phone number, about a job without naming
// its client (1.306.0), and one's own templates.
import type { HelpTopic } from "./help";

export const WHATSAPP_TOPIC: HelpTopic = {
  id: "whatsapp",
  title: "WhatsApp",
  summary: "Message a candidate or contact on WhatsApp, from a template.",
  words: "whatsapp chat message text phone mobile wa me template private jd job description link expired reach out introduce",
  needs: ["emails:send"],
  links: [{ label: "WhatsApp templates", href: "#/whatsapp-templates" }],
  sections: [
    {
      heading: "Send a WhatsApp message",
      points: [
        "The green chat button beside a candidate's phone or a contact's mobile opens a message: blank or from a template, filled in with their name and the job. There the client is named only where your template has the field Client company or Client contact.",
        "To send the job description by WhatsApp, \"JD link\" puts in a link to it: your ad on the careers page, or a private link to the original JD (it may name the client). The private link opens for at least 90 days, and for 90 more each time it is opened; it ends sooner if you delete that JD or its job.",
        "\"Open in WhatsApp\" opens your own WhatsApp with the message typed in, and keeps it on their timeline as a WhatsApp note.",
        "HyPlug sends nothing itself, so no WhatsApp Business account is needed. Salary is never filled in.",
        "Settings › WhatsApp templates holds your own templates (three to start with). Only you see and use them; colleagues have theirs.",
      ],
    },
    {
      heading: "WhatsApp a candidate about a job",
      points: [
        "On a candidate's Jobs tab, each job's row has a green WhatsApp icon beside Email client. It types a first message about that role for you: who you are, the job's title and place, and whether it is hybrid, remote, permanent or contract.",
        "It never names the client. They are described as your job ad says under \"In the blind ad, the client is\", such as \"a leading Malaysian bank\"; without that they are left out. No address and no salary either.",
        "Your own templates work there too: where one asks for the client's name, it says those words, or \"our client\". JD link offers only a blind ad on your careers page.",
        "Read it before you press Open in WhatsApp: what you type yourself goes as you typed it.",
      ],
    },
    {
      heading: "Your own WhatsApp templates",
      needs: ["emails.templates:create"],
      points: ["Add, change and delete them in Settings › WhatsApp templates, or under Templates in the message window. Save as template there keeps what you wrote for any candidate or contact: this person's name and job become fields.",
        "The field \"Client, not named\" says what the job's ad says instead of the client's name, such as \"a leading Malaysian bank\", or \"our client\". A template you save from a message about a job has it in place of the name, so it never names the client, wherever you use it."],
    },
  ],
};
