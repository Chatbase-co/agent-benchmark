// When a chat opens on a menu of topics, pick the one a visitor would, given
// what they're about to ask. Same for every vendor; the model only chooses.
import { answerNamed, decide } from '../judge/decisions.ts'

export type Intent = { lane: string; firstMessage: string }

/** Index of the best topic for the visitor's first message (0 if unsure or no API key). */
export async function pickTopic(labels: string[], intent: Intent | undefined): Promise<number> {
    if (!intent || labels.length < 2 || !Bun.env.OPENAI_API_KEY) return 0
    const r = await decide(`A visitor to a website chat is about to send: "${intent.firstMessage}"`, [
        {
            type: 'choice',
            name: 'topic',
            instructions: 'The chat first shows these topics. Which one would this visitor click to get their question answered?',
            choices: labels.map((l, i) => ({ value: String(i), description: l.slice(0, 200) }))
        }
    ]).catch(() => null)
    const a = r ? answerNamed(r, 'topic') : undefined
    return a?.type === 'choice' ? Number(a.choice) : 0
}
