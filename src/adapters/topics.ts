import { answerNamed, decide } from '../judge/decisions.ts'

export type Intent = { lane: string; firstMessage: string }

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
