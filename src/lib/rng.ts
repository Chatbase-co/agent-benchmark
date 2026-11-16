// A small seeded random number generator, so a recorded seed reproduces
// the same store draw and the same score ranges.

/** mulberry32: fast, 32-bit state, good enough for sampling. */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** Fisher–Yates shuffle into a new array. */
export function shuffled<T>(items: readonly T[], random: () => number): T[] {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[out[i], out[j]] = [out[j] as T, out[i] as T]
    }
    return out
}

/** A seed from a string, e.g. a run id, for sub-streams that must not share state. */
export function seedFrom(text: string): number {
    let h = 2166136261
    for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
    return h >>> 0
}
