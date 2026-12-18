import { FolderOpen, History, Monitor, Puzzle, Cpu } from 'lucide-react'
import type { DesktopState } from '../../desktop/bridge.ts'
import type { useInstructions } from './useInstructions.ts'
import { inferenceLabel } from '../../shared/models.ts'
import { nameOf } from '../workspace.ts'

export function GeneralPage({
  state,
  busy,
  manage,
  models,
  records,
  instructions,
  saveInstructions,
}: {
  state: DesktopState
  busy: boolean
  manage: () => void
  models: () => void
  records: () => void
  instructions: ReturnType<typeof useInstructions>
  saveInstructions: () => void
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
            能力包管理器
          </button>
        </div>
        {s && !state.temporary && (
          <div className="instructions">
            <label htmlFor="workspaceInstructions">
              工作区指令 <small>可选</small>
            </label>
            <p>填写长期偏好，例如受众、风格或用词。启用后，后续对话会把这些内容发送给当前模型。</p>
            <textarea
              id="workspaceInstructions"
              aria-label="工作区指令"
              rows={3}
              maxLength={4000}
              value={instructions.text}
              placeholder="留空即可直接对话"
              readOnly={busy}
              onChange={(e) => instructions.edit(e.target.value)}
              onKeyDown={(e) => {
                if (
                  !e.nativeEvent.isComposing &&
                  (e.ctrlKey || e.metaKey) &&
                  e.key.toLowerCase() === 's'
                ) {
                  e.preventDefault()
                  saveInstructions()
                }
              }}
            />
            {instructions.conflict && (
              <div className="conflict" role="alert">
                其他入口已更新工作区指令。<pre>{s.goal.text || '（空）'}</pre>
                <div className="line">
                  <button onClick={instructions.reset}>采用新版本</button>
                  <button
                    className="outline"
                    onClick={() =>
                      instructions.edit(instructions.text, instructions.enabled, s.revision)
                    }
                  >
                    保留我的输入，继续编辑
                  </button>
                </div>
              </div>
            )}
            <div className="line">
              <label>
                <input
                  type="checkbox"
                  checked={!!instructions.text.trim() && instructions.enabled}
                  disabled={busy || !instructions.text.trim()}
                  onChange={(e) => instructions.edit(instructions.text, e.target.checked)}
                />
                用于后续对话
              </label>
              <div className="grow" />
              {instructions.draft && (
                <button disabled={busy} onClick={instructions.reset}>
                  取消
                </button>
              )}
              <button
                className="primary"
                onClick={() => saveInstructions()}
                disabled={
                  busy ||
                  !state.online ||
                  instructions.conflict ||
                  !instructions.draft ||
                  (!s.goal.text && !instructions.text.trim())
                }
              >
                {s.goal.text && !instructions.text.trim() ? '清空指令' : '保存指令'}
              </button>
            </div>
          </div>
        )}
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
