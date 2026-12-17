import type { StudioPolicy } from './studioPolicy.ts'

// Only the reviewed build can associate a native policy with a package.
export const studioPolicies = new Map<string, StudioPolicy>()
