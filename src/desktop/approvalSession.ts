import { randomUUID } from 'node:crypto'
import { dialog, type BrowserWindow } from 'electron'
import {
  autoPreview,
  errors,
  validApproval,
  type Approval,
  type ApprovalMode,
  type Snapshot,
} from '../shared/protocol.ts'

// Keep the grant in the main process. A version is a freshness check, never a ticket.
export function approvalSession() {
  const create = (mode: ApprovalMode): Approval => ({ mode, version: randomUUID() })
  let active = create('ask')
  let model: string | undefined
  let selecting = false
  function reset() {
    active = create('ask')
    model = undefined
  }
  function current(snapshot?: Snapshot) {
    if (model !== snapshot?.modelGeneration) {
      active = create(active.mode === 'chat' ? 'chat' : 'ask')
      model = snapshot?.modelGeneration
    }
    return active
  }
  async function select(
    win: BrowserWindow,
    version: string,
    mode: unknown,
    live: () => Snapshot | undefined,
  ) {
    const s = live()
    if (
      !s?.approvalSupported ||
      !validApproval(mode) ||
      current(s).version !== version ||
      selecting
    )
      return { error: errors.CHANGED }
    if (mode === active.mode) return {}
    if (autoPreview(mode) && active.mode !== 'full') {
      selecting = true
      try {
        const full = mode === 'full'
        const choice = await dialog.showMessageBox(win, {
          type: full ? 'warning' : 'question',
          message: full ? '启用完全访问权限？' : '允许太初自动批准低风险操作？',
          detail: [
            '仅限当前工作区的本次连接，所有 AI 对话共用。',
            s.directory,
            '执行时会检查模型能力和工作区权限。允许自动应用可撤销的画布预览和本机导演拟案。',
            full
              ? '还允许本机制作候选，并自动应用导演助手在指定单镜上的文字修改。'
              : '制作候选与改稿仍需确认。',
            '不授予任意文件或网络访问。素材外发、付费、覆盖和发布仍需单独授权。',
          ].join('\n'),
          buttons: ['取消', full ? '启用完全访问' : '允许自动批准'],
          cancelId: 0,
          defaultId: 0,
        })
        if (choice.response !== 1) return { cancelled: true as const }
        const latest = live()
        if (
          !latest?.approvalSupported ||
          current(latest).version !== version ||
          latest.epoch !== s.epoch ||
          latest.workspaceId !== s.workspaceId
        )
          return { error: errors.CHANGED }
      } catch {
        return { error: errors.APPROVAL }
      } finally {
        selecting = false
      }
    }
    active = create(mode)
    return {}
  }
  return { reset, current, select }
}
