import type { MediaProfile, StudioState } from '../shared/studio.ts'

type Confirmation = {
  message: string
  detail: string
  approve: string
  batch?: unknown[]
  services?: string[]
  automatic?: 'preview' | 'local'
}

export type StudioPolicy = {
  media?: boolean
  // Reviewed packs distinguish text-only requests from work on a project.
  conversation?: (
    method: string,
    args: unknown,
  ) => 'text' | 'project' | 'candidate' | 'automatic' | undefined
  confirm: Record<
    string,
    (
      input: unknown,
      state: StudioState,
      profiles: MediaProfile[],
    ) => Confirmation | { error: string }
  >
}
