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
  pi: '通过太初连接本地模型、Magpie 和兼容服务。',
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
    const rows = agents.filter((a) => a.installed === installed)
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
            const ready = installed && !issue && (id === 'pi' || id === 'codex')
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
                    </p>
                  </div>
                  {installed ? (
                    using ? (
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
                    ) : (
                      <small>{id === 'pi' || id === 'codex' ? '不可用' : '待接入'}</small>
                    )
                  ) : (
                    <button
                      disabled={busy}
                      className="outline"
                      aria-label={'下载 ' + agentNames[id]}
                      onClick={() => download(id)}
                    >
                      <Download />
                      下载
                      <ExternalLink />
                    </button>
                  )}
                </div>
                {ready && pick === id && (
                  <div className="choices">
                    {entries
                      .filter((e) => compatible(id, e))
                      .map((m) => (
                        <button
                          key={m.id}
                          disabled={busy || !state.online || !state.snapshot}
                          onClick={() =>
                            run(
                              { op: 'use', id: m.id, agent: id },
                              '已切换到 ' + agentNames[id] + ' · ' + m.name,
                            )
                          }
                        >
                          <span className="grow cut">{m.name}</span>
                          <small>
                            {m.provider}
                            {m.remote ? ' · 远程' : ''}
                          </small>
                        </button>
                      ))}
                    {!entries.some((e) => compatible(id, e)) && (
                      <p className="hint">
                        {id === 'codex' ? '请先连接 Magpie 并添加 codex/ 模型。' : '请先添加模型。'}
                      </p>
                    )}
                    <button onClick={models}>管理模型</button>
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
      {!state.snapshot && <p>打开工作区后可切换 Agent。</p>}
      {group(true)}
      {group(false)}
      <p className="hint downloadHint">
        下载将打开官方网站。只有已接入太初且通过兼容检查的 Agent 才能使用。
      </p>
    </section>
  )
}
