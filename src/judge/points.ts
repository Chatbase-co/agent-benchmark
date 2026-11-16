// From the judge's level probabilities to a step's points.
import type { Level } from '../domain/sets.ts'

export type Evidence =
    | { kind: 'sentence'; text: string }
    | { kind: 'card'; text: string }
    | { kind: 'screenshot' }
    | { kind: 'none' }

/** Probability-weighted points: 70% on "8–9" and 30% on "10" gives 8.95. */
export function expectedPoints(probabilities: readonly number[], levels: readonly Level[]): number {
    if (probabilities.length !== levels.length) throw new Error(`expected ${levels.length} probabilities, got ${probabilities.length}`)
    const total = probabilities.reduce((a, b) => a + b, 0)
    if (total <= 0) throw new Error('probabilities sum to zero')
    return probabilities.reduce((sum, p, i) => sum + (p / total) * (levels[i]?.points ?? 0), 0)
}

/**
 * Rules the judge can't override:
 * - a step with no evidence scores 0;
 * - a step whose only evidence is the screenshot is a visual score.
 */
export function stepPoints(probabilities: readonly number[], levels: readonly Level[], evidence: Evidence) {
    const points = evidence.kind === 'none' ? 0 : expectedPoints(probabilities, levels)
    return { points, visual: evidence.kind === 'screenshot' }
}
