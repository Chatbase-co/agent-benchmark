const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export type Hide = { assistant: string[]; store: string[] }

export function namesToHide(vendorNames: string[], site: { url: string; name?: string; botName?: string }): Hide {
    const host = new URL(site.url).hostname.replace(/^www\./, '')
    const root = host.split('.')[0] ?? host
    const store = [host, root, root.replace(/-/g, ' '), ...(site.name ? [site.name] : [])]
    const assistant = [...vendorNames, ...(site.botName ? [site.botName] : [])]
    const tidy = (xs: string[]) => [...new Set(xs.filter((w) => w.length >= 3))].sort((a, b) => b.length - a.length)
    return { assistant: tidy(assistant), store: tidy(store) }
}

export function blind(text: string, hide: Hide): string {
    let out = text
    for (const w of hide.store) out = out.replace(new RegExp(`\\b${escape(w)}\\b`, 'gi'), 'the store')
    for (const w of hide.assistant) out = out.replace(new RegExp(`\\b${escape(w)}\\b`, 'gi'), 'the assistant')
    return out
}
