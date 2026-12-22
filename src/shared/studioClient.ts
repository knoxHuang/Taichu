import { request } from './client.ts'
import { fail, type Snapshot } from './protocol.ts'
import type { StudioScope, StudioResponse, StudioCall } from './studio.ts'

export const studioConflict = '工程版本已更新。请重新读取工程，核对当前内容和你的草稿，再保存。'

export function selection(s: Snapshot, id: string, base = 0, projectId?: string): StudioScope {
  const p = s.studios?.find((p) => p.id === id)
  if (!p?.ready || !p.enabled) fail('DISABLED')
  if (projectId !== undefined && !p.projects?.includes(projectId)) fail('MISSING')
  return { id, workspaceId: s.workspaceId, epoch: s.epoch, generation: p.generation, base, projectId }
}
export async function studioRead(directory: string, scope: StudioScope) {
  const { generation, workspaceId, epoch, projectId } = scope
  const response = await request(
    directory,
    { op: 'studioRead', workspaceId, epoch, generation, projectId },
    { summary: true },
  )
  if (!response.studio?.state || response.snapshot.epoch !== epoch) fail('PROTOCOL')
  return response.studio.state
}

// Only the trusted CLI or Desktop passes a native input/output filename.
export async function studioCall(
  s: Snapshot,
  scope: StudioScope,
  call: StudioCall,
  file?: string,
  link?: import('./studio.ts').StudioLink,
): Promise<StudioResponse> {
  const { generation, workspaceId, epoch, base, projectId } = scope
  const p = s.studios?.find((p) => p.id === scope.id && p.generation === generation)
  if (!p?.enabled || !p.ready || s.epoch !== epoch || s.workspaceId !== workspaceId) fail('CHANGED')
  if (projectId !== undefined && !p.projects?.includes(projectId)) fail('MISSING')
  const input = JSON.stringify({
    command: call.command,
    method: call.method,
    args: call.args,
    epoch,
    base,
    projectId,
    file,
    link,
    conversation: call.conversation,
  })
  if (input.length > 900000) fail('INPUT_LIMIT')
  const intent = {
    generation,
    workspaceId,
    action: p.action,
    target: workspaceId,
    command: call.command,
    revision: s.revision,
    input,
  }
  const { ticket } = await request(s.directory, { op: 'authorize', intent }, { summary: true })
  if (!ticket) fail('DENIED')
  const reply = await request(s.directory, { op: 'execute', ticket }, { summary: true })
  if (!reply.studio || reply.snapshot.epoch !== epoch || reply.snapshot.workspaceId !== workspaceId)
    fail('PROTOCOL')
  return reply.studio
}
