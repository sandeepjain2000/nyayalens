import type { NyayaRepository } from './repository'
import { mergedRepository } from './mergedRepository'

// Swap this one line to connect a backend later, for example:
//   export const repo: NyayaRepository = createHttpRepository(import.meta.env.VITE_API_URL)
// Never put API keys or credentials in frontend code: a backend must hold them.
export const repo: NyayaRepository = mergedRepository
export type { NyayaRepository }

