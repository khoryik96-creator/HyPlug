// The message's own undo (1.228.1): every change a step, typing a burst at a time.
import { renderHook } from "@testing-library/react";
import type { KeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";

import { useEditorHistory } from "./editorHistory";

const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({ key: k, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault: vi.fn(), ...more }) as unknown as KeyboardEvent;

function setup(html: string) {
  const box = document.createElement("div");
  box.innerHTML = html;
  const restored = vi.fn();
  const { result } = renderHook(() => useEditorHistory({ current: box }, restored));
  result.current.reset();
  return { box, history: result.current, restored };
}

describe("undo in the message", () => {
  it("keeps a change HyPlug makes as its own step, even when the browser's input event came on the way", () => {
    const { box, history } = setup("<p>Hi</p>");
    box.innerHTML = "<p>Hi Mei</p>";
    history.record(true); // typing
    history.hold(() => {
      box.innerHTML = "<p><b>Hi Mei</b></p>";
      history.record(true); // the input event fired by the browser's command
    });
    history.record(); // after it: its own step
    box.innerHTML = "<p><b>Hi Mei</b>, thanks</p>";
    history.record(true);
    history.onKeyDown(key("z"));
    expect(box.innerHTML).toBe("<p><b>Hi Mei</b></p>");
    history.onKeyDown(key("z"));
    expect(box.innerHTML, "then the bold").toBe("<p>Hi Mei</p>");
  });

  it("undoes a message replaced (a template) back to what was written", () => {
    const { box, history, restored } = setup("<p>My long email</p>");
    box.innerHTML = "<p>Dear [Client contact],</p>";
    history.replaced();
    history.onKeyDown(key("z"));
    expect(box.innerHTML).toBe("<p>My long email</p>");
    expect(restored).toHaveBeenCalled();
    history.onKeyDown(key("y"));
    expect(box.innerHTML).toBe("<p>Dear [Client contact],</p>");
  });
});
