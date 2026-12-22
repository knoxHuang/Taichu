import type { StudioAsset, StudioInput, StudioJob, StudioState } from '../shared/studio.ts'
import type { operation, Operation } from './defineOperation.ts'

// Only reviewed, bounded computations. The host passes neither paths nor tickets.
export type Pack = {
  valid(input: unknown): boolean
  // Optional exact size in UTF-8 bytes, to reject an oversized result before running.
  bytes?(input: unknown): number
  run(input: unknown, signal: AbortSignal): Promise<string>
  verify(input: unknown, output: string): boolean
}

export type Bundle = {
  id: string
  manifest: string
  review?: import('./publicTools.ts').StudioReview
  load?: () => Promise<Pack>
  studio?: () => Promise<StudioPack>
}

// Only trusted built-in studios receive these host functions. Never passed to a pure record worker.
export type StudioIO = {
  signal: AbortSignal
  id: string
  dir: string
  input?: string
  source: (id: string) => Promise<string>
  put: (
    file: string,
    meta: Omit<StudioAsset, 'id' | 'bytes' | 'sha' | 'created'>,
  ) => Promise<string>
  progress: (percent: number, detail: string, external?: string) => void
  recheck: () => void
  checkLocalVideo?: (port: number) => Promise<string>
  // ask and consult bind the whole attempt (including steps) to its queued model.
  // A model change invalidates results even if the pack catches the call's error.
  ask: (prompt: string) => Promise<string>
  // Restricted to the reviewed task. These operations never enter the public catalog.
  consult?: (
    system: string,
    prompt: string,
    declare: (define: typeof operation) => Operation[],
  ) => Promise<string>
  checkpoint?: (output: unknown) => void
  step?: (method: string, task: StudioTask) => Promise<StudioJob>
  read?: () => StudioState
}
export type JobOutput = Pick<StudioJob, 'media' | 'sidecar' | 'output' | 'detail'>
export type StudioPlan =
  | { project: unknown; accepted?: string; sources?: string[] }
  // A short, immutable observation or author decision, independent of the document revision.
  | { append: { target: string; label: string; output: unknown; sources: string[] } }
  | {
      task: {
        target: string
        label: string
        signature: string
        provider: string // Attribution only. Never used to infer permissions or model identity.
        recipe?: StudioJob['recipe']
        retryOf?: string
        resource?: string
        restore?: string
        matches?: (state: StudioState) => boolean
        run: (io: StudioIO) => Promise<JobOutput>
      }
    }
export type StudioTask = Extract<StudioPlan, { task: unknown }>['task']
// The host offers this only when the build review opts in to first save.
export type StudioCreation =
  | { question: string }
  | { project: unknown; summary: string; next?: Pick<StudioInput, 'method' | 'args'> }

export type StudioPack = {
  create?: (
    text: string,
    context: {
      previous?: string
      remote?: boolean
      services?: Record<string, string>
      ask: (system: string, prompt: string) => Promise<string>
    },
  ) => StudioCreation | Promise<StudioCreation>
  title?: (project: unknown) => string
  delivery?: (
    selection: unknown,
    state: StudioState,
    version: (id: number) => unknown,
  ) => import('../shared/studio.ts').DeliveryGroup[]
  reviewKeys?: (project: unknown) => Record<string, string>
  services?: () => Record<string, string>
  checkServices?: (
    checkLocalVideo: () => Promise<'ready' | 'offline' | 'incompatible' | 'unconfigured'>,
  ) => Promise<Record<string, string>>
  validResult?: (job: StudioJob) => boolean
  parse: (project: unknown, assets: StudioAsset[]) => unknown
  plan: (call: StudioInput, state: StudioState, version?: (id: number) => unknown) => StudioPlan
  tools: (read: () => StudioState, define: typeof operation) => Operation[]
}
