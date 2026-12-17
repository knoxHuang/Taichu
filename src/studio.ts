// Public, browser-safe Studio surface. Runtime services are provided to a task or view.
export type { StudioIO, StudioPack, StudioPlan, StudioTask, JobOutput } from './core/pack.ts'
export type { Operation, Outcome } from './core/defineOperation.ts'
export type { StudioPolicy } from './desktop/studioPolicy.ts'
export type { StudioProps, StudioView } from './renderer/ui/StudioSlot.tsx'
export * from './shared/studio.ts'
export { fail } from './shared/protocol.ts'
export type { Code, OperationSpec } from './shared/protocol.ts'
