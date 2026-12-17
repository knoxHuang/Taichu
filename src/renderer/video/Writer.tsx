import { useState } from 'react'
import { Sparkles, Check } from 'lucide-react'
import { activeJob } from '../../shared/studio.ts'
import { fromDraft, fps, type Draft, type Shot, voiceOptions, uid } from '../../shared/video.ts'
import { Field, Text } from './Fields.tsx'
import type { Studio } from './useStudio.ts'

export function Writer({ studio, shot }: { studio: Studio; shot?: Shot }) {
  const [instruction, write] = useState('')
  const [field, scope] = useState(shot ? 'line' : 'all')
  const [count, choose] = useState(6)
  const [chosen, pick] = useState('')
  const { e, p, state, busy, edit, perform } = studio
  if (!e || !p || !state) return null
  const jobs = state.jobs.filter((j) => j.method === 'write' && j.target === (shot?.id ?? e.id))
  const active = jobs.find(activeJob)
  const drafts = jobs.filter((j) => j.phase === 'ready')
  const current = drafts.find((j) => j.id === chosen) ?? drafts[0]
  const proposal = current?.output as Draft | undefined
  const stale = !!current && (!!studio.draft || current.base !== state.revision)
  async function plan() {
    const r = await perform('write', {
      episode: e!.id,
      shot: shot?.id,
      count: shot ? 1 : count,
      instruction,
      field,
    })
    if (r?.job) pick(r.job)
  }
  function adopt() {
    if (!proposal || stale || !p || !e) return
    if (shot) {
      const x = proposal.shots[0]!
      edit((d) => {
        const s = d.episodes.find((t) => t.id === e.id)!.shots.find((t) => t.id === shot.id)!
        switch (current?.recipe?.request?.field) {
          case 'line':
            s.line = x.line
            return
          case 'movement':
            s.movement = x.movement
            return
          case 'seconds':
            s.frames = Math.round(x.seconds * fps)
            return
          case 'action':
            s.action = x.action
            return
        }
        const known = d.cast.find((c) => c.name === x.speaker)
        if (x.speaker && x.line && !known)
          d.cast.push({ id: uid(), name: x.speaker, look: '', voice: voiceOptions[0][0] })
        Object.assign(s, {
          title: x.title,
          framing: x.framing,
          movement: x.movement,
          action: x.action,
          line: x.line,
          frames: Math.round(x.seconds * fps),
          speaker: d.cast.find((c) => c.name === x.speaker)?.id,
        })
      })
    } else {
      if (e.shots.some((s) => s.locked)) {
        studio.warn('已有锁定镜头。请先解锁，或在新一集中生成。')
        return
      }
      if (
        e.shots.length &&
        !window.confirm('替换本集镜头和声音编排？旧版本可撤销，已导入媒体仍保留。')
      )
        return
      const next = fromDraft(p, e, proposal)
      edit((d) => Object.assign(d, next))
    }
    void perform()
  }
  return (
    <div className="vp-card vp-writer">
      <div className="vp-toolbar">
        <h4>
          <Sparkles /> {shot ? '局部改写' : 'AI 分镜'}
        </h4>
        <div className="grow" />
        <small>{state.services?.model || '本机 Pi 未连接'}</small>
      </div>
      <p>
        范围 · {shot?.title ?? e.name}。只向本机模型发送文字。
        {shot ? '保留其他镜头和媒体。' : '已有剧本保留原文，空白时写入完整的分镜剧本。'}
      </p>
      {shot && (
        <Field title="仅修改">
          <select value={field} onChange={(ev) => scope(ev.target.value)}>
            <option value="line">台词</option>
            <option value="movement">运镜</option>
            <option value="action">画面与表演</option>
            <option value="seconds">时长</option>
            <option value="all">整镜文字与时长</option>
          </select>
        </Field>
      )}
      <Text
        title="创作要求"
        rows={2}
        placeholder={shot ? '例如，只改台词，更克制一些。' : '例如，前两秒引出悬念，结尾反转。'}
        value={instruction}
        onChange={write}
      />
      <div className="vp-toolbar">
        {!shot && (
          <Field title="镜头数量">
            <select value={count} onChange={(ev) => choose(+ev.target.value)}>
              {Array.from({ length: 10 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1} 镜
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="grow" />
        {active ? (
          <button onClick={() => void perform('cancel', { id: active.id })}>停止生成</button>
        ) : (
          <button
            disabled={!state.services?.model || busy || studio.conflict}
            className="primary"
            onClick={() => void plan()}
          >
            <Sparkles />
            {shot ? '生成改写' : '生成分镜草案'}
          </button>
        )}
      </div>
      {!state.services?.model && <small>请先在设置中连接本机直连模型。仍可手动编辑。</small>}
      {jobs[0]?.phase === 'failed' && <p className="vp-error">{jobs[0].detail}</p>}
      {proposal && (
        <>
          {drafts.length > 1 && (
            <select
              aria-label="草案版本"
              value={current?.id}
              onChange={(ev) => pick(ev.target.value)}
            >
              {drafts.map((j) => (
                <option key={j.id} value={j.id}>
                  {new Date(j.created).toLocaleString()} · R{j.base}
                </option>
              ))}
            </select>
          )}
          <strong>候选 · {proposal.name}</strong>
          {current?.recipe?.brief && <small>要求 · {current.recipe.brief}</small>}
          <p>{proposal.script}</p>
          {shot && (
            <div className="vp-take">
              <small>
                当前 · {shot.title} · {shot.frames / fps}s
              </small>
              {shot.framing}　{shot.movement}
              <br />
              {shot.action}
              <br />
              {shot.line}
            </div>
          )}
          {proposal.shots.map((s, i) => (
            <div key={i} className="vp-take">
              <b>
                {i + 1}　{s.title}　·　{s.seconds}s
              </b>
              <small>
                {s.framing}　{s.movement}
              </small>
              {s.action}
              {s.line && (
                <p>
                  {s.speaker || '未指定发声人'}「{s.line}」
                </p>
              )}
            </div>
          ))}
          <button className="outline" disabled={stale || busy} onClick={adopt}>
            <Check />
            {stale ? '工程已变化 · 仅供查看' : shot ? '采纳这一镜' : '采纳本集分镜'}
          </button>
        </>
      )}
    </div>
  )
}
