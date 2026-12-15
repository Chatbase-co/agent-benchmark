import { z } from 'zod'
import { loadAnswerKeysFile } from '../stages/keys.ts'

const V1Key = z.object({ product: z.string(), url: z.string(), price: z.string(), options: z.string(), image: z.string() })

export type AnswerKey = { id: string; product: string; price: string; options: string; photo: string; checked: boolean }

export async function answerKeysFor(site: string): Promise<AnswerKey[]> {
    const current = (await loadAnswerKeysFile())[site]
    if (current?.length) {
        const root = new URL('../../stores/answer-keys/', import.meta.url)
        return current.map((k) => ({ id: k.id, product: k.product, price: k.price, options: k.options, photo: Bun.fileURLToPath(new URL(k.photo, root)), checked: k.checked }))
    }
    const root = new URL('../../answer-key/', import.meta.url)
    const file = Bun.file(new URL('answer-key.json', root))
    if (!(await file.exists())) return []
    const k = z.record(z.string(), V1Key).parse(await file.json())[site]
    if (!k) return []
    return [{ id: 'p1', product: k.product, price: k.price, options: k.options, photo: Bun.fileURLToPath(new URL(k.image, root)), checked: true }]
}
