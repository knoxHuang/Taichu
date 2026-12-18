import { useState, useLayoutEffect } from 'react'
import { FileText, Circle } from 'lucide-react'
import type { ContextUsage } from '../../shared/protocol.ts'
import { ComposerBar } from '../ui/ComposerBar.tsx'
import type { ModelControls } from '../ui/ComposerModels.tsx'
import { ContextSummary, contextWindow } from '../ui/ContextWindow.tsx'
import { useComposerMenu } from '../ui/useComposerMenu.ts'
import { useInputHistory } from '../ui/useInputHistory.ts'

type Props = {
  connection?: ModelControls
  value: string
  set: (value: string) => void
  send: () => void
  stop?: () => void
  history?: string[]
  usage?: ContextUsage
  details: string
}

export function PackComposer({
  connection,
  value,
  set,
  send,
  stop,
  history,
  usage,
  details,
}: Props) {
  const state = connection?.state
  const s = state?.snapshot
  const plan = !history
  const label = plan ? '需求描述' : '助手消息'
  const max = plan ? 1000 : 2000
  const ready = !!(state?.online && s?.nativeTools && !s.agent?.remote)
  const busy = !!(plan && stop)
  const controls = useComposerMenu(busy)
  const { root, field, popup, files, run } = controls
  const [error, warn] = useState('')
  const browse = useInputHistory(value, set, () => history ?? [])
  const info = { label, rule: plan ? '生成方案' : '文字回复', details }
  const blocked = ready
    ? undefined
    : {
        rule: !state ? '独立预览' : '需要本机模型',
        details: !state ? '独立预览不连接模型。' : '请选择直连本机的 Pi 模型。',
      }
  const meter = contextWindow({
    reading: usage,
    agent: s?.agent?.name,
    modelLimit: state?.models?.active ? state.models.contextWindow : undefined,
    pending: !!stop,
    hasHistory: !!history?.length || !!usage,
    blocked,
  })
  const canSend = ready && !busy && !!value.trim()
  useLayoutEffect(() => {
    if (!stop && document.activeElement === root.current?.querySelector('.send'))
      field.current?.focus()
  }, [!!stop])

  async function insert(file: File) {
    const input = field.current
    if (!input) return
    try {
      if (file.size > 8192 || !/\.(txt|md|csv|json|srt)$/i.test(file.name))
        return warn('请选择不超过 8 KB 的文本文件。')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (input !== field.current || input.readOnly) return
      const draft = [input.value, text].filter(Boolean).join('\n')
      if (draft.length > max) return warn('插入后会超过 ' + max + ' 字，请缩短文本。')
      set(draft)
      warn('')
      input.focus()
    } catch {
      warn('无法读取文件，请检查 UTF-8 编码。')
    }
  }
  return (
    <div className="entry packComposer" ref={root}>
      {error && <small role="alert">{error}</small>}
      <div className="composeBlock">
        <ComposerBar
          controls={controls}
          connection={connection}
          localOnly
          info={info}
          meter={meter}
          busy={busy}
          locked={!!stop || !!connection?.busy}
          add={() => popup.show('files')}
          canSend={canSend}
          sendLabel={plan ? '生成方案' : '发送给助手'}
          send={send}
          stop={stop}
        >
          <textarea
            ref={field}
            aria-label={label}
            rows={1}
            value={value}
            readOnly={busy}
            maxLength={max}
            placeholder={
              plan
                ? '例如，我想管理团队任务，按负责人搜索、按进度筛选。'
                : stop
                  ? '继续输入，回车排队…'
                  : '输入消息…'
            }
            onChange={(e) => {
              warn('')
              set(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (popup.active && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
                e.preventDefault()
                root.current?.querySelector<HTMLButtonElement>('.popup button:enabled')?.focus()
                return
              }
              browse(e)
              if (e.key === 'Escape' && stop && !popup.active && !e.repeat) {
                e.preventDefault()
                stop()
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (canSend && !e.repeat) send()
              }
            }}
          />
        </ComposerBar>
        <input
          hidden
          type="file"
          ref={files}
          accept=".txt,.md,.csv,.json,.srt"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void insert(file)
          }}
        />
        {popup.value === 'files' && (
          <div {...popup.props} className="popup packAdd" role="group" aria-label="添加菜单">
            <button onClick={() => run(() => files.current?.click())}>
              <FileText />
              插入文本文件
            </button>
            <small>内容会加入输入框，可编辑后再发送。</small>
            <button onClick={() => popup.show('context')}>
              <Circle />
              查看本轮上下文
            </button>
          </div>
        )}
        {popup.value === 'context' && (
          <div
            {...popup.props}
            className="popup shortcutInfo contextPanel"
            role="group"
            aria-label="本轮上下文"
          >
            <ContextSummary meter={meter} />
            <hr />
            <small>{details}</small>
          </div>
        )}
      </div>
      {state && !ready && (
        <small className="packHint">请选择直连本机的 Pi 模型{plan ? '，或使用手动模板' : ''}</small>
      )}
    </div>
  )
}
