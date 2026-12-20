/**
 * File name of a pre-recorded model sentence: two 32-bit FNV-1a hashes of the text, as hex.
 * scripts/render_voices.py computes the same key in Python; keep the two in step.
 */
export function voiceKey(text: string): string {
  const bytes = new TextEncoder().encode(text.trim());
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (const b of bytes) {
      h ^= b;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return fnv(0x811c9dc5) + fnv(0x01000193);
}
