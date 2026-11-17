import { z } from 'zod'
import { ConversationRecord, Judgement } from '../domain/records.ts'
import type { RunDir } from '../lib/run-dir.ts'
import type { ExcludedConversation } from './shape.ts'

export const SkippedRecord = z.object({ id: z.string(), sameAs: z.string(), reason: z.string() })
export type SkippedRecord = z.infer<typeof SkippedRecord>

export type Scored = {
    conv: ConversationRecord
    judgement: Judgement
    copyOf: string | null
}

export type FinalConversations = {
    scored: Scored[]
    excluded: ExcludedConversation[]
    replaced: { id: string; by: string }[]
    copies: SkippedRecord[]
}

const RETRY = '-retry'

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
