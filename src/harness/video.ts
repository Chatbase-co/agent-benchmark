// Playwright records WebM; the run folder keeps MP4.
import { $ } from 'bun'

export async function toMp4(webm: string, mp4: string): Promise<void> {
    await $`ffmpeg -y -loglevel error -i ${webm} -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${mp4}`.quiet()
}
