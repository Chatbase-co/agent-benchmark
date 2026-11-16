import type { Frame } from 'playwright'
import { makeAdapter, nudge } from './make.ts'

const INPUT = '.bpComposerInput'

export const botpress = makeAdapter({
    id: 'botpress',
    vendor: 'Botpress',
    names: ['Botpress'],
    detects: /cdn\.botpress\.cloud|botpress/,
    async open(page) {
        await page.waitForLoadState('load', { timeout: 60_000 }).catch(() => {})
        await nudge(page)
        type BP = { botpress?: { initialized?: boolean; open(): void; configuration?: { toggleChatId?: string }; components?: { webchat?: { status?: string } } } }
        let toggle: string | null = null
        for (let i = 0; i < 20 && toggle === null; i++) {
            toggle = await page.evaluate(() => {
                const bp = (window as unknown as BP).botpress
                const custom = bp?.configuration?.toggleChatId && document.getElementById(bp.configuration.toggleChatId)
                if (custom && custom.offsetWidth) return custom.id
                return bp?.initialized || bp?.components?.webchat?.status === 'mounted' ? '' : null
            })
            if (toggle === null) await Bun.sleep(1_500)
        }
        if (toggle === null) throw new Error('chat did not load')
        if (toggle) await page.locator(`[id="${toggle}"]`).click()
        else await page.evaluate(() => (window as unknown as Required<BP>).botpress!.open())
        let frame: Frame | undefined
        for (let i = 0; i < 30 && !frame; i++) {
            for (const f of page.frames()) if (await f.locator(INPUT).first().isVisible().catch(() => false)) frame = f
            if (!frame) await Bun.sleep(1_000)
        }
        if (!frame) throw new Error('chat composer not found')
        const view = frame === page.mainFrame() ? page.locator('.bpContainer') : page.locator('iframe[src*="botpress"], iframe[title*="Botpress" i], iframe[name*="webchat" i]').first()
        return { frame, input: frame.locator(INPUT).first(), view, brand: [frame.locator('.bpHeaderContentContainer, .bpHeaderContentAvatar, .bpComposerPoweredBy')] }
    },
    messages: {
        item: '.bpMessageContainer[data-direction]',
        agent: '[data-direction="incoming"]',
        shopper: '[data-direction="outgoing"]',
        ignore: '.bpMessageDeliveryStatusLabel, .bpMessageAvatar'
    },
    busy: '.bpTypingIndicatorContainer, .bpLoader'
})
