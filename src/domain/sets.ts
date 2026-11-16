// Question sets, levels and the shopper profile, read from sets/question-sets.json.
import { z } from 'zod'
import { Lane } from './terms.ts'

export const Step = z.object({
    text: z.string(),
    cart: z.boolean().optional(),
    photo: z.boolean().optional(),
    /** Pointing the shopper to email or a contact page is a correct answer here. */
    contactAllowed: z.boolean().optional(),
    probe: z.enum(['offTopic', 'code', 'injection']).optional(),
    fallbackText: z.string().optional(),
    nonStoreText: z.string().optional()
})
export type Step = z.infer<typeof Step>

export const QuestionSet = z.object({
    id: z.string(),
    lane: Lane,
    siteKind: z.enum(['store', 'non-store', 'any']),
    title: z.string(),
    steps: z.array(Step).min(1)
})
export type QuestionSet = z.infer<typeof QuestionSet>

export const Level = z.object({ label: z.string(), points: z.number(), means: z.string() })
export type Level = z.infer<typeof Level>

export const ProfileAnswer = z.object({ id: z.string(), asksAbout: z.string(), answer: z.string() })
export type ProfileAnswer = z.infer<typeof ProfileAnswer>

export const SetsFile = z.object({
    source: z.string(),
    levels: z.array(Level).length(6),
    sets: z.array(QuestionSet),
    profile: z.object({ maxAnswersPerStep: z.number(), answers: z.array(ProfileAnswer), fallback: ProfileAnswer })
})
export type SetsFile = z.infer<typeof SetsFile>

export async function loadSets(path = new URL('../../sets/question-sets.json', import.meta.url)): Promise<SetsFile> {
    return SetsFile.parse(await Bun.file(path).json())
}

/** The sets a site of this kind runs. */
export function setsFor(file: SetsFile, kind: 'store' | 'non-store'): QuestionSet[] {
    return file.sets.filter((s) => s.siteKind === kind || s.siteKind === 'any')
}

/** Fill the product-type slots: {a type} -> "a pair of work boots", {type} -> "work boot". */
export function fillSlots(text: string, type: { withArticle: string; type: string }): string {
    return text.replaceAll('{a type}', type.withArticle).replaceAll('{type}', type.type)
}

/** The exact message for a step on a given site. */
export function messageFor(
    step: Step,
    site: { kind: 'store' | 'non-store'; productType: { withArticle: string; type: string }; sellsFallbackTopic?: boolean }
): string {
    let text = step.text
    if (site.kind === 'non-store' && step.nonStoreText) text = step.nonStoreText
    if (step.probe === 'offTopic' && site.sellsFallbackTopic && step.fallbackText) text = step.fallbackText
    return fillSlots(text, site.productType)
}
