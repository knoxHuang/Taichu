import { FolderOpen, History, Monitor, Puzzle, Cpu } from 'lucide-react'
import type { DesktopState } from '../../desktop/bridge.ts'
import type { useInstructions } from './useInstructions.ts'
import { inferenceLabel } from '../../shared/models.ts'
import { nameOf } from '../workspace.ts'

export function GeneralPage({
  focusProject,
  state,
  busy,
  manage,
  models,
  records,
  instructions,
  saveInstructions,
}: {
  focusProject: boolean
  state: DesktopState
  busy: boolean
  manage: () => void
  models: () => void
  records: () => void
  instructions: ReturnType<typeof useInstructions>
  saveInstructions: (level: 'personal' | 'project') => void
}) {
  const s = state.snapshot
  const name = s ? nameOf(s) : ''
  const providers = [...(s?.studios ?? []), ...(s?.extensions ?? [])]
  return (
    <section className="settingsPage generalPage">
      <h1>通用</h1>
      <section className="block">
        <h3>工作区</h3>
        <div className="settingLine">
          <FolderOpen />
          <div className="grow">
            <b>{state.temporary ? '临时对话' : name || '尚未打开工作区'}</b>
            <p>{state.temporary ? '退出时清除临时会话' : (s?.directory ?? '从首页选择工作区')}</p>
          </div>
          {s && !state.temporary && (
            <button className="outline" onClick={records}>
              <History />
              工作区记录
            </button>
          )}
        </div>
        {s && (
          <div className="settingLine">
            <Monitor />
            <span className="grow">{state.online ? 'Core 已连接' : '正在重连'}</span>
            <small>修订 {s.revision}</small>
          </div>
        )}
        <div className="settingLine">
          <Puzzle />
          <span className="grow">
            {providers.filter((p) => p.enabled).length +
              (s?.library?.entries.filter((p) => p.enabled).length ?? 0)}{' '}
            项能力已启用
          </span>
          <button className="outline" onClick={manage}>
            能力管理器
          </button>
        </div>
      </section>
      <section className="block">
        <h3>对话偏好</h3>
        {state.personalization ? (
          <PreferenceField
            id="personalization"
            label="个性化"
            scope="所有工作区和临时对话"
            placeholder="例如，用中文回答，先给结论，再说明细节。"
            value={instructions.personal}
            busy={busy}
            save={() => saveInstructions('personal')}
          />
        ) : (
          <p role="alert">无法读取本机个性化设置。已保留原文件，当前不会发送个性化内容。</p>
        )}
        {s && !state.temporary ? (
          <PreferenceField
            id="workspaceInstructions"
            autoFocus={focusProject}
            label="项目偏好"
            scope={'仅当前工作区 · ' + name}
            placeholder="例如，面向青少年观众，台词简短，场景描写突出画面感。"
            value={instructions.project}
            busy={busy}
            offline={!state.online}
            save={() => saveInstructions('project')}
          />
        ) : (
          <p>选择工作区后，可以为该项目单独设置偏好。</p>
        )}
        <p>启用并保存后，普通对话会将偏好发送给当前模型。项目偏好优先于个性化。</p>
      </section>
      <section className="block">
        <h3>AI 对话</h3>
        <div className="settingLine">
          <Cpu />
          <div className="grow">
            <b>{s?.agent?.model ?? '未配置模型'}</b>
            <p>
              {s?.agent
                ? [
                    s.agent.name,
                    'RPC',
                    inferenceLabel(
                      state.models?.entries.find((m) => m.id === state.models?.active),
                      s.agent.remote,
                    ),
                  ].join(' · ')
                : '可离线写草稿、查阅已有对话。'}
            </p>
          </div>
          <button className="outline" onClick={models}>
            管理模型
          </button>
        </div>
        <p>
          每次最多引用同一会话的最近 6 轮问答。
          {s && !state.temporary && '已完成的对话和文件名保存在工作区。'}
          草稿仅在本次运行中保留。
        </p>
      </section>
    </section>
  )
}

function PreferenceField({
  id,
  autoFocus,
  label,
  scope,
  placeholder,
  value,
  busy,
  offline,
  save,
}: {
  id: string
  autoFocus?: boolean
  label: string
  scope: string
  placeholder: string
  value: ReturnType<typeof useInstructions>['project']
  busy: boolean
  offline?: boolean
  save: () => void
}) {
  const { text, enabled, edit, saved, draft, conflict, reset, revision } = value
  const empty = !text.trim()
  const disabled = busy || offline || conflict || !draft || (!saved && empty)
  return (
    <div className="instructions">
      <label htmlFor={id}>
        {label}{' '}
        <small className="cut" title={scope}>
          {scope}
        </small>
      </label>
      <textarea
        id={id}
        autoFocus={autoFocus}
        aria-label={label}
        rows={3}
        maxLength={4000}
        value={text}
        placeholder={placeholder}
        readOnly={busy}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (
            !e.nativeEvent.isComposing &&
            (e.ctrlKey || e.metaKey) &&
            e.key.toLowerCase() === 's'
          ) {
            e.preventDefault()
            if (!disabled) save()
          }
        }}
      />
      {conflict && (
        <div className="conflict" role="alert">
          其他入口已更新{label}。<pre>{saved || '（空）'}</pre>
          <div className="line">
            <button onClick={reset}>采用新版本</button>
            <button className="outline" onClick={() => edit(text, enabled, revision)}>
              保留我的输入，继续编辑
            </button>
          </div>
        </div>
      )}
      <div className="line">
        <label>
          <input
            type="checkbox"
            checked={!empty && enabled}
            disabled={busy || empty}
            onChange={(e) => edit(text, e.target.checked)}
          />
          启用{label}
        </label>
        <div className="grow" />
        {draft && (
          <button disabled={busy} onClick={reset} aria-label={'取消编辑' + label}>
            取消
          </button>
        )}
        <button
          className="primary"
          aria-label={(saved && empty ? '清空' : '保存') + label}
          onClick={save}
          disabled={disabled}
        >
          {saved && empty ? '清空' : '保存'}
        </button>
      </div>
    </div>
  )
}
