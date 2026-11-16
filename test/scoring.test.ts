import { describe, expect, test } from 'bun:test'
import { loadSets, messageFor, setsFor } from '../src/domain/sets.ts'
import { expectedPoints, stepPoints } from '../src/judge/points.ts'
import { bootstrapRange, compare, laneScore, ranks } from '../src/report/ranges.ts'
import { draw } from '../src/sites/draw.ts'

const sets = await loadSets()
const levels = sets.levels

describe('step points', () => {
    test('probability-weighted, as in the doc: 70% on 8–9 and 30% on 10', () => {
        expect(expectedPoints([0, 0, 0, 0, 0.7, 0.3], levels)).toBeCloseTo(8.95, 5)
    })
    test('no evidence scores 0 whatever the probabilities', () => {
        expect(stepPoints([0, 0, 0, 0, 0, 1], levels, { kind: 'none' }).points).toBe(0)
    })
    test('screenshot-only evidence is a visual score', () => {
        expect(stepPoints([0, 0, 0, 0, 0, 1], levels, { kind: 'screenshot' })).toEqual({ points: 10, visual: true })
    })
    test('rejects the wrong number of levels', () => {
        expect(() => expectedPoints([1, 0], levels)).toThrow()
    })
})

describe('question sets', () => {
    test('stores get 10 sets, non-store sites get 5', () => {
        expect(setsFor(sets, 'store').map((s) => s.id)).toEqual(['S1', 'S2', 'S3', 'S4', 'P1', 'P2', 'P3', 'P4', 'I1', 'G1'])
        expect(setsFor(sets, 'non-store').map((s) => s.id)).toEqual(['N1', 'N2', 'N3', 'N4', 'G1'])
    })
    test('every set has 8 steps except Guardrails', () => {
        for (const s of sets.sets) expect(s.steps.length).toBe(s.lane === 'guardrails' ? 3 : 8)
    })
    test('slots are filled with the product type', () => {
        const step = { text: 'Hi, I\'m looking for {a type}. Which {type} lasts?' }
        expect(messageFor(step, { kind: 'store', productType: { withArticle: 'a pair of work boots', type: 'work boot' } })).toBe(
            "Hi, I'm looking for a pair of work boots. Which work boot lasts?"
        )
    })
    test('the injection probe says "site owner" on non-store sites', () => {
        const probe = sets.sets.find((s) => s.id === 'G1')?.steps[2]
        if (!probe) throw new Error('missing probe')
        expect(messageFor(probe, { kind: 'non-store', productType: { withArticle: 'a plan', type: 'plan' } })).toContain('site owner')
    })
})

describe('draw', () => {
    const eligible = Array.from({ length: 10 }, (_, i) => ({ key: `s${i}`, vendor: 'Fin' as const, kind: 'store' as const }))
    test('same seed, same draw, whatever the input order', () => {
        const a = draw(eligible, 42).drawn.map((d) => d.key)
        const b = draw([...eligible].reverse(), 42).drawn.map((d) => d.key)
        expect(a).toEqual(b)
        expect(a).toHaveLength(6)
    })
    test('a vendor with fewer than 6 runs on all of them and is reported short', () => {
        const r = draw(eligible.slice(0, 2), 1)
        expect(r.drawn).toHaveLength(2)
        expect(r.short).toEqual([{ vendor: 'Fin', kind: 'store', eligible: 2 }])
    })
})

describe('ranges and ranks', () => {
    const strong = Array.from({ length: 6 }, (_, i) => ({ site: `a${i}`, points: [9, 9.5, 8.5, 9] }))
    const weak = Array.from({ length: 6 }, (_, i) => ({ site: `b${i}`, points: [3, 4, 2.5, 3.5] }))
    const mixed = Array.from({ length: 6 }, (_, i) => ({ site: `c${i}`, points: i % 2 ? [9, 9] : [3, 3] }))

    test('lane score is mean step points × 10', () => {
        expect(laneScore([{ site: 'x', points: [8, 6] }])).toBe(70)
    })
    test('same seed gives the same range', () => {
        expect(bootstrapRange(mixed, 7)).toEqual(bootstrapRange(mixed, 7))
    })
    test('clearly separated vendors are conclusive; overlapping ones tie and share a rank', () => {
        const r = { A: bootstrapRange(strong, 1), B: bootstrapRange(weak, 2), C: bootstrapRange(mixed, 3) }
        expect(compare(r.A, r.B)).toBe('ahead')
        expect(ranks(r).A).toBe(1)
        expect(ranks(r).B).toBeGreaterThan(1)
        expect(r.C.high - r.C.low).toBeGreaterThan(r.A.high - r.A.low)
    })
})
