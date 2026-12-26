// Numbers an engine keeps all in one place of a Map. V8 places a key by the low bits of its hash, and the hash of a
// 32-bit integer has no secret in it (`ComputeUnseededHash`, after Thomas Wang): each step can be undone, so that
// whoever writes the numbers can start from the hashes. Each number is then compared with every one before it.

/** The integer whose hash is `hash`: the steps of V8 undone, the last one first. */
function hashedTo(hash: number): number {
  let value = hash ^ (hash >>> 16);
  // 2,057, 5 and 32,767, what V8 multiplies by, have an inverse modulo 2 ** 32, being odd.
  value = Math.imul(value, 0xc8de_0639);
  value ^= value >>> 4;
  value ^= value >>> 8;
  value ^= value >>> 16;
  value = Math.imul(value, 0xcccc_cccd);
  value ^= value >>> 12;
  value ^= value >>> 24;
  return Math.imul(value + 1, 0xbfff_7fff) | 0;
}

/** `count` distinct integers of 32 bits, up to 65,536, that share one place in a Map of as many places at the most. */
export function crowdedNumbers(count: number): number[] {
  return Array.from({ length: count }, (_, index) => hashedTo(index * 65_536));
}
