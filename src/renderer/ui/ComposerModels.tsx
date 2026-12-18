import { useState } from 'react'
import {
  Bot,
  Search,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  RotateCcw,
  Settings,
} from 'lucide-react'
import type { DesktopState } from '../../desktop/bridge.ts'
import type { useComposerMenu } from './useComposerMenu.ts'
import {
  compatible,
  agentNames,
  inferenceLabel,
  matchesModelQuery,
  modelSource,
  type ModelAction,
} from '../../shared/models.ts'
import { ModelIcon } from '../ui/Icons.tsx'

export type ModelControls = {
  state: DesktopState
  busy: boolean
  models: (locate?: string) => void
  agents: () => void
  selectModel: (action: Extract<ModelAction, { op: 'use' }> | { op: 'check'; id: string }) => void
}

type Props = {
  connection: ModelControls
  controls: ReturnType<typeof useComposerMenu>
  locked: boolean
  localOnly: boolean
}

export function ModelButton({
  connection,
  controls,
  local,
  locked,
  localOnly,
}: Props & { local: boolean }) {
  const { state, models } = connection
  const s = state.snapshot
  const current = state.models?.entries.find((m) => m.id === state.models?.active)
  const location = inferenceLabel(current, s?.agent?.remote)
  const { popup } = controls
  const { active: menu, show: setMenu } = popup
  return s && (localOnly || !state.temporary || s.agent) ? (
    <div className="model">
      <button
        className="engine"
        title={
          [s.agent?.name, current && modelSource(current), s.agent?.model, s.agent && location]
            .filter(Boolean)
            .join(' · ') || '切换模型'
        }
        aria-expanded={menu === 'models'}
        disabled={locked}
        onClick={() => setMenu(menu === 'models' ? null : 'models')}
      >
        <span
          className="light"
          data-state={
            !state.online || state.models?.health === 'offline'
              ? 'offline'
              : s.agent && !local && location !== '本机推理'
                ? 'remote'
                : s.agent
                  ? 'local'
                  : 'unset'
          }
        />
        {s.agent && (
          <small className={local || location === '本机推理' ? '' : 'remoteLabel'}>
            {local ? '本机处理' : location}
          </small>
        )}
        <span className="cut">
          {!state.online
            ? '重新连接中'
            : s.agent
              ? (s.agent.name === 'Codex' ? 'Codex' : 'Pi') +
                ' · ' +
                (current?.provider === 'Magpie' ? 'Magpie · ' : '') +
                s.agent.model
              : '选择模型'}
        </span>
        <ChevronDown />
      </button>
    </div>
  ) : (
    <button onClick={() => models()} disabled={locked}>
      <Cpu />
      选择模型
    </button>
  )
}

export function ModelPicker({ connection, controls, locked, localOnly }: Props) {
  const { state, models, agents, selectModel } = connection
  const { popup, run } = controls
  if (popup.value !== 'models') return null
  return (
    <div {...popup.props} className="popup modelPicker" role="group" aria-label="选择模型">
      <ModelChoices
        state={state}
        localOnly={localOnly}
        disabled={locked || !state.online}
        choose={(action) =>
          run(() => {
            if (action) selectModel(action)
          })
        }
      />
      <hr />
      {(!localOnly || state.snapshot?.nativeTools) &&
        state.models?.health === 'offline' &&
        state.models.active && (
          <button
            onClick={() => run(() => selectModel({ op: 'check', id: state.models!.active! }))}
          >
            <RotateCcw />
            重新连接
          </button>
        )}
      <button onClick={() => run(models)}>
        <Settings />
        管理模型
        <ChevronRight />
      </button>
      <button onClick={() => run(agents)}>
        <Bot />
        管理 Agent
        <ChevronRight />
      </button>
    </div>
  )
}

function ModelChoices({
  state,
  localOnly,
  disabled,
  choose,
}: {
  state: DesktopState
  localOnly: boolean
  disabled: boolean
  choose: (action?: Parameters<ModelControls['selectModel']>[0]) => void
}) {
  const [query, search] = useState('')
  const settings = state.models
  const active = settings?.active
  const runner = state.snapshot?.agent?.name === 'Codex' ? 'codex' : 'pi'
  const choices = (['pi', 'codex'] as const).flatMap((agent) => {
    const installed = settings?.agents.find((a) => a.id === agent)
    if (!installed?.installed || installed.issue) return []
    return (settings?.entries ?? [])
      .filter(
        (m) =>
          compatible(agent, m) &&
          (!localOnly ||
            (agent === 'pi' && (m.provider === 'MLX' || (m.id === 'env' && !m.remote)))),
      )
      .map((item) => ({ agent, item }))
  })
  const priority = (row: (typeof choices)[number]) =>
    row.item.id !== active ? 0 : row.agent === runner ? 1 : 2
  // An exact runner token selects the runner, not the 'pi' inside Magpie
  // or the codex/ prefix of a model available through both runners.
  const tokens = query.trim().toLowerCase().split(/\s+/)
  const byRunner = tokens.find((word) => word === 'pi' || word === 'codex')
  const terms = tokens.filter((word) => word !== byRunner).join(' ')
  const rows = choices
    .filter(
      ({ item, agent }) =>
        (!byRunner || agent === byRunner) &&
        matchesModelQuery(
          terms,
          agentNames[agent],
          item.name,
          item.modelId,
          modelSource(item),
          item.provider,
          inferenceLabel(item),
        ),
    )
    .sort((a, b) => priority(b) - priority(a))
  return (
    <>
      {choices.length > 0 && (
        <label className="shortcutSearch">
          <Search />
          <input
            autoFocus
            type="search"
            value={query}
            aria-label="搜索模型或 Agent"
            placeholder="搜索模型、来源或 Agent"
            onChange={(e) => search(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) {
                e.preventDefault()
                e.currentTarget
                  .closest('.modelPicker')
                  ?.querySelector<HTMLButtonElement>('.modelOptions button:enabled')
                  ?.click()
              }
            }}
          />
        </label>
      )}
      <div className="modelOptions" key={query}>
        {!rows.length && (
          <small>
            {choices.length
              ? '未找到匹配的组合。'
              : localOnly
                ? '请在模型设置中添加本机直连模型。'
                : '请先添加模型并检查 Agent。'}
          </small>
        )}
        {rows.map(({ item, agent }) => {
          const selected = item.id === active && agent === runner
          const same = item.id === active && !selected
          const scope = localOnly
            ? '切换本机模型'
            : !state.snapshot?.agent
              ? '开始对话'
              : agent !== runner
                ? '新对话 · 保留草稿'
                : '沿用本对话'
          const source = modelSource(item)
          return (
            <button
              key={agent + item.id}
              disabled={disabled}
              aria-pressed={selected}
              aria-label={[
                agentNames[agent],
                item.name,
                source,
                inferenceLabel(item),
                selected ? '使用中' : scope,
              ].join(' · ')}
              title={item.modelId + ' · ' + source + ' · ' + scope}
              onClick={() => choose(selected ? undefined : { op: 'use', id: item.id, agent })}
            >
              <ModelIcon item={item} />
              <span className="grow comboText">
                <span className="comboName">{item.name}</span>
                <small>
                  {source} · {inferenceLabel(item)}
                </small>
              </span>
              <span className="comboAgent">
                {agentNames[agent]}
                {same ? ' · 同模型' : ''}
                <small>{selected ? '使用中' : scope}</small>
              </span>
              {selected && <Check />}
            </button>
          )
        })}
      </div>
    </>
  )
}
