import { useState } from 'react'
import {
  Asterisk,
  Check,
  CodeXml,
  Download,
  ScanLine,
  Sparkles,
  SquareTerminal,
  Pi,
  ExternalLink,
} from 'lucide-react'
import type { DesktopState } from '../../desktop/bridge.ts'
import {
  agentNames,
  compatible,
  inferenceLabel,
  modelSource,
  type AgentId,
  type ModelAction,
  type Runner,
} from '../../shared/models.ts'

const glyphs = {
  pi: Pi,
  codex: SquareTerminal,
  claude: Asterisk,
  opencode: CodeXml,
  gemini: Sparkles,
}
const description = {
  pi: '支持本地模型、Magpie 和兼容服务。',
  codex: '使用 Magpie 中的 codex/ 模型，仅支持文本对话。',
  claude: 'Anthropic 的编程助手',
  gemini: 'Google 的终端编程助手',
  opencode: '支持多种模型服务的开源编程助手',
}

export function Agents({
  state,
  busy,
  lock,
  models,
}: {
  state: DesktopState
  busy: boolean
  lock: (value: boolean) => void
  models: () => void
}) {
  const s = state.snapshot
  const { agents = [], runner, entries = [], active } = state.models ?? {}
  const [message, tell] = useState('')
  const [failed, setFailed] = useState(false)
  const [pick, setPick] = useState<Runner>()
  const [scanning, scan] = useState(false)
  async function run(action: ModelAction, success: string) {
    if (busy) return
    lock(true)
    tell('')
    scan(action.op === 'scan')
    try {
      const result = await window.taichu.model(action)
      setFailed(!!result.error)
      tell(result.error || success)
      if (!result.error) setPick(undefined)
    } catch {
      setFailed(true)
      tell('操作失败，请重试。')
    } finally {
      lock(false)
      scan(false)
    }
  }
  function group(installed: boolean) {
    const rows = agents
      .filter((a) => a.installed === installed)
      .sort((a, b) => Number(!!a.issue) - Number(!!b.issue))
    if (!rows.length) return null
    return (
      <>
        <h3 className="modelHeading">
          {installed ? '已安装' : '可安装'} <small>{rows.length}</small>
        </h3>
        <section className="block modelGroup">
          {rows.map(({ id, version, issue, count }) => {
            const Icon = glyphs[id]
            const using = !!active && runner === id
            const supported = id === 'pi' || id === 'codex'
            const ready = installed && !issue && supported
            return (
              <div key={id}>
                <div className="line listline agentRow">
                  <span className={'modelGlyph ' + id}>
                    <Icon />
                  </span>
                  <div className="grow">
                    <strong>{agentNames[id]}</strong>{' '}
                    <small>
                      {version}
                      {count && count > 1 ? ' · ' + count + ' 个入口' : ''}
                    </small>
                    <p className={'hint ' + (issue ? 'incompatible' : '')}>
                      {issue || description[id]}
                      {!supported && !installed && (
                        <span className="supportNote">暂不支持调用</span>
                      )}
                    </p>
                  </div>
                  {installed ? (
                    using && ready ? (
                      <span className="using">
                        <Check />
                        使用中
                      </span>
                    ) : ready ? (
                      <button
                        className="outline"
                        disabled={busy}
                        aria-expanded={pick === id}
                        onClick={() => setPick(pick === id ? undefined : id)}
                      >
                        选择模型
                      </button>
                    ) : supported ? (
                      <button className="outline" disabled={busy} onClick={() => download(id)}>
                        安装说明
                        <ExternalLink />
                      </button>
                    ) : (
                      <small>待接入</small>
                    )
                  ) : (
                    <button
                      disabled={busy}
                      className="outline"
                      aria-label={'下载 ' + agentNames[id]}
                      onClick={() => download(id)}
                    >
                      <Download />
                      {supported ? '安装说明' : '下载'}
                      <ExternalLink />
                    </button>
                  )}
                </div>
                {id === 'pi' && !ready && (
                  <p className="hint installPath">
                    请将 Pi 1.10.0 安装在 ~/.taichu/local-ai/pi。单独安装终端命令无法启用。
                  </p>
                )}
                {ready && pick === id && (
                  <div className="choices">
                    {entries
                      .filter((e) => compatible(id, e))
                      .map((m) => (
                        <button
                          key={m.id}
                          disabled={busy || (!!state.snapshot && !state.online)}
                          onClick={() =>
                            run(
                              { op: 'use', id: m.id, agent: id, temporary: !state.snapshot },
                              '已切换到 ' + agentNames[id] + ' · ' + m.name,
                            )
                          }
                        >
                          <span className="grow cut">{m.name}</span>
                          <small>
                            {modelSource(m)} · {inferenceLabel(m)}
                            {!state.snapshot ? ' · 试用' : ''}
                          </small>
                        </button>
                      ))}
                    {!entries.some((e) => compatible(id, e)) && (
                      <p className="hint">
                        {id === 'codex' ? '请先连接 Magpie 并添加 codex/ 模型。' : '请先添加模型。'}
                      </p>
                    )}
                    <button onClick={models} disabled={busy}>
                      管理模型
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </section>
      </>
    )
  }
  function download(id: AgentId) {
    void run({ op: 'download', agent: id }, '请按官方说明安装，完成后点击「重新扫描」。')
  }
  return (
    <section className="settingsPage modelPage">
      <div className="line pageTitle">
        <h1 className="grow">Agent</h1>
        <button
          className="outline"
          disabled={busy}
          onClick={() => run({ op: 'scan' }, '扫描完成。')}
        >
          <ScanLine />
          {scanning ? '扫描中…' : '重新扫描'}
        </button>
      </div>
      <p className="hint">选择负责对话的 Agent。切换时会保留草稿并开始新对话。</p>
      {message && (
        <p role={failed ? 'alert' : 'status'} className="modelNotice">
          {message}
        </p>
      )}
      {!state.snapshot && <p className="hint">选择模型将开启临时对话，退出后清除。</p>}
      {s?.library && (
        <section className="block">
          <label className="line">
            <input
              type="checkbox"
              checked={s.library.tools}
              disabled={busy || !state.online}
              onChange={async (e) => {
                lock(true)
                try {
                  const r = await window.taichu.library({
                    op: 'library',
                    epoch: s.epoch,
                    workspaceId: s.workspaceId,
                    version: s.library!.version,
                    action: { type: 'tools', enable: e.target.checked },
                  })
                  setFailed(!!r.error)
                  tell(r.error || '已更新当前工作区的工具授权。')
                } finally {
                  lock(false)
                }
              }}
            />
            允许 Agent 使用已启用的组合文本工具
          </label>
          <p className="hint">
            仅当前工作区。选择 /tools 后，本机模型可计算结果，不会发布或修改文件。
          </p>
        </section>
      )}
      {group(true)}
      {group(false)}
      <p className="hint downloadHint">安装说明和官网会在浏览器中打开。安装后请重新扫描。</p>
    </section>
  )
}
