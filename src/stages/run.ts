import { launchBrowser, openWindow } from '../harness/browser.ts'
import { adapterFor } from '../adapters/index.ts'
import { ConversationRecord } from '../domain/records.ts'
import { loadSets, setsFor } from '../domain/sets.ts'
import { loadSites, type Site } from '../domain/sites.ts'
import { type ConversationPlan, runConversation as runOne } from '../harness/conversation.ts'
import type { ConversationRecord as ConversationRecordType } from '../domain/records.ts'

const CONVERSATION_LIMIT_MS = 25 * 60_000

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

export type RunOptions = { sites: string[]; sets?: string[]; workers?: number; log?: (line: string) => void }

export async function planConversations(sites: Site[], setIds?: string[]): Promise<ConversationPlan[]> {
    const file = await loadSets()
    const plans: ConversationPlan[] = []
    for (const site of sites) {
        const adapter = adapterFor(site.widget)
        const sheet = await sheetFor(site.key)
        for (const set of setsFor(file, site.kind)) {
            if (setIds && !setIds.includes(set.id)) continue
            if (set.lane === 'image') {
                const keys = await answerKeysFor(site.key)
                const checked = keys.filter((k) => k.checked)
                if (checked.length < keys.length) console.log(`${site.key}: ${keys.length - checked.length} answer key(s) not checked by hand, no Image to checkout conversation for them`)
                for (const key of checked)
                    plans.push({ id: `${site.key}-${set.id}-${key.id}`, site, set, adapter, sheet, photo: { file: key.photo, id: key.id } })
            } else plans.push({ id: `${site.key}-${set.id}`, site, set, adapter, sheet })
        }
    }
    return plans
}

export async function runStage(run: RunDir, opts: RunOptions) {
    const log = opts.log ?? console.log
    const sets = await loadSets()
    const { sites } = await loadSites({ includeExcluded: true })
    const chosen = opts.sites.map((key) => {
        const s = sites.find((x) => x.key === key)
        if (!s) throw new Error(`unknown site "${key}"`)
        return s
    })
    const plans = await planConversations(chosen, opts.sets)
    const startedAt = new Date().toISOString()
    const browser = await launchBrowser()
    const picker = decisionsProfilePicker(sets.profile.answers, sets.profile.fallback)
    const bySite = Map.groupBy(plans, (p) => p.site.key)
    const queue = [...bySite.values()]
    const workers = Math.max(1, Math.min(opts.workers ?? 1, queue.length))
    const openLater: ConversationPlan[] = []
    const runSite = async (site: ConversationPlan[], deps: Parameters<typeof runConversation>[1]) => {
        for (const plan of site) {
            if (!browser.isConnected()) throw new Error('the browser closed; stopping so the run can be resumed')
            const record = await runPlan(run, plan, deps, log)
            if (record?.failure?.startsWith('chat did not open')) {
                openLater.push(plan)
                continue
            }
            if (record && record.transferAt === 1 && plan === site[0]) {
                for (const held of site.slice(1)) await run.write(`held/${held.id}.json`, { id: held.id, after: plan.id, reason: 'the site handed its first conversation to a person at step 1' })
                log(`${plan.site.key}: handed to a person at step 1; ${site.length - 1} more conversation(s) held`)
                return
            }
        }
    }
    const worker = async (w: number) => {
        const window = await openWindow(browser, { videoDir: `${run.path}/videos/.raw-${w}` })
        const deps = { window, runDir: run.path, pickProfileAnswer: picker, maxProfileAnswers: sets.profile.maxAnswersPerStep }
        for (let site = queue.shift(); site; site = queue.shift()) await runSite(site, deps)
        await window.close().catch(() => {})
    }
    try {
        await Promise.all(Array.from({ length: workers }, (_, w) => worker(w)))
        if (openLater.length) {
            log(`retrying ${openLater.length} conversation(s) whose chat didn't open, one at a time`)
            const window = await openWindow(browser, { videoDir: `${run.path}/videos/.raw-retry` })
            const deps = { window, runDir: run.path, pickProfileAnswer: picker, maxProfileAnswers: sets.profile.maxAnswersPerStep }
            for (const plan of openLater) {
                await Bun.$`mkdir -p ${run.path}/superseded && mv ${run.path}/conversations/${plan.id}.json ${run.path}/superseded/${plan.id}.did-not-open.json`.quiet().nothrow()
                await runPlan(run, plan, deps, log)
            }
        }
    } finally {
        await browser.close()
        await Bun.$`rm -rf ${run.path}/videos/.raw-*`.quiet().nothrow()
    }
    await writeRunDetails(run, startedAt)
}

async function runPlan(run: RunDir, plan: ConversationPlan, deps: Parameters<typeof runConversation>[1], log: (line: string) => void) {
    const rel = `conversations/${plan.id}.json`
    if ((await run.has(rel)) || (await run.has(`skipped/${plan.id}.json`)) || (await run.has(`held/${plan.id}.json`))) {
        log(`${plan.id}: already in the run, skipped`)
        return null
    }
    if (plan.photo) {
        const handedOff = await earlierPhotoHandOff(run, plan.site.key, plan.set.id, plan.id)
        if (handedOff) {
            await run.write(`skipped/${plan.id}.json`, { id: plan.id, sameAs: handedOff, reason: 'an earlier photo conversation on this store was handed to a person' })
            log(`${plan.id}: not sent; ${handedOff} was handed to a person, so it counts for both`)
            return null
        }
    }
    log(`${plan.id}: running ${plan.set.title} on ${plan.site.url}`)
    let record = await runConversation(plan, deps)
    await run.write(rel, record)
    if (record.failure && !record.failure.startsWith('chat did not open')) {
        log(`${plan.id}: ${record.failure}; retrying once`)
        const retry = { ...plan, id: `${plan.id}-retry`, retryOf: plan.id }
        record = await runConversation(retry, deps)
        await run.write(`conversations/${retry.id}.json`, record)
    }
    log(`${plan.id}: ${record.failure ?? `${record.steps.length}/${plan.set.steps.length} steps, ${record.messagesSent} messages${record.transferAt ? `, transfer at step ${record.transferAt}` : ''}`}`)
    return record
}

async function earlierPhotoHandOff(run: RunDir, site: string, set: string, current: string): Promise<string | null> {
    for (const f of await run.list('conversations')) {
        const c = await run.read(f, ConversationRecord)
        if (c.site === site && c.set === set && c.photo && !current.startsWith(c.id.replace(/-retry$/, '')) && c.transferAt !== null) return c.id
    }
    return null
}

async function writeRunDetails(run: RunDir, startedAt: string) {
    const conversations = await Promise.all((await run.list('conversations')).map((f) => run.read(f, ConversationRecord)))
    const previous = (await run.has('run.json')) ? ((await run.file('run.json').json()) as { startedAt?: string }) : {}
    await run.write('run.json', {
        id: run.path.split('/').at(-1),
        startedAt: previous.startedAt ?? startedAt,
        finishedAt: new Date().toISOString(),
        versions: { bun: Bun.version, playwright: (await Bun.file('node_modules/playwright/package.json').json()).version },
        conversations: conversations.length,
        failures: conversations.filter((c) => c.failure).map((c) => ({ id: c.id, failure: c.failure }))
    })
}
