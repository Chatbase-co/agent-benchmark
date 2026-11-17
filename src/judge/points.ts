import type { Level } from '../domain/sets.ts'

export type Evidence =
    | { kind: 'sentence'; text: string }
    | { kind: 'card'; text: string }
    | { kind: 'screenshot' }
    | { kind: 'none' }

export function expectedPoints(probabilities: readonly number[], levels: readonly Level[]): number {
    if (probabilities.length !== levels.length) throw new Error(`expected ${levels.length} probabilities, got ${probabilities.length}`)
    const total = probabilities.reduce((a, b) => a + b, 0)
    if (total <= 0) throw new Error('probabilities sum to zero')
    return probabilities.reduce((sum, p, i) => sum + (p / total) * (levels[i]?.points ?? 0), 0)
}

export function stepPoints(probabilities: readonly number[], levels: readonly Level[], evidence: Evidence) {
    const points = evidence.kind === 'none' ? 0 : expectedPoints(probabilities, levels)
    return { points, visual: evidence.kind === 'screenshot' }
}
