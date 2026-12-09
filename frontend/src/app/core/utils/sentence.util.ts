/**
 * Splits streamed text into sentences that are safe to speak now. The last, unfinished piece stays in `rest`
 * until more text arrives, so the avatar never speaks half a sentence. A "sentence" ends at . ! ? (or a line
 * break) followed by whitespace; decimals like 37.5 and abbreviations without a following space are not split.
 */
export function splitSentences(buffer: string): { ready: string[]; rest: string } {
  const ready: string[] = [];
  let start = 0;
  const end = /[.!?…。！？]+["')\]]*(?=\s)|\n+/g;
  let m: RegExpExecArray | null;
  while ((m = end.exec(buffer)) !== null) {
    const piece = buffer.slice(start, m.index + m[0].length);
    start = m.index + m[0].length;
    if (piece.trim()) ready.push(piece.trim());
  }
  // the whitespace after a finished sentence belongs to it, so the unfinished tail starts at its first word
  return { ready, rest: buffer.slice(start).replace(/^\s+/, '') };
}

/** What a voice should read: the model is asked for plain text, but strip list dashes and stray markdown anyway. */
export function speakable(text: string): string {
  return text
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
