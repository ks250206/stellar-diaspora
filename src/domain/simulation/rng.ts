import type { RngState } from "../types.ts";

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

function splitMix32(seed: number): { value: number; nextSeed: number } {
  const nextSeed = (seed + 0x9e3779b9) >>> 0;
  let z = nextSeed;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return { value: (z ^ (z >>> 16)) >>> 0, nextSeed };
}

/**
 * Initialize a non-zero xoshiro128** state deterministically from a 32-bit seed.
 */
export function seedRng(seed: number): RngState {
  let s = seed >>> 0;
  const a = splitMix32(s);
  s = a.nextSeed;
  const b = splitMix32(s);
  s = b.nextSeed;
  const c = splitMix32(s);
  s = c.nextSeed;
  const d = splitMix32(s);
  const state: RngState = [a.value, b.value, c.value, d.value];
  return state[0] === 0 && state[1] === 0 && state[2] === 0 && state[3] === 0
    ? [1, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35]
    : state;
}

/**
 * Standard 32-bit xoshiro128** step (Blackman & Vigna).
 */
export function nextUint32(state: RngState): { readonly value: number; readonly next: RngState } {
  let [s0, s1, s2, s3] = state;
  const value = Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
  const t = (s1 << 9) >>> 0;

  s2 = (s2 ^ s0) >>> 0;
  s3 = (s3 ^ s1) >>> 0;
  s1 = (s1 ^ s2) >>> 0;
  s0 = (s0 ^ s3) >>> 0;

  s2 = (s2 ^ t) >>> 0;
  s3 = rotl(s3, 11);

  return { value, next: [s0, s1, s2, s3] };
}

export function nextFloat(state: RngState): { readonly value: number; readonly next: RngState } {
  const { value, next } = nextUint32(state);
  return { value: value / 4294967296, next };
}

export function rngEquals(a: RngState, b: RngState): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}
