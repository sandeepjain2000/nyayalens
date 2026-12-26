import type { NyayaRepository } from './repository'
import { localRepository } from './localRepository'

// Swap this one line to connect a backend later, for example:
//   export const repo: NyayaRepository = createHttpRepository(import.meta.env.VITE_API_URL)
// Never put API keys or credentials in frontend code: a backend must hold them.
export const repo: NyayaRepository = localRepository
export type { NyayaRepository }
