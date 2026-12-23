import { useEffect, useRef } from "react";

/**
 * Keeps the end of one of Bola's messages in view as it grows (a client's
 * benefits: the card as its companies are found, then what was read), so its
 * button is never left below the chat's edge. One who has scrolled up to
 * read something else is left there.
 */
export function useKeptInView(keep: boolean) {
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = message.current, chat = el?.closest(".bola-chat-body");
    if (!keep || !el || !chat || typeof ResizeObserver === "undefined") return; // no ResizeObserver in jsdom
    let height = el.offsetHeight;
    const seen = new ResizeObserver(() => {
      const grown = el.offsetHeight - height;
      height = el.offsetHeight;
      if (grown > 0 && chat.scrollHeight - chat.scrollTop - chat.clientHeight <= grown + 20) chat.scrollTop = chat.scrollHeight;
    });
    seen.observe(el);
    return () => { seen.disconnect(); };
  }, [keep]);
  return message;
}
