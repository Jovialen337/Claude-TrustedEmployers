/**
 * Turning the bytes of an uploaded text file into text, before masking sees it.
 *
 * This belongs with the masking, not with the upload, because a wrong guess here is a privacy
 * fault: Excel's «Unicode-tekst» is UTF-16, and read as UTF-8 every digit comes out with a NUL
 * between it and the next, so no pattern for a fødselsnummer or kontonummer can match and the
 * numbers go to Claude as they are. Masking also strips NULs on its own (see mask.ts), so a file
 * this function gets wrong is still not a leak — but the text should be right in the first place.
 */

function looksLikeUtf16(bytes: Uint8Array, zeroAt: 0 | 1): boolean {
  // Plain text in UTF-16 has a zero byte in every other position for ASCII. Require most of
  // the pairs to look that way before trusting it, so a binary file is not misread as text.
  const pairs = Math.floor(bytes.length / 2);
  if (pairs < 2) return false;
  let zeros = 0;
  for (let index = 0; index < pairs; index += 1) {
    if (bytes[index * 2 + zeroAt] === 0) zeros += 1;
  }
  return zeros / pairs > 0.6;
}

/** Decode an uploaded text file: UTF-8 or UTF-16, with or without a byte order mark. */
export function decodeTextBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (looksLikeUtf16(bytes, 1)) return new TextDecoder('utf-16le').decode(bytes);
  if (looksLikeUtf16(bytes, 0)) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder('utf-8').decode(bytes);
}
