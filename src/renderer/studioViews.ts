import type { StudioView } from './ui/StudioSlot.tsx'

// The static build emits reviewed view bindings in dist, just like core/bundled.ts.
export const studioViews = new Map<string, StudioView>()
