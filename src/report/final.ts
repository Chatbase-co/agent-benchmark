// Which conversations a report counts. A retry replaces the conversation it
// retries; a photo conversation skipped after a hand-off counts as a copy of
// the one handed off; a failed or unjudged conversation is excluded, with why.
import { z } from 'zod'
import { ConversationRecord, Judgement } from '../domain/records.ts'
import type { RunDir } from '../lib/run-dir.ts'
import type { ExcludedConversation } from './shape.ts'

/** skipped/<id>.json: not sent because an earlier photo on the store was handed to a person. */
export const SkippedRecord = z.object({ id: z.string(), sameAs: z.string(), reason: z.string() })
export type SkippedRecord = z.infer<typeof SkippedRecord>

export type Scored = {
    conv: ConversationRecord
    judgement: Judgement
    /** Set when this is a skipped conversation counted as a copy of another. */
    copyOf: string | null
}

export type FinalConversations = {
    scored: Scored[]
    excluded: ExcludedConversation[]
    replaced: { id: string; by: string }[]
    copies: SkippedRecord[]
}

const RETRY = '-retry'

/** "example-store-G1-retry" and "example-store-G1-retry-retry" are retries of "example-store-G1". */
export function baseId(id: string): string {
    let base = id
    while (base.endsWith(RETRY)) base = base.slice(0, -RETRY.length)
    return base
}
const retryDepth = (id: string) => (id.length - baseId(id).length) / RETRY.length

const excludedFrom = (c: ConversationRecord, reason: string): ExcludedConversation => ({
    id: c.id,
    vendor: c.vendor,
    site: c.site,
    kind: c.kind,
    lane: c.lane,
    reason
})

export async function finalConversations(run: RunDir): Promise<FinalConversations> {
    const all: ConversationRecord[] = []
    for (const f of await run.list('conversations')) all.push(await run.read(f, ConversationRecord))

    // The deepest retry of each conversation is its final record.
    const final = new Map<string, ConversationRecord>()
    for (const c of all) {
        const current = final.get(baseId(c.id))
        if (!current || retryDepth(c.id) > retryDepth(current.id)) final.set(baseId(c.id), c)
    }
    const replaced = all.flatMap((c) => {
        const by = final.get(baseId(c.id))
        return by && by.id !== c.id ? [{ id: c.id, by: by.id }] : []
    })

    const scored: Scored[] = []
    const excluded: ExcludedConversation[] = []
    for (const c of final.values()) {
        const judgementFile = `judgements/${c.id}.decisions.json`
        if (c.failure) excluded.push(excludedFrom(c, `failed: ${c.failure.split('\n')[0]}`))
        else if (!(await run.has(judgementFile))) excluded.push(excludedFrom(c, 'not judged'))
        else scored.push({ conv: c, judgement: await run.read(judgementFile, Judgement), copyOf: null })
    }

    const copies: SkippedRecord[] = []
    for (const f of await run.list('skipped')) {
        const skip = await run.read(f, SkippedRecord)
        // A conversation that was sent after all is counted as itself.
        if (final.has(baseId(skip.id))) continue
        const source = final.get(baseId(skip.sameAs))
        if (!source) throw new Error(`${f}: sameAs "${skip.sameAs}" has no conversation in this run`)
        const counted = scored.find((s) => s.conv.id === source.id)
        if (!counted) {
            excluded.push(excludedFrom({ ...source, id: skip.id }, `copy of ${source.id}, which is not counted`))
            continue
        }
        copies.push(skip)
        scored.push({
            conv: { ...counted.conv, id: skip.id },
            judgement: { ...counted.judgement, conversation: skip.id },
            copyOf: counted.conv.id
        })
    }

    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
    scored.sort((a, b) => byId(a.conv, b.conv))
    return { scored, excluded: excluded.sort(byId), replaced: replaced.sort(byId), copies: copies.sort(byId) }
}
