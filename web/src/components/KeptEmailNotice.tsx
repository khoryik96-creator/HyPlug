/** Over an email closed before it was sent, kept on this computer (keepOnClose.ts) and back now. */
export function KeptEmailNotice({ onDiscard }: { onDiscard: () => void }) {
  return (
    <p className="full email-kept small" role="status">
      Your email from before, not sent yet.{" "}
      <button type="button" className="link" onClick={onDiscard}>Discard it</button>
    </p>
  );
}
