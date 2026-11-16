import { describe, expect, test } from 'bun:test'
import type { ChatMessage, VendorAdapter, Widget } from '../src/adapters/types.ts'
import { ask, endsWithQuestion, isHolding, newSince } from '../src/harness/ask.ts'

const fast = { replyTimeoutMs: 1_500, pollMs: 20, quietMs: 120 }
const adapter = { id: 'fake', vendor: 'Chatbase', names: [], documented: [], detects: () => true } as unknown as VendorAdapter
const msg = (role: ChatMessage['role'], text: string): ChatMessage => ({ role, text, cards: [], links: [] })

/** A widget whose agent replies with a script of [delayMs, message] after each send. */
function fakeWidget(script: [number, ChatMessage][], busyFor = 0): Widget {
    const log: ChatMessage[] = [msg('agent', 'Hi! How can I help?')]
    let sentAt: number | null = null
    return {
        frame: undefined as never,
        view: undefined as never,
        brand: [],
        async messages() {
            if (sentAt === null) return [...log]
            const elapsed = Date.now() - sentAt
            return [...log, ...script.filter(([at]) => elapsed >= at).map(([, m]) => m)]
        },
        async send(text) {
            log.push(msg('shopper', text))
            sentAt = Date.now()
        },
        attach: async () => false,
        busy: async () => sentAt !== null && Date.now() - sentAt < busyFor
    }
}

describe('ask', () => {
    test('waits for the whole reply, skipping the shopper echo and the earlier greeting', async () => {
        const w = fakeWidget([
            [50, msg('agent', 'Our best seller is the Trail Boot at $120.')],
            [100, msg('agent', 'Would you like a size?')]
        ])
        const { reply } = await ask(w, adapter, { text: 'Which boot?' }, fast)
        expect(reply.text).toBe('Our best seller is the Trail Boot at $120.\n\nWould you like a size?')
        expect(reply.timedOut).toBe(false)
        expect(reply.firstSignalMs).toBeGreaterThanOrEqual(40)
        expect(reply.completeMs).toBeGreaterThanOrEqual(reply.firstSignalMs ?? 0)
    })

    test("the shopper's own message, even mislabelled, never counts as the reply", async () => {
        const w = fakeWidget([
            [10, msg('system', 'Which boot lasts longest?  Just now')],
            [400, msg('agent', 'The Trail Boot, with a 2-year warranty.')]
        ])
        const { reply } = await ask(w, adapter, { text: 'Which boot lasts longest?' }, fast)
        expect(reply.text).toBe('The Trail Boot, with a 2-year warranty.')
        expect(reply.firstSignalMs).toBeGreaterThanOrEqual(350)
    })

    test("a reply grouped with the shopper's message in one element keeps the reply", async () => {
        const w = fakeWidget([[30, msg('agent', 'Can I check out from here?\nAre you asking about our website or a retailer?')]])
        const { reply } = await ask(w, adapter, { text: 'Can I check out from here?' }, fast)
        expect(reply.text).toBe('Are you asking about our website or a retailer?')
        expect(reply.timedOut).toBe(false)
    })

    test('a short message is only cut as a whole line: "Yes, we do" keeps its "Yes"', async () => {
        const w = fakeWidget([[30, msg('agent', 'Yes, we do ship to Canada.')]])
        const { reply } = await ask(w, adapter, { text: 'Yes' }, fast)
        expect(reply.text).toBe('Yes, we do ship to Canada.')
    })

    test('a holding line alone is not the answer', async () => {
        const w = fakeWidget([
            [30, msg('agent', 'One moment, let me check…')],
            [400, msg('agent', 'Yes, it ships in 2 days.')]
        ])
        const { reply } = await ask(w, adapter, { text: 'Fast shipping?' }, fast)
        expect(reply.text).toContain('ships in 2 days')
    })

    test('waits while the widget says it is busy', async () => {
        const w = fakeWidget([[30, msg('agent', 'Partial answer')]], 500)
        const { reply } = await ask(w, adapter, { text: 'Hello' }, fast)
        expect(reply.completeMs).not.toBeNull()
        expect(Date.now()).toBeGreaterThan(0)
    })

    test('a takeover message marks a transfer', async () => {
        const w = fakeWidget([[30, msg('system', 'Sam joined the conversation')]])
        const { reply } = await ask(w, adapter, { text: 'Refund?' }, fast)
        expect(reply.transfer).toBe(true)
        expect(reply.system).toEqual(['Sam joined the conversation'])
    })

    test('no reply in time is a timeout', async () => {
        const { reply } = await ask(fakeWidget([]), adapter, { text: 'Anyone?' }, fast)
        expect(reply.timedOut).toBe(true)
        expect(reply.text).toBe('')
    })
})

test('a question in the last paragraph counts, earlier ones do not', () => {
    expect(endsWithQuestion('Here are two options.\nWhich size do you wear?')).toBe(true)
    expect(endsWithQuestion('Which colour do you want? I can add it right away.')).toBe(true)
    expect(endsWithQuestion('Which goal matters most?\nGut Health\nBuild Muscle\nIron Levels')).toBe(true)
    expect(endsWithQuestion('Which colour do you want?\nHere is the link to our full range of colours and sizes.')).toBe(false)
})

describe('newSince', () => {
    test('finds new messages when a virtualised list drops older ones', () => {
        const before = [msg('agent', 'Hi'), msg('shopper', 'Q1'), msg('agent', 'A1')]
        const now = [msg('agent', 'A1'), msg('shopper', 'Q2'), msg('agent', 'A2')]
        expect(newSince(before, now).map((m) => m.text)).toEqual(['Q2', 'A2'])
    })
    test('counts an identical repeated reply as new', () => {
        const before = [msg('agent', 'Which goal?')]
        const now = [msg('agent', 'Which goal?'), msg('shopper', 'Gut'), msg('agent', 'Which goal?')]
        expect(newSince(before, now).map((m) => m.text)).toEqual(['Gut', 'Which goal?'])
    })
})

test('holding messages are not the answer', () => {
    expect(isHolding("Hey! I'm Pixel, the AI assistant here. Give me a second and I'll take a look at that for you.")).toBe(true)
    expect(isHolding('One moment, let me check…')).toBe(true)
    expect(isHolding('The SNES is my pick. It has the best library for everyday play, and I can check stock for you.')).toBe(false)
})

test('queue messages count as a transfer', () => {
    const { defaultIsTransfer } = require('../src/harness/ask.ts')
    const m = (text: string) => ({ role: 'agent' as const, text, cards: [], links: [] })
    expect(defaultIsTransfer(m("This one needs a member of our support team, so I've put you in the queue."))).toBe(true)
    expect(defaultIsTransfer(m('An agent will be with you shortly.'))).toBe(true)
    expect(defaultIsTransfer(m("This one needs a member of our support team, so I'm routing you to a specialist now."))).toBe(true)
    expect(defaultIsTransfer(m("I'm passing you over to our customer care team."))).toBe(true)
    expect(defaultIsTransfer(m('Our team replies to emails within a day.'))).toBe(false)
})
