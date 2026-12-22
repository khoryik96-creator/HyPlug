import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { frameDocument, messageHeight, OutlookMessageFrame } from "./OutlookMessageFrame";

afterEach(cleanup);

/** The frame's page as a browser reads it, and the styles HyPlug gives every message. */
function page(html: string, showPictures = true) {
  const doc = new DOMParser().parseFromString(frameDocument(html, showPictures), "text/html");
  return { doc, own: doc.head.querySelector("style")?.textContent ?? "" };
}

describe("a message's frame looks as Outlook does", () => {
  it("keeps the message's style block and its body tag's class, style and reading direction", () => {
    const { doc } = page(`<style>.shell { background-color: #eef2f7 }</style><body class="shell" style="background: #fffbe6" dir="rtl"><p class="MsoNormal">Hi Dana</p>`);
    expect(doc.body.className).toBe("shell");
    expect(doc.body.dir).toBe("rtl");
    expect(doc.body.getAttribute("style")).toMatch(/^background: #fffbe6;/);
    expect(doc.body.querySelector("style")?.textContent).toContain(".shell");
    expect(doc.querySelectorAll("body")).toHaveLength(1);
    expect(doc.body.querySelector("p.MsoNormal")?.textContent).toBe("Hi Dana");
  });

  it("writes what a message leaves unsaid in Outlook's font, on one line's height, with emoji in colour", () => {
    const { own } = page("<p>Hi</p>");
    expect(own).toMatch(/font: 11pt\/normal Aptos, Calibri/);
    for (const emoji of ["Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"]) expect(own).toContain(`"${emoji}"`);
  });

  it("never breaks a word to squeeze a table, and lets a wide one scroll sideways", () => {
    const { doc, own } = page("<table><tr><td>Administration</td></tr></table><p>Hi</p>");
    expect(own).toContain("overflow-wrap: break-word");
    expect(own).not.toContain("anywhere");
    expect(own).toMatch(/html \{[^}]*overflow-x: auto/);
    // Only on a phone is a table kept to the pane (as far as its words allow).
    expect(own.replace(/@media \(max-width: 480px\) \{.*\}/, "")).not.toMatch(/table\s*\{/);
    expect(doc.querySelector("td")?.innerHTML).toBe("Administration");
  });

  it("still breaks a long link inside a table's cell, its text unchanged", () => {
    const link = `https://northwind.example/roles?reader=${"0123456789abcdef".repeat(4)}`;
    const { doc } = page(`<table><tr><td>Or open <a href="${link}">${link}</a> today, Mei Tan</td></tr></table><p>${link}</p>`);
    const broken = doc.querySelectorAll<HTMLElement>("td span");
    expect(broken).toHaveLength(1);
    expect(broken[0]?.textContent).toBe(link);
    expect(broken[0]?.getAttribute("style")).toBe("overflow-wrap:anywhere");
    expect(doc.querySelector("td")?.textContent).toBe(`Or open ${link} today, Mei Tan`);
    expect(doc.querySelector("p span")).toBeNull(); // outside a table it wraps by itself
  });

  it("leaves a long run of Chinese as it is: it wraps at any letter already", () => {
    const { doc } = page(`<table><tr><td>${"面试".repeat(40)}</td></tr></table>`);
    expect(doc.querySelector("td span")).toBeNull();
  });

  it("does not take the message's words for tags", () => {
    const { doc } = page(`<table><tr><td>&lt;img src=x onerror=${"a".repeat(50)}&gt;</td></tr></table>`);
    expect(doc.querySelector("img")).toBeNull();
    expect(doc.querySelector("td")?.textContent).toContain("<img src=x onerror=");
  });

  it("measures by the message, not by a height the message takes from the frame", () => {
    const { doc } = page(`<style>html, body { height: 100% !important }</style><body style="height: 100%; display: flex"><p>Hi</p>`);
    for (const el of [doc.documentElement, doc.body]) {
      expect(el.style.getPropertyValue("height")).toBe("auto");
      expect(el.style.getPropertyPriority("height")).toBe("important");
      expect(el.style.getPropertyValue("display")).toBe("block");
    }
  });

  it("never lets the message's page cut off what is wider than the pane", () => {
    const { doc } = page(`<style>html, body { overflow: hidden !important }</style><body style="overflow: hidden"><p>Hi</p>`);
    expect(doc.body.style.getPropertyValue("overflow")).toBe("visible");
    expect(doc.documentElement.style.getPropertyValue("overflow")).toBe("auto");
    for (const el of [doc.documentElement, doc.body]) expect(el.style.getPropertyPriority("overflow")).toBe("important");
  });

  it("leaves room at the side for a Word table set to the left of the text, so its line shows", () => {
    expect(page(`<table style="margin-left:-5.4pt"><tr><td>Time</td></tr></table>`).own).toMatch(/body \{[^}]*padding: 2px 8px/); // 5.4pt is 7.2px
  });

  it("shows a picture given only its height that high, never as large as its file, nor squeezed", () => {
    const src = `src="data:image/png;base64,AAAA"`;
    const { doc, own } = page(`<img ${src} height="24"><img ${src} height="30" width="auto"><img ${src} style="height: 30px"><img ${src} width="100%" height="8"><img ${src} width="600">`);
    expect(own).not.toMatch(/img \{[^}]*height/); // it would outweigh the attribute
    const [icon, auto, styled, divider, wide] = [...doc.querySelectorAll("img")].map((img) => img.getAttribute("style"));
    for (const kept of [icon, auto]) expect(kept).toBe("object-fit:contain;object-position:left");
    expect(styled).toBe("height: 30px;object-fit:contain;object-position:left");
    expect([divider, wide]).toEqual([null, null]); // stretched across, as written; its own shape
  });

  it("keeps the shape of a picture as wide as the pane, by the size its tag gives", () => {
    const { doc } = page(`<img src="data:image/png;base64,AAAA" width="600px" height="200" style="width: 100%; max-width: 600px"><img src="data:image/png;base64,AAAA" width="600" height="200" style="width: 100%; height: auto">`);
    const [bare, own] = doc.querySelectorAll("img");
    expect(bare?.getAttribute("style")).toContain("height:auto;aspect-ratio:600/200");
    expect(own?.getAttribute("style")).toBe("width: 100%; height: auto");
  });

  it("keeps a picture's shape when the pane is narrower than it", () => {
    const { doc } = page(`<img src="data:image/png;base64,AAAA" width="600" height="200"><img src="data:image/png;base64,AAAA" style="width: 1.5in; height: 0.5in"><img src="data:image/png;base64,AAAA" width="80">`);
    const [sized, styled, wide] = doc.querySelectorAll("img");
    expect(sized?.getAttribute("style")).toContain("aspect-ratio:600/200");
    expect(styled?.getAttribute("style")).toContain("aspect-ratio:144/48");
    expect(wide?.getAttribute("style")).toBeNull();
  });
});

describe("the frame's height", () => {
  const sized = (over: { clientHeight: number; pageClient: number; pageHeight: number; body: number }) => ({
    clientHeight: over.clientHeight,
    contentDocument: {
      documentElement: { clientHeight: over.pageClient, getBoundingClientRect: () => ({ height: over.pageHeight }) },
      body: { offsetTop: 0, scrollHeight: over.body },
    },
  }) as unknown as HTMLIFrameElement;

  it("is the whole message's, and its sideways scrollbar's when a table is wider than the pane", () => {
    expect(messageHeight(sized({ clientHeight: 160, pageClient: 160, pageHeight: 400.4, body: 390 }))).toBe(409);
    expect(messageHeight(sized({ clientHeight: 160, pageClient: 145, pageHeight: 400, body: 400 }))).toBe(423);
  });

  it("is never less than a line or two", () => {
    expect(messageHeight(sized({ clientHeight: 0, pageClient: 0, pageHeight: 0, body: 0 }))).toBe(60);
    expect(messageHeight({ contentDocument: null } as unknown as HTMLIFrameElement)).toBe(60);
  });
});

it("still runs nothing, and holds back a Junk message's pictures from the web", () => {
  render(<OutlookMessageFrame html={`<body class="x"><img data-hp-src="https://a.test/x.png">`} blockedImages={1} title="Message: Hi" holdPictures />);
  const frame = screen.getByTitle<HTMLIFrameElement>("Message: Hi");
  expect(frame.getAttribute("sandbox")).toBe("allow-same-origin allow-popups allow-popups-to-escape-sandbox");
  expect(frame.getAttribute("srcdoc")).not.toMatch(/ src=/);
  expect(screen.getByRole("button", { name: "Show pictures" })).toBeTruthy();
});
