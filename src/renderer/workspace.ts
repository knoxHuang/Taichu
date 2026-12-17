import type { Workspace } from '../desktop/bridge.ts'
export function scope(w?: Workspace) {
  return w ? JSON.stringify([w.directory, w.workspaceId]) : 'temporary'
}
export function nameOf(w: Workspace) {
  return w.directory.split('/').pop() || w.directory
}
