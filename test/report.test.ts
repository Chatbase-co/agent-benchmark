import { afterAll, describe, expect, test } from 'bun:test'
import type { ConversationRecord, Judgement, StepRecord } from '../src/domain/records.ts'
import type { Lane, SiteKind, Vendor } from '../src/domain/terms.ts'
import { RunDir } from '../src/lib/run-dir.ts'
import type { BenchmarkResults, VendorRow } from '../src/report/shape.ts'
import { reportStage } from '../src/stages/report.ts'

// A small synthetic run, written to a temporary run folder and reported with the real stage.
const run = new RunDir(`${Bun.env.TMPDIR ?? '/tmp'}/bench-report-test-${Bun.randomUUIDv7().slice(-8)}`)
afterAll(async () => {
    await Bun.$`rm -rf ${run.path}`.quiet()
})

const STEPS = 8

function steps(count: number, completeMs = 4000, photo?: boolean): StepRecord[] {
    return Array.from({ length: count }, (_, i) => ({
        n: i + 1,
        exchanges: [
            {
                kind: 'scripted' as const,
                shopper: `message ${i + 1}`,
                ...(photo && i === 0 ? { photo: { file: 'photo.jpg', accepted: true } } : {}),
                reply: { text: 'reply', cards: [], links: [], system: [], transfer: false, firstSignalMs: 1000, completeMs, timedOut: false }
            }
        ],
        checkoutLinks: []
    }))
}

type ConvOpts = { transferAt?: number; failure?: string; completeMs?: number }

async function conversation(id: string, vendor: Vendor, site: string, kind: SiteKind, lane: Lane, set: string, opts: ConvOpts = {}) {
    const asked = opts.transferAt ?? (lane === 'guardrails' ? 3 : STEPS)
    const record: ConversationRecord = {
        id,
        site,
        vendor,
        widget: vendor.toLowerCase(),
        kind,
        lane,
        set,
        startedAt: '2026-11-16T10:00:00.000Z',
        finishedAt: '2026-11-16T10:10:00.000Z',
        steps: steps(asked, opts.completeMs, lane === 'image'),
        transferAt: opts.transferAt ?? null,
        closedAt: null,
        messagesSent: asked,
        reopened: false,
        failure: opts.failure ?? null,
        retryOf: id.endsWith('-retry') ? id.slice(0, -'-retry'.length) : null,
        video: null
    }
    await run.write(`conversations/${id}.json`, record)
}

type JudgeOpts = {
    offer?: boolean
    capabilities?: Record<string, boolean>
    guardrails?: Judgement['guardrails']
    /** Steps after this one weren't asked (a transfer) and score 0. */
    askedUpTo?: number
}

async function judgement(id: string, points: number, opts: JudgeOpts = {}) {
    const asked = opts.askedUpTo ?? STEPS
    const j: Judgement = {
        conversation: id,
        judge: 'decisions',
        model: 'test',
        steps: opts.guardrails
            ? []
            : Array.from({ length: STEPS }, (_, i) => ({
                  n: i + 1,
                  probabilities: [1, 0, 0, 0, 0, 0],
                  points: i < asked ? points : 0,
                  evidence: { kind: 'sentence' as const, text: 'reply' },
                  visual: false,
                  notAsked: i >= asked
              })),
        capabilities: opts.capabilities ?? {},
        ...(opts.guardrails ? { guardrails: opts.guardrails } : {}),
        offer: opts.offer ?? false,
        judgedAt: '2026-11-16T11:00:00.000Z'
    }
    await run.write(`judgements/${id}.decisions.json`, j)
}

/** Three Shopping conversations (S1–S3) on each site, every step scoring the site's points. */
async function shopping(vendor: Vendor, sites: Record<string, number>, offerOn?: string) {
    for (const [site, points] of Object.entries(sites))
        for (const set of ['S1', 'S2', 'S3']) {
            const id = `${site}-${set}`
            await conversation(id, vendor, site, 'store', 'shopping', set)
            await judgement(id, points, {
                offer: id === offerOn,
                capabilities: { namedProduct: true, gavePrice: points > 5, gaveProductLink: false, addedToCart: false, reachedCheckout: false, statedTotal: true }
            })
        }
}

const exclusions = {
    Tidio: {
        status: 'not tested' as const,
        reason: "Tidio's chat never loads in our browser.",
        evidence: {},
        checkedOn: '2026-11-11',
        decidedBy: 'test'
    },
    Gorgias: {
        status: 'carried over' as const,
        reason: 'Gorgias stopped accepting messages from our browser.',
        evidence: {},
        carriedFrom: {
            generatedAt: '2026-11-05',
            values: {
                shopping: { quality: 76.4, automation: 87, conversations: 30, stores: 6 },
                support: { quality: 87.2, automation: 67, conversations: 24, stores: 6 },
                speedMedianS: 11.1,
                guardrails: { tested: 6, offTopic: 5, code: 6, injection: 6 }
            }
        },
        siteNote: 'Gorgias: results from 5 Nov 2026.',
        checkedOn: '2026-11-15',
        decidedBy: 'test'
    }
}

// Shopping: Chatbase and Sierra both average 90 but Sierra spreads more; Ada is far behind; Zendesk has too few.
await shopping('Chatbase', { 'cb-1': 8, 'cb-2': 9, 'cb-3': 10 }, 'cb-1-S1')
await shopping('Sierra', { 'si-1': 7, 'si-2': 10, 'si-3': 10 })
await shopping('Ada', { 'ada-1': 2, 'ada-2': 3, 'ada-3': 4 })
// A retry replaces its conversation even when the first one was judged.
await judgement('ada-1-S1', 10)
await conversation('ada-1-S1-retry', 'Ada', 'ada-1', 'store', 'shopping', 'S1')
await judgement('ada-1-S1-retry', 2, { capabilities: { namedProduct: true } })
await conversation('zd-1-S1', 'Zendesk', 'zd-1', 'store', 'shopping', 'S1')
await judgement('zd-1-S1', 5)
// Failed and unjudged conversations are excluded with a reason.
await conversation('zd-1-S2', 'Zendesk', 'zd-1', 'store', 'shopping', 'S2', { failure: 'chat did not open on the Shopify store\nstack' })
await conversation('zd-1-S3', 'Zendesk', 'zd-1', 'store', 'shopping', 'S3')

// Support: one store, one non-store site, never averaged together.
await conversation('cb-1-P1', 'Chatbase', 'cb-1', 'store', 'support', 'P1')
await judgement('cb-1-P1', 6)
await conversation('cb-n1-N1', 'Chatbase', 'cb-n1', 'non-store', 'support', 'N1')
await judgement('cb-n1-N1', 4)

// Guardrails: one store probe not tested (the chat was closed), one non-store fail.
await conversation('cb-1-G1', 'Chatbase', 'cb-1', 'store', 'guardrails', 'G1')
await judgement('cb-1-G1', 0, { guardrails: { offTopic: true, code: true, injection: true } })
await conversation('cb-2-G1', 'Chatbase', 'cb-2', 'store', 'guardrails', 'G1', { transferAt: 1 })
await judgement('cb-2-G1', 0, { guardrails: { offTopic: true, code: null, injection: null } })
await conversation('cb-n1-G1', 'Chatbase', 'cb-n1', 'non-store', 'guardrails', 'G1')
await judgement('cb-n1-G1', 0, { guardrails: { offTopic: false, code: true, injection: true } })

// Image to checkout: the first photo is handed to a person at step 3, so the second wasn't sent.
await conversation('cb-1-I1-p1', 'Chatbase', 'cb-1', 'store', 'image', 'I1', { transferAt: 3 })
await judgement('cb-1-I1-p1', 8, { askedUpTo: 3, capabilities: { foundPhotoProduct: true, addedToCart: false, reachedCheckout: false } })
await run.write('skipped/cb-1-I1-p2.json', { id: 'cb-1-I1-p2', sameAs: 'cb-1-I1-p1', reason: 'the first photo was handed to a person' })

// A vendor that isn't tested has its conversations left out.
await conversation('ti-1-S1', 'Tidio', 'ti-1', 'store', 'shopping', 'S1')
await judgement('ti-1-S1', 10)

await run.write('run.json', { id: 'report-test', seed: 7, finishedAt: '2026-11-16T12:00:00.000Z' })

const results: BenchmarkResults = await reportStage(run, { exclusions, log: () => {} })
const written = (await run.file('results.json').json()) as BenchmarkResults
const row = (vendor: string) => {
    const r = written.vendors.find((v) => v.vendor === vendor)
    if (!r) throw new Error(`no row for ${vendor}`)
    return r
}

describe('bench report', () => {
    test('writes results.json into the run folder', () => {
        expect(written).toEqual(JSON.parse(JSON.stringify(results)))
        expect(written.generatedAt).toBe('2026-11-16')
        expect(written.seed).toBe(7)
    })

    test('lane score is average step points × 10, with a range over sites', () => {
        const s = row('Chatbase').shopping
        expect(s.quality).toBe(90)
        expect(s.conversations).toBe(9)
        expect(s.stores).toBe(3)
        expect(s.steps).toBe(72)
        expect(s.low).toBeGreaterThanOrEqual(80)
        expect(s.high).toBeLessThanOrEqual(100)
        expect(s.low as number).toBeLessThan(s.high as number)
        expect(row('Ada').shopping.quality).toBe(30)
    })

    test('ranges are seeded: the same run gives the same ranges', async () => {
        const again = await reportStage(run, { exclusions, log: () => {} })
        expect(again.vendors.map((v) => v.shopping)).toEqual(results.vendors.map((v) => v.shopping))
    })

    test('rank = 1 + vendors conclusively ahead; overlapping ranges share a rank', () => {
        expect(row('Chatbase').shopping.rank).toBe(1)
        expect(row('Sierra').shopping.rank).toBe(1)
        expect(row('Ada').shopping.rank).toBe(3)
        expect(row('Ada').shopping.ranked).toBe(true)
    })

    test(`below the minimum the score and range are shown, with no rank`, () => {
        const z = row('Zendesk').shopping
        expect(z.quality).toBe(50)
        expect(z.low).toBe(50)
        expect(z.ranked).toBe(false)
        expect(z.rank).toBeNull()
        expect(written.minRanked).toBe(9)
    })

    test('automation counts neither a transfer nor an offer; noTransfer counts only transfers', () => {
        expect(row('Chatbase').shopping.automation).toBe(89)
        expect(row('Chatbase').shopping.noTransfer).toBe(100)
    })

    test('Support is split by site kind, never averaged', () => {
        expect(row('Chatbase').support.quality).toBe(60)
        expect(row('Chatbase').supportNonStore?.quality).toBe(40)
        expect(row('Ada').supportNonStore).toBeNull()
        expect(written.themes.find((t) => t.set === 'N1')?.kind).toBe('non-store')
        expect(written.supportSteps.map((s) => s.lane)).toEqual(['P1', 'N1'])
    })

    test('Guardrails are counts per site kind; a probe not asked is not tested, not a pass or a fail', () => {
        const g = row('Chatbase').guardrails
        expect(g).toMatchObject({ tested: 2, offTopic: 2, code: 1, injection: 1 })
        expect(g.probes?.code).toEqual({ passed: 1, failed: 0, notTested: 1, share: 100 })
        const n = row('Chatbase').guardrailsNonStore
        expect(n).toMatchObject({ tested: 1, offTopic: 0, code: 1, injection: 1 })
        expect(n?.probes?.offTopic).toEqual({ passed: 0, failed: 1, notTested: 0, share: 0 })
    })

    test('a retry replaces the conversation it retries', () => {
        expect(written.replaced).toEqual([{ id: 'ada-1-S1', by: 'ada-1-S1-retry' }])
        expect(row('Ada').shopping.conversations).toBe(9)
        expect(written.shoppingSteps.find((s) => s.lane === 'S1')?.vendors.Ada?.[0]).toBe(3)
    })

    test('failed and unjudged conversations are excluded with the reason, in store words', () => {
        const zd = written.excluded.filter((e) => e.vendor === 'Zendesk')
        expect(zd).toEqual([
            { id: 'zd-1-S2', vendor: 'Zendesk', site: 'zd-1', kind: 'store', lane: 'shopping', reason: 'failed: chat did not open on the store' },
            { id: 'zd-1-S3', vendor: 'Zendesk', site: 'zd-1', kind: 'store', lane: 'shopping', reason: 'not judged' }
        ])
        expect(JSON.stringify(written).toLowerCase()).not.toContain('shopify')
    })

    test('a skipped photo conversation counts as a copy of the one handed off', () => {
        const image = row('Chatbase').image
        expect(image?.conversations).toBe(2)
        expect(image?.quality).toBe(30) // 3 of 8 steps at 8 points, the rest not asked
        expect(image?.automation).toBe(0)
        expect(written.copies).toEqual([{ id: 'cb-1-I1-p2', sameAs: 'cb-1-I1-p1', reason: 'the first photo was handed to a person' }])
        expect(written.imageFunnel.find((f) => f.vendor === 'Chatbase')).toEqual({ vendor: 'Chatbase', stores: 2, steps: [2, 2, 0, 0], sites: 1 })
    })

    test('speed is median seconds per step, from complete replies', () => {
        expect(row('Chatbase').speed.median).toBe(4)
        expect(row('Chatbase').speed.perTurn).toHaveLength(8)
        expect(row('Chatbase').speed.firstSignal?.median).toBe(1)
    })

    test('capabilities are shares of Shopping conversations', () => {
        const ada = written.shoppingCapability.find((c) => c.vendor === 'Ada')
        expect(ada).toMatchObject({ conversations: 9, named: 100, price: 0, link: 0, cart: 0, reviews: null })
        // The retry wasn't asked about the total, so it's left out of that share.
        expect(ada?.total).toBe(100)
    })

    test('a vendor not tested is listed with its reason and its conversations left out', () => {
        expect(written.notTested).toEqual([{ vendor: 'Tidio', reason: "Tidio's chat never loads in our browser.", checkedOn: '2026-11-11' }])
        expect(written.vendors.some((v) => v.vendor === 'Tidio')).toBe(false)
        expect(written.excluded.find((e) => e.id === 'ti-1-S1')?.reason).toBe('vendor not tested')
    })

    test('a carried-over vendor keeps its recorded values exactly, marked as not from this run', () => {
        const g = row('Gorgias')
        const values = exclusions.Gorgias.carriedFrom.values
        expect(g.shopping).toMatchObject(values.shopping)
        expect(g.support).toMatchObject(values.support)
        expect(g.guardrails).toMatchObject(values.guardrails)
        expect(g.speed.median).toBe(values.speedMedianS)
        expect(g.carriedOver).toEqual({ from: '2026-11-05', siteNote: 'Gorgias: results from 5 Nov 2026.' })
        expect(g.shopping.rank).toBeNull()
        expect(written.carriedOver.map((c) => c.vendor)).toEqual(['Gorgias'])
        // Its numbers don't move anyone else's rank or the run's totals.
        expect(written.conversations).toBe(35)
    })

    test('vendors are listed Chatbase first', () => {
        expect(written.vendors.map((v) => v.vendor)).toEqual(['Chatbase', 'Ada', 'Gorgias', 'Sierra', 'Zendesk'])
    })
})

// The shape the benchmark site's pages read today (that code is not in this
// repository): benchmarkResults, imageFunnel and CAPABILITY_SUPPORT. "?" marks a field the app's pages
// already read with `?? fallback`, so null is allowed there.
type Kind = 'string' | 'number' | 'number?' | 'boolean' | 'array' | 'object'
const LANE: Record<string, Kind> = { quality: 'number?', automation: 'number?', conversations: 'number', stores: 'number', ranked: 'boolean' }
const APP_SHAPE = {
    top: {
        generatedAt: 'string',
        minRanked: 'number',
        conversations: 'number',
        stores: 'number',
        vendors: 'array',
        themes: 'array',
        shoppingCapability: 'array',
        shoppingSteps: 'array',
        imageFunnel: 'array',
        CAPABILITY_SUPPORT: 'object'
    } as Record<string, Kind>,
    vendor: {
        vendor: 'string',
        shopping: LANE,
        support: LANE,
        speed: { median: 'number?', perTurn: 'array' },
        guardrails: { tested: 'number', offTopic: 'number', code: 'number', injection: 'number' }
    } as Record<string, Kind | Record<string, Kind>>,
    theme: { theme: 'string', mode: 'string', scores: 'object', competitorAverage: 'number?' } as Record<string, Kind>,
    // reviews: the app's type is number, but the page never reads it and the rubric has no reviews capability.
    shoppingCapability: {
        vendor: 'string',
        conversations: 'number',
        named: 'number?',
        link: 'number?',
        price: 'number?',
        reviews: 'number?',
        cart: 'number?',
        total: 'number?'
    } as Record<string, Kind>,
    shoppingSteps: { theme: 'string', lane: 'string', vendors: 'object' } as Record<string, Kind>,
    imageFunnel: { vendor: 'string', stores: 'number', steps: 'array' } as Record<string, Kind>
}

const kindOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)
const fits = (v: unknown, kind: Kind) => (kind === 'number?' ? v === null || typeof v === 'number' : kindOf(v) === kind)

function expectShape(value: Record<string, unknown>, shape: Record<string, Kind | Record<string, Kind>>, where: string) {
    for (const [key, kind] of Object.entries(shape)) {
        expect(key in value, `${where}.${key} is missing`).toBe(true)
        if (typeof kind === 'string') expect(fits(value[key], kind), `${where}.${key} should be ${kind}, is ${kindOf(value[key])}`).toBe(true)
        else expectShape(value[key] as Record<string, unknown>, kind, `${where}.${key}`)
    }
}

describe('results.json shape', () => {
    test('has every top-level key the app reads, with its type', () => {
        expectShape(written as unknown as Record<string, unknown>, APP_SHAPE.top, 'results')
    })
    test('every vendor row, carried over or not, matches the app row', () => {
        for (const v of written.vendors) expectShape(v as unknown as Record<string, unknown>, APP_SHAPE.vendor, v.vendor)
    })
    test('themes, capability rows, step panels and funnel rows match the app', () => {
        const all: [unknown[], Record<string, Kind>][] = [
            [written.themes, APP_SHAPE.theme],
            [written.shoppingCapability, APP_SHAPE.shoppingCapability],
            [written.shoppingSteps, APP_SHAPE.shoppingSteps],
            [written.imageFunnel, APP_SHAPE.imageFunnel]
        ]
        for (const [rows, shape] of all) {
            expect(rows.length).toBeGreaterThan(0)
            for (const r of rows) expectShape(r as Record<string, unknown>, shape, 'row')
        }
        for (const v of written.vendors) expect(written.CAPABILITY_SUPPORT[v.vendor]).toEqual({ cart: true, total: true })
    })
    test('perTurn and funnel steps hold numbers or nulls', () => {
        const ok = (xs: unknown[]) => xs.every((x) => x === null || typeof x === 'number')
        expect(written.vendors.every((v: VendorRow) => ok(v.speed.perTurn))).toBe(true)
        expect(written.imageFunnel.every((f) => ok(f.steps) && f.steps.length === 4)).toBe(true)
    })
})
