// "Dance", said to Bola (1.268.0): read here, without the AI. Only when the
// whole message asks for it: "find a dance teacher" or a company called
// Party Sdn Bhd is a search, as ever.

/** What may stand before it: a greeting, "can you", "let's". */
const BEFORE = "(?:hey|hi|hello|yo|ok|okay|oi|now|please|pls|bola|come on|can|could|will|would|do|are|you|u|we|know how to|let us|let's|lets|i want to see|i want|want|to see|see|show me|show us|give me|give us|it's|its|time to|time for|become|be|turn|change|transform|go|into|to|make|jom|boleh|cuba|tolong|awak|a|an|the|your|some|little|happy|silly|cool|fun|disco)";
const DANCE = "(?:dance|dances|dancing|dance moves?|disco|disco ball|disco time|mirror ball|party time|boogie|trick|tricks|menari|joget|berjoget|tarian)";
/** And after it. */
const AFTER = "(?:please|pls|bola|now|again|one more time|once more|a bit|a little|a trick|lah|la|for me|for us|for the team|for everyone|with me|with us|time|party|floor|moves?|thanks?|thank you|haha+|ya|yeah|then|too)";
const ASK = new RegExp(`^(?:${BEFORE} )*${DANCE}(?: ${AFTER})*$`);

/** Whether the words ask Bola to dance, and nothing else. */
export function asksDance(text: string): boolean {
  const said = text.toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();
  return said.length <= 80 && ASK.test(said);
}
