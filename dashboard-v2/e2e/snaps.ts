// The snapshot videos are git-ignored, so CI and a fresh clone have none. NO_SNAPS=1 makes a local run act the same.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export const SNAPS = !process.env.NO_SNAPS && existsSync(resolve(process.cwd(), '../dashboard/public/data/snaps'))
