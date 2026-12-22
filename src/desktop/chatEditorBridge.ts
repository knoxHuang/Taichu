import { dialog, ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  autoPreview,
  editorReplyTimeout,
  type ChatRequest,
  type StopChat,
  type EditorResult,
  type EditorBridge,
} from '../shared/protocol.ts'
export function chatEditorBridge(
  win: BrowserWindow,
  x: ChatRequest | StopChat,
  connected: () => boolean,
  trusted: (event: IpcMainEvent) => boolean,
) {
  const finished = new AbortController()
  const live = () => !finished.signal.aborted && connected()
  let approved: string | undefined
  let creation: 'brief' | 'confirmedBrief' | 'proposal' | undefined
  const view: EditorBridge = async (edit) => {
    if (!live() || x.op !== 'chat') return { error: 'CHANGED' }
    if (x.approval === 'chat') return { error: 'DENIED' }
    if (edit.phase === 'creationBrief' || edit.phase === 'create') {
      if (approved || !x.discover || x.editor || edit.target !== x.workspaceId)
        return { error: 'DENIED' }
      if (edit.phase === 'creationBrief') {
        if (creation || edit.text !== x.text) return { error: 'DENIED' }
        creation = 'brief'
        const result = await dispatch(80000)
        if (!live()) return { error: 'CHANGED' }
        if ('approved' in result && result.approved === true) creation = 'confirmedBrief'
        return result
      }
      if (creation !== (edit.confirmedBrief ? 'confirmedBrief' : undefined))
        return { error: 'DENIED' }
      creation = 'proposal'
      const result = await dispatch(80000)
      return live() ? result : { error: 'CHANGED' }
    }
    if (edit.target !== x.editor?.target) return { error: 'CHANGED' }
    if (edit.phase === 'review') {
      if (approved) return { error: 'DENIED' }
      if (x.editor.kind === 'studio') {
        // Only the reversible local draft uses the workbench's inline decision.
        // Desktop still owns the nonce and only accepts this exact change once.
        const result = await dispatch(80000)
        if (!live()) return { error: 'CHANGED' }
        if ('error' in result) return result
        if (!('approved' in result) || result.approved !== true) return { error: 'DENIED' }
      } else if (!autoPreview(x.approval ?? 'ask')) {
        const decision = await dialog.showMessageBox(win, {
          type: 'question',
          message: x.picks?.includes('/tools')
            ? '应用 Agent 提议的预览调整？'
            : '应用本次画布调整？',
          detail: [
            edit.summary,
            '只更改当前预览，可撤销。不会写入原文件。',
            '本轮请求：' + x.text.slice(0, 300),
          ].join('\n'),
          buttons: ['取消', '应用预览'],
          defaultId: 0,
          cancelId: 0,
          signal: finished.signal,
        })
        if (!live() || decision.response !== 1) return { error: 'DENIED' }
      }
      approved = JSON.stringify(edit.change)
      return { approved: true }
    }
    if (edit.phase === 'apply') {
      if (!approved || approved !== JSON.stringify(edit.change)) return { error: 'DENIED' }
      approved = undefined
    }
    return dispatch(editorReplyTimeout)

    function dispatch(timeout: number) {
      return new Promise<EditorResult>((resolve) => {
        const nonce = randomUUID()
        const stop = () => {
          if (!win.isDestroyed()) win.webContents.send('chat-editor-expired', nonce)
          finish({ error: 'UNKNOWN' })
        }
        function finish(result: EditorResult) {
          clearTimeout(timer)
          finished.signal.removeEventListener('abort', stop)
          ipcMain.off('chat-editor-reply', receive)
          resolve(result)
        }
        function receive(peer: IpcMainEvent, id: string, result: EditorResult) {
          if (id === nonce && trusted(peer)) finish(live() ? result : { error: 'CHANGED' })
        }
        const timer = setTimeout(stop, timeout)
        finished.signal.addEventListener('abort', stop, { once: true })
        ipcMain.on('chat-editor-reply', receive)
        win.webContents.send('chat-editor', x.id, nonce, edit)
      })
    }
  }

  return { view, finished, live }
}
