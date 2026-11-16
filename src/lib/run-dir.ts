// A run folder: everything one run produces. Never committed (see .gitignore).
//
// runs/<run-id>/
//   run.json                    run details: versions, seed, messages sent per Chatbase site
//   conversations/<id>.json     one per conversation, written as soon as it ends (resumable)
//   screenshots/<id>/step-N.png
//   videos/<id>.mp4
//   judgements/<id>.json        one per conversation and judge
//   results.json                written by bench report
import type { z } from 'zod'

export class RunDir {
    constructor(readonly path: string) {}

    static fresh(root = 'runs'): RunDir {
        const date = new Date().toISOString().slice(0, 10)
        return new RunDir(`${root}/${date}-${Bun.randomUUIDv7().slice(-8)}`)
    }

    file(rel: string) {
        return Bun.file(`${this.path}/${rel}`)
    }

    async write(rel: string, data: unknown) {
        await Bun.write(`${this.path}/${rel}`, `${JSON.stringify(data, null, 2)}\n`)
    }

    async read<T>(rel: string, schema: z.ZodType<T>): Promise<T> {
        return schema.parse(await this.file(rel).json())
    }

    async has(rel: string) {
        return this.file(rel).exists()
    }

    /** Files under a sub-folder matching a glob, e.g. list('conversations', '*.json'). */
    async list(dir: string, pattern = '*.json'): Promise<string[]> {
        const out: string[] = []
        try {
            for await (const f of new Bun.Glob(`${dir}/${pattern}`).scan({ cwd: this.path })) out.push(f)
        } catch {
            // the run folder doesn't exist yet
        }
        return out.sort()
    }
}
