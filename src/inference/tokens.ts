/**
 * Token estimate for prompt budgeting.
 * LiteRT-LM's JS API only reports the token count of an existing conversation,
 * so arbitrary text is estimated from its length. CHARS_PER_TOKEN is calibrated
 * from the P1 spike (V6): 5.21 chars/token measured on English prose with
 * Gemma 4 E2B. IDs, numbers and CSV-like text tokenize denser, so 4 is used
 * (over-estimates tokens, which keeps prompts inside the context).
 */
export const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}
