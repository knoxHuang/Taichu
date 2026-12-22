const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron')
const desktop: import('./bridge.ts').Desktop = {
  library: (request, callId) => ipcRenderer.invoke('library', request, callId),
  stopLibrary: (callId) => ipcRenderer.send('stop-library', callId),
  setApproval: (version, mode) => ipcRenderer.invoke('approval', version, mode),
  model: (action) => ipcRenderer.invoke('model', action),
  videoModel: (action) => ipcRenderer.invoke('video-model', action),
  configureMedia: (draft) => ipcRenderer.invoke('configure-media', draft),
  chat: async (target, request, stream, view, creationProgress) => {
    const listener = (_: unknown, id: string, delta: string) => {
      if (id === request.id) stream?.(delta)
    }
    const progress = (_: unknown, id: string, phase: import('../shared/protocol.ts').StudioCreationProgress) => {
      if (id === request.id) creationProgress?.(phase)
    }
    const active = new Set<string>()
    const expire = (_: unknown, nonce: string) => {
      active.delete(nonce)
    }
    const editor = async (
      _: unknown,
      id: string,
      nonce: string,
      query: import('../shared/protocol.ts').EditorRequest,
    ) => {
      if (!view || request.id !== id) return
      let reply: import('../shared/protocol.ts').EditorResult = { error: 'UNKNOWN' }
      active.add(nonce)
      try {
        reply = await view(query, () => active.has(nonce))
      } finally {
        if (active.delete(nonce)) ipcRenderer.send('chat-editor-reply', nonce, reply)
      }
    }
    if (view) ipcRenderer.on('chat-editor', editor).on('chat-editor-expired', expire)
    if (stream) ipcRenderer.on('chat-delta', listener)
    if (creationProgress) ipcRenderer.on('chat-creation-progress', progress)
    try {
      return await ipcRenderer.invoke('chat', target, request)
    } finally {
      ipcRenderer.removeListener('chat-delta', listener)
      ipcRenderer.removeListener('chat-creation-progress', progress)
      active.clear()
      ipcRenderer.removeListener('chat-editor', editor)
      ipcRenderer.removeListener('chat-editor-expired', expire)
    }
  },
  studio: (scope, call, read) => ipcRenderer.invoke('studio', scope, call, read),
  extension: (data) => ipcRenderer.invoke('extension', data),
  choose: (target) => ipcRenderer.invoke('choose', target),
  savePersonalization: (text, enabled) => ipcRenderer.invoke('save-personalization', text, enabled),
  save: (target, id, base, text, useInChat) =>
    ipcRenderer.invoke('save', target, id, base, text, useInChat),
  changeThread: (target, change) => ipcRenderer.invoke('thread', target, change),
  refresh: () => ipcRenderer.invoke('refresh'),
  dirty: (value: boolean) => ipcRenderer.send('dirty', value),
  listen: (fn) => {
    const listener = (_: unknown, v: import('./bridge.ts').DesktopState) => fn(v)
    ipcRenderer.on('state', listener)
    return () => ipcRenderer.removeListener('state', listener)
  },
}
contextBridge.exposeInMainWorld('taichu', desktop)
