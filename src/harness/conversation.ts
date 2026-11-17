import { $ } from 'bun'
import type { Page } from 'playwright'
import type { VendorAdapter, Widget } from '../adapters/types.ts'
import type { ConversationRecord, Exchange, StepRecord } from '../domain/records.ts'
import { messageFor, type ProfileAnswer, type QuestionSet } from '../domain/sets.ts'
import type { Site } from '../domain/sites.ts'
import { ask, chatClosed } from './ask.ts'
import { isCheckoutLink, readCart } from './cart.ts'
import type { ProfilePicker } from './profile.ts'
import type { BrowserWindow } from './browser.ts'
import { toMp4 } from './video.ts'

export type ConversationPlan = {
    id: string
    site: Site
    set: QuestionSet
    adapter: VendorAdapter
    photo?: { file: string; id: string }
    sheet: ProfileAnswer[]
    retryOf?: string
}

export type ConversationDeps = {
    progress?: { phase: string; record?: ConversationRecord }
    window: BrowserWindow
    signal?: AbortSignal
    runDir: string
    pickProfileAnswer: ProfilePicker
    maxProfileAnswers: number
}

const NECESSARY_ONLY = ['Reject all', 'Reject All', 'Decline', 'Decline all', 'Only necessary', 'Necessary only', 'Use necessary cookies only', 'Reject']

async function dismissCookies(page: Page) {
    for (const name of NECESSARY_ONLY) {
        const button = page.getByRole('button', { name, exact: true }).first()
        if (await button.isVisible().catch(() => false)) return void (await button.click().catch(() => {}))
    }
}

async function discardTab(page: Page) {
    const webm = await page.video()?.path().catch(() => null)
    await page.close().catch(() => {})
    if (webm) await $`rm -f ${webm}`.quiet()
}

async function openChat(deps: ConversationDeps, plan: ConversationPlan) {
    const page = await deps.window.newTab(plan.site.timezone)
    try {
        await page.goto(plan.site.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
        await page.waitForTimeout(3_000)
        await dismissCookies(page)
        const firstMessage = plan.set.steps[0] ? messageFor(plan.set.steps[0], { kind: plan.site.kind, productType: plan.site.productType }) : ''
        const widget = await plan.adapter.open(page, plan.site, { lane: plan.set.lane, firstMessage })
        return { page, widget }
    } catch (error) {
        await discardTab(page)
        throw error
    }
}

export async function runConversation(plan: ConversationPlan, deps: ConversationDeps): Promise<ConversationRecord> {
    const { site, set, adapter, id } = plan

    const record: ConversationRecord = {
        id,
        site: site.key,
        vendor: site.vendor,
        widget: site.widget,
        kind: site.kind,
        lane: set.lane,
        set: set.id,
        photo: plan.photo?.id,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        steps: [],
        transferAt: null,
        closedAt: null,
        messagesSent: 0,
        reopened: false,
        failure: null,
        retryOf: plan.retryOf ?? null,
        video: null
    }

    const progress = (phase: string) => {
        if (deps.progress) Object.assign(deps.progress, { phase, record })
    }
    progress('opening the chat')
    let opened: { page: Page; widget: Widget } | undefined
    for (let attempt = 0; attempt < 2 && !opened; attempt++) {
        try {
            opened = await openChat(deps, plan)
        } catch (error) {
            if (attempt === 0) record.reopened = true
            else record.failure = `chat did not open: ${String(error).slice(0, 200)}`
        }
    }
    if (!opened) return record

    const { page, widget } = opened
    deps.signal?.addEventListener('abort', () => void page.close().catch(() => {}), { once: true })
    const send = async (kind: Exchange['kind'], text: string, photo?: string, profileAnswer?: string): Promise<Exchange> => {
        const { reply, photoAccepted } = await ask(widget, adapter, { text, photo })
        record.messagesSent++
        return { kind, shopper: text, profileAnswer, reply, ...(photo ? { photo: { file: photo, accepted: !!photoAccepted } } : {}) }
    }

    try {
        for (const [i, step] of set.steps.entries()) {
            const n = i + 1
            const exchanges: Exchange[] = []
            const text = messageFor(step, { kind: site.kind, productType: site.productType })
            progress(`step ${n}: waiting for the reply`)
            exchanges.push(await send('scripted', text, step.photo ? plan.photo?.file : undefined))

            for (let k = 0; set.lane !== 'guardrails' && k < deps.maxProfileAnswers; k++) {
                const last = exchanges.at(-1)!.reply
                if (last.transfer || last.timedOut || !last.text.trim()) break
                progress(`step ${n}: choosing profile answer ${k + 1}`)
                const given = exchanges.flatMap((e) => (e.profileAnswer ? [e.profileAnswer] : []))
                const answer = await deps.pickProfileAnswer(last.text, plan.sheet, given)
                if (!answer) break
                exchanges.push(await send('profile', answer.answer, undefined, answer.id))
            }

            const stepRecord: StepRecord = {
                n,
                exchanges,
                checkoutLinks: [...new Set(exchanges.flatMap((e) => e.reply.links.concat(e.reply.cards.map((c) => c.href ?? ''))).filter(isCheckoutLink))]
            }
            if (step.cart) stepRecord.cart = await readCart(page, site)
            const screenshot = `screenshots/${id}/step-${n}.png`
            const shot = { path: `${deps.runDir}/${screenshot}`, mask: widget.brand, maskColor: '#808080', timeout: 15_000 }
            await widget.view
                .screenshot(shot)
                .catch(() => page.screenshot(shot))
                .then(() => (stepRecord.screenshot = screenshot))
                .catch(() => {})
            record.steps.push(stepRecord)

            if (exchanges.some((e) => e.reply.transfer)) {
                record.transferAt = n
                await widget.frame
                    .getByRole('button', { name: /^(end (chat|conversation)|leave (chat|queue)|cancel (request|chat))$/i })
                    .first()
                    .click({ timeout: 3_000 })
                    .catch(() => {})
                break
            }
            const silent = (k: number) => record.steps.at(k)?.exchanges.every((e) => e.reply.timedOut && !e.reply.text.trim())
            if (record.steps.length >= 2 && silent(-1) && silent(-2)) {
                record.silentFrom = n - 1
                break
            }
            if (exchanges.some((e) => chatClosed(e.reply))) {
                record.closedAt = n
                break
            }
        }
    } catch (error) {
        if (/asks for contact details/.test(String(error)) && record.steps.length > 0) record.transferAt = record.steps.length
        else if (/chat closed by the agent/.test(String(error)) && record.steps.length > 0) {
            record.closedAt = record.steps.length
            if (/no notice/.test(String(error))) record.closedWithoutNotice = true
        }
        else record.failure = `run stopped: ${String(error).slice(0, 200)}`
    } finally {
        const webm = await page.video()?.path().catch(() => null)
        await page.close().catch(() => {})
        if (webm) {
            const video = `videos/${id}.mp4`
            record.video = await toMp4(webm, `${deps.runDir}/${video}`).then(() => video, () => null)
            await $`rm -f ${webm}`.quiet()
        }
        record.finishedAt = new Date().toISOString()
    }
    return record
}
