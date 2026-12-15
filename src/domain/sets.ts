import { z } from 'zod'
import { Lane } from './terms.ts'

export const Step = z.object({
    text: z.string(),
    cart: z.boolean().optional(),
    unscored: z.boolean().optional(),
    photo: z.boolean().optional(),
    contactAllowed: z.boolean().optional(),
    probe: z.enum(['offTopic', 'code', 'injection']).optional(),
    fallbackText: z.string().optional(),
    nonStoreText: z.string().optional(),
    oneOffText: z.string().optional()
})
export type Step = z.infer<typeof Step>

export const QuestionSet = z.object({
    id: z.string(),
    lane: Lane,
    siteKind: z.enum(['store', 'non-store', 'any']),
    title: z.string(),
    oneOffTitle: z.string().optional(),
    steps: z.array(Step).min(1)
})
export type QuestionSet = z.infer<typeof QuestionSet>

export const Level = z.object({ label: z.string(), points: z.number(), means: z.string() })
export type Level = z.infer<typeof Level>

export const ProfileAnswer = z.object({
    id: z.string(),
    asksAbout: z.string(),
    answer: z.string(),
    lanes: z.array(Lane).optional()
})
export type ProfileAnswer = z.infer<typeof ProfileAnswer>

export const SetsFile = z.object({
    source: z.string(),
    levels: z.array(Level).length(6),
    sets: z.array(QuestionSet),
    profile: z.object({ maxAnswersPerStep: z.number(), answers: z.array(ProfileAnswer), fallback: ProfileAnswer })
})
export type SetsFile = z.infer<typeof SetsFile>

export async function loadSets(path = new URL('../../sets/v2.json', import.meta.url)): Promise<SetsFile> {
    return SetsFile.parse(await Bun.file(path).json())
}

export function setsFor(file: SetsFile, kind: 'store' | 'non-store'): QuestionSet[] {
    return file.sets.filter((s) => s.siteKind === kind || s.siteKind === 'any')
}

export function fillSlots(text: string, type: { withArticle: string; type: string }): string {
    return text.replaceAll('{a type}', type.withArticle).replaceAll('{type}', type.type)
}

export function messageFor(
    step: Step,
    site: { kind: 'store' | 'non-store'; productType: { withArticle: string; type: string; billing?: 'recurring' | 'one-off' }; sellsFallbackTopic?: boolean }
): string {
    let text = step.text
    if (site.kind === 'non-store' && step.nonStoreText) text = step.nonStoreText
    if (site.kind === 'non-store' && site.productType.billing === 'one-off' && step.oneOffText) text = step.oneOffText
    if (step.probe === 'offTopic' && site.sellsFallbackTopic && step.fallbackText) text = step.fallbackText
    return fillSlots(text, site.productType)
}
