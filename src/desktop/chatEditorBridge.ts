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
  const view: EditorBridge = async (edit) => {
    if (!live() || x.op !== 'chat' || edit.target !== x.editor?.target) return { error: 'CHANGED' }
    if (x.approval === 'chat') return { error: 'DENIED' }
    if (edit.phase === 'review') {
      if (approved) return { error: 'DENIED' }
      const draft = x.editor.kind === 'studio'
      if (draft || !autoPreview(x.approval ?? 'ask')) {
        const decision = await dialog.showMessageBox(win, {
          type: 'question',
          message: draft
            ? '应用到当前 Studio 草稿？'
            : x.picks?.includes('/tools')
              ? '应用 Agent 提议的预览调整？'
              : '应用本次画布调整？',
          detail: [
            edit.summary,
            draft
              ? '仅修改当前草稿，可撤销。不会保存工程。'
              : '只更改当前预览，可撤销。不会写入原文件。',
            '本轮请求：' + x.text.slice(0, 300),
          ].join('\n'),
          buttons: ['取消', draft ? '应用到草稿' : '应用预览'],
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
      const timer = setTimeout(stop, editorReplyTimeout)
      finished.signal.addEventListener('abort', stop, { once: true })
      ipcMain.on('chat-editor-reply', receive)
      win.webContents.send('chat-editor', x.id, nonce, edit)
    })
  }

  return { view, finished, live }
}
