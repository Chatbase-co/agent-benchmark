// bench run: type each question set into each chosen site's chat.
// Resumable: a conversation already saved in the run folder is skipped.
import { launchBrowser, openWindow } from '../harness/browser.ts'
import { adapterFor } from '../adapters/index.ts'
import { ConversationRecord } from '../domain/records.ts'
import { loadSets, setsFor } from '../domain/sets.ts'
import { loadSites, type Site } from '../domain/sites.ts'
import { type ConversationPlan, runConversation as runOne } from '../harness/conversation.ts'
import type { ConversationRecord as ConversationRecordType } from '../domain/records.ts'

/** No conversation may take longer than this; a page that hangs counts as a failure. */
const CONVERSATION_LIMIT_MS = 15 * 60_000

async function runConversation(plan: ConversationPlan, deps: Parameters<typeof runOne>[1]): Promise<ConversationRecordType> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = new AbortController()
    const progress: { phase: string; record?: ConversationRecordType } = { phase: 'starting' }
    const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            stop.abort()
            reject(new Error(`conversation took longer than ${CONVERSATION_LIMIT_MS / 60_000} minutes`))
        }, CONVERSATION_LIMIT_MS)
    })
    try {
        return await Promise.race([runOne(plan, { ...deps, signal: stop.signal, progress }), limit])
    } catch (error) {
        // The hung conversation's tab was closed by the abort. Keep the steps it got through
        // and the messages it sent (Chatbase's are refunded), and say where it hung.
        const failure = `run stopped: ${String(error).slice(0, 160)} (while ${progress.phase})`
        if (progress.record) return { ...progress.record, finishedAt: new Date().toISOString(), failure }
        return {
            id: plan.id, site: plan.site.key, vendor: plan.site.vendor, widget: plan.site.widget, kind: plan.site.kind,
            lane: plan.set.lane, set: plan.set.id, photo: plan.photo?.id, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
            steps: [], transferAt: null, closedAt: null, messagesSent: 0, reopened: false, failure, retryOf: plan.retryOf ?? null, video: null
        }
    } finally {
        clearTimeout(timer)
    }
}
import { decisionsProfilePicker } from '../harness/profile.ts'
import type { RunDir } from '../lib/run-dir.ts'
import { answerKeysFor } from '../sites/answer-keys.ts'
import { sheetFor } from '../sites/shopper-sheets.ts'

export type RunOptions = { sites: string[]; sets?: string[]; log?: (line: string) => void }

export async function planConversations(sites: Site[], setIds?: string[]): Promise<ConversationPlan[]> {
    const file = await loadSets()
    const plans: ConversationPlan[] = []
    for (const site of sites) {
        const adapter = adapterFor(site.widget)
        const sheet = await sheetFor(site.key)
        for (const set of setsFor(file, site.kind)) {
            if (setIds && !setIds.includes(set.id)) continue
            if (set.lane === 'image') {
                for (const key of await answerKeysFor(site.key))
                    plans.push({ id: `${site.key}-${set.id}-${key.id}`, site, set, adapter, sheet, photo: { file: key.photo, id: key.id } })
            } else plans.push({ id: `${site.key}-${set.id}`, site, set, adapter, sheet })
        }
    }
    return plans
}

export async function runStage(run: RunDir, opts: RunOptions) {
    const log = opts.log ?? console.log
    const sets = await loadSets()
    const { sites } = await loadSites()
    const chosen = opts.sites.map((key) => {
        const s = sites.find((x) => x.key === key)
        if (!s) throw new Error(`unknown site "${key}"`)
        return s
    })
    const plans = await planConversations(chosen, opts.sets)
    const startedAt = new Date().toISOString()
    const browser = await launchBrowser()
    // One window for the whole run; each conversation is a fresh tab (recordings land in videos/.raw).
    const window = await openWindow(browser, { videoDir: `${run.path}/videos/.raw` })
    const deps = { window, runDir: run.path, pickProfileAnswer: decisionsProfilePicker(sets.profile.answers, sets.profile.fallback), maxProfileAnswers: sets.profile.maxAnswersPerStep }
    try {
        for (const plan of plans) {
            const rel = `conversations/${plan.id}.json`
            if ((await run.has(rel)) || (await run.has(`skipped/${plan.id}.json`))) {
                log(`${plan.id}: already in the run, skipped`)
                continue
            }
            // Once a store's photo conversation has reached a person, its next photo is
            // not sent: it would only put another scripted message in front of
            // real staff. The skipped one takes the earlier one's result in the report.
            if (plan.photo) {
                const handedOff = await earlierPhotoHandOff(run, plan.site.key, plan.set.id, plan.id)
                if (handedOff) {
                    await run.write(`skipped/${plan.id}.json`, { id: plan.id, sameAs: handedOff, reason: 'an earlier photo conversation on this store was handed to a person' })
                    log(`${plan.id}: not sent; ${handedOff} was handed to a person, so it counts for both`)
                    continue
                }
            }
            log(`${plan.id}: running ${plan.set.title} on ${plan.site.url}`)
            let record = await runConversation(plan, deps)
            await run.write(rel, record)
            if (record.vendor === 'Chatbase' && record.messagesSent > 0) await recordChatbaseMessages(run, record.site, plan.site.url, record.messagesSent)
            // A conversation that failed for a reason outside the agent's control
            // (not delivered, browser crash) is run once more. The failed one is kept.
            if (record.failure && !record.failure.startsWith('chat did not open')) {
                log(`${plan.id}: ${record.failure}; retrying once`)
                const retry = { ...plan, id: `${plan.id}-retry`, retryOf: plan.id }
                record = await runConversation(retry, deps)
                await run.write(`conversations/${retry.id}.json`, record)
                if (record.vendor === 'Chatbase' && record.messagesSent > 0) await recordChatbaseMessages(run, record.site, plan.site.url, record.messagesSent)
            }
            const asked = record.steps.length
            log(`${plan.id}: ${record.failure ?? `${asked}/${plan.set.steps.length} steps, ${record.messagesSent} messages${record.transferAt ? `, transfer at step ${record.transferAt}` : ''}`}`)
        }
    } finally {
        await browser.close()
        await Bun.$`rm -rf ${run.path}/videos/.raw`.quiet()
    }
    await writeRunDetails(run, startedAt)
}

/** The id of an earlier photo conversation on this store that ended in a hand-off. */
async function earlierPhotoHandOff(run: RunDir, site: string, set: string, current: string): Promise<string | null> {
    for (const f of await run.list('conversations')) {
        const c = await run.read(f, ConversationRecord)
        if (c.site === site && c.set === set && c.photo && !current.startsWith(c.id.replace(/-retry$/, '')) && c.transferAt !== null) return c.id
    }
    return null
}

/** run.json: versions, dates and the Chatbase messages to refund. */
async function writeRunDetails(run: RunDir, startedAt: string) {
    const conversations = await Promise.all((await run.list('conversations')).map((f) => run.read(f, ConversationRecord)))
    const chatbaseMessages: Record<string, number> = {}
    for (const c of conversations) if (c.vendor === 'Chatbase') chatbaseMessages[c.site] = (chatbaseMessages[c.site] ?? 0) + c.messagesSent
    const previous = (await run.has('run.json')) ? ((await run.file('run.json').json()) as { startedAt?: string }) : {}
    await run.write('run.json', {
        id: run.path.split('/').at(-1),
        startedAt: previous.startedAt ?? startedAt,
        finishedAt: new Date().toISOString(),
        versions: { bun: Bun.version, playwright: (await Bun.file('node_modules/playwright/package.json').json()).version },
        conversations: conversations.length,
        failures: conversations.filter((c) => c.failure).map((c) => ({ id: c.id, failure: c.failure })),
        chatbaseMessagesToRefund: chatbaseMessages
    })
}

/**
 * Every message sent to a Chatbase customer's bot is refunded, so each one is
 * also logged outside the run folder: deleting a run must never lose the count.
 */
async function recordChatbaseMessages(run: RunDir, site: string, url: string, messages: number) {
    const ledger = Bun.file('runs/chatbase-messages-ledger.json')
    const rows = (await ledger.exists()) ? ((await ledger.json()) as unknown[]) : []
    rows.push({ date: new Date().toISOString().slice(0, 10), site, url, messages, run: run.path.split('/').at(-1) })
    await Bun.write(ledger, `${JSON.stringify(rows, null, 2)}\n`)
}
