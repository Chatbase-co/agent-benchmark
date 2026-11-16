// A small client for OpenAI's Decisions API (POST /v1/decisions).
// Docs: https://developers.openai.com/api/docs/guides/decisions
import { z } from 'zod'

export const DECISIONS_MODEL = 'gpt-6-luna'
const MAX_QUESTIONS = 400

export type ContentPart =
    | { type: 'input_text'; text: string }
    | { type: 'input_image'; image_url: string }
    | { type: 'input_json'; data: unknown }

export type InputMessage =
    | { role: 'user'; content: ContentPart[] }
    | { role: 'developer'; content: { type: 'input_text'; text: string }[] }

export type Question =
    | { type: 'predicate'; name: string; instructions: string }
    | { type: 'choice'; name: string; instructions: string; choices: { value: string; description?: string }[] }
    | { type: 'score'; name: string; instructions: string; levels: { label: string; description: string }[] }

const Probability = z.object({ value: z.union([z.string(), z.number()]), label: z.string().optional(), probability: z.number() })

export const Answer = z.discriminatedUnion('type', [
    z.object({ type: z.literal('predicate'), name: z.string(), probability: z.number() }),
    z.object({ type: z.literal('choice'), name: z.string(), choice: z.string(), probabilities: z.array(Probability), confidence: z.number() }),
    z.object({ type: z.literal('score'), name: z.string(), score: z.number(), probabilities: z.array(Probability), confidence: z.number() }),
    z.object({ type: z.literal('refusal'), name: z.string() })
])
export type Answer = z.infer<typeof Answer>

const Response = z.object({
    answers: z.array(Answer),
    usage: z
        .object({
            input_tokens: z.number(),
            input_tokens_details: z.object({ cached_tokens: z.number().optional(), cache_write_tokens: z.number().optional() }).partial().optional()
        })
        .optional()
})
export type DecisionsResponse = z.infer<typeof Response>

export async function decide(
    input: string | InputMessage[],
    questions: Question[],
    opts: { apiKey?: string; retries?: number; timeoutMs?: number } = {}
): Promise<DecisionsResponse> {
    if (questions.length === 0 || questions.length > MAX_QUESTIONS) throw new Error(`1 to ${MAX_QUESTIONS} questions per request, got ${questions.length}`)
    const apiKey = opts.apiKey ?? Bun.env.OPENAI_API_KEY
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set')
    const body = JSON.stringify({ model: DECISIONS_MODEL, input, questions })
    let lastError: unknown
    for (let attempt = 0; attempt <= (opts.retries ?? 3); attempt++) {
        if (attempt) await Bun.sleep(1000 * 2 ** attempt)
        const res = await fetch('https://api.openai.com/v1/decisions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body,
            // A stalled connection must not hang a conversation: give up and retry.
            signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000)
        }).catch((e) => e as Error)
        if (res instanceof Error) {
            lastError = res
            continue
        }
        if (res.status === 429 || res.status >= 500) {
            lastError = new Error(`decisions ${res.status}`)
            continue
        }
        if (!res.ok) throw new Error(`decisions ${res.status}: ${await res.text()}`)
        return Response.parse(await res.json())
    }
    throw lastError
}

export const answerNamed = (r: DecisionsResponse, name: string) => r.answers.find((a) => a.name === name)
