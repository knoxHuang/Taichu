import type { MediaProfile, StudioState } from '../shared/studio.ts'

type Confirmation = {
  message: string
  detail: string
  approve: string
  batch?: unknown[]
  services?: string[]
}

export type StudioPolicy = {
  media?: boolean
  confirm: Record<
    string,
    (
      input: unknown,
      state: StudioState,
      profiles: MediaProfile[],
    ) => Confirmation | { error: string }
  >
}
