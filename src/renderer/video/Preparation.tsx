import { useState } from 'react'
import type { StudioJob } from '../../shared/studio.ts'
import { activeJob } from '../../shared/studio.ts'
import {
  places,
  coatColors,
  palettes,
  uid,
  type Palette,
  type PlotReport,
  type Shot,
} from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'
import { Field, Text, Audition } from './Fields.tsx'

type Vote = {
  job: string
  choice: '入围' | '退回' | '选定'
  reason: string
  criteria: string
  frames: number
  session?: { mode: '手工' | '导演辅助'; activeMs: number; waitingMs: number }
}
export function votes(st: Studio) {
  const newest = new Map<string, Vote>()
  for (const j of st.state!.jobs)
    if (j.method === 'evaluateTake' && j.phase === 'ready' && !newest.has(j.target))
      newest.set(j.target, j.output as Vote)
  return newest
}
export function Ballot({ st, job }: { st: Studio; job: StudioJob }) {
  const [reason, set] = useState('')
  const [mode, select] = useState('')
  const [active, a] = useState('')
  const [waiting, w] = useState('')
  const ratings = votes(st)
  const vote = ratings.get(job.id)
  const criterion = job.recipe?.request?.criteria
  const comparable = !!criterion && job.method === 'render' && job.recipe?.request?.draft === false
  const report = [...ratings.values()].filter((x) => x.criteria === criterion && x.session)
  const valid = (v: string) => v.trim() !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 86400
  async function choose(choice: Vote['choice']) {
    if (mode && (!valid(active) || !valid(waiting))) return st.warn('请填写操作和等待秒数。')
    const r = await st.perform('evaluateTake', {
      job: job.id,
      choice,
      reason,
      session: mode
        ? { mode, activeMs: Math.round(+active * 1000), waitingMs: Math.round(+waiting * 1000) }
        : undefined,
    })
    if (r?.job) {
      set('')
      select('')
      a('')
      w('')
    }
  }
  return (
    <details className="vp-criteria">
      <summary>选片记录 · {vote?.choice ?? '待评'}</summary>
      <small>只记录意见。采用和另存需单独操作。</small>
      {vote && (
        <p>
          {vote.reason || '未填写理由'}{' '}
          {vote.session &&
            ' · ' +
              vote.session.mode +
              ' · 操作 ' +
              vote.session.activeMs / 1000 +
              ' 秒 / 等待 ' +
              vote.session.waitingMs / 1000 +
              ' 秒'}
        </p>
      )}
      <Text title="选片理由" value={reason} onChange={set} max={300} />
      {comparable && (
        <>
          <Field title="创作者自报用时">
            <select value={mode} onChange={(e) => select(e.target.value)}>
              <option value="">不记录用时</option>
              <option>手工</option>
              <option>导演辅助</option>
            </select>
          </Field>
          {mode && (
            <div className="vp-pair">
              <Field title="主动操作秒数">
                <input type="number" min={0} value={active} onChange={(e) => a(e.target.value)} />
              </Field>
              <Field title="等待秒数">
                <input type="number" min={0} value={waiting} onChange={(e) => w(e.target.value)} />
              </Field>
            </div>
          )}
          <small>同梗概、集名、镜长和验收标准的本机记录。每版按最近一次选片计。</small>
          {['手工', '导演辅助'].map((k) => {
            const group = report.filter((v) => v.session!.mode === k)
            return (
              <p key={k}>
                {k} · 入围 {group.filter((x) => x.choice === '入围').length} / 选定{' '}
                {group.filter((x) => x.choice === '选定').length} / 退回{' '}
                {group.filter((x) => x.choice === '退回').length}
                {group.length > 0 &&
                  ' · 合计操作 ' +
                    group.reduce((n, x) => n + x.session!.activeMs, 0) / 1000 +
                    ' 秒，等待 ' +
                    group.reduce((n, x) => n + x.session!.waitingMs, 0) / 1000 +
                    ' 秒'}
              </p>
            )
          })}
        </>
      )}
      <div className="vp-wrap">
        {(['入围', '退回', '选定'] as const).map((x) => (
          <button
            key={x}
            disabled={st.busy || !!st.draft || (x === '退回' && !reason.trim())}
            onClick={() => void choose(x)}
          >
            {x}
          </button>
        ))}
      </div>
    </details>
  )
}

export function Boards({
  st,
  target,
  kind,
}: {
  st: Studio
  target: string
  kind: 'cast' | 'location' | 'shot'
}) {
  const p = st.p!,
    state = st.state!
  const [place, locate] = useState('station')
  const [coat, dress] = useState('green')
  const [hair, style] = useState('short')
  const [light, time] = useState('morning')
  const [palette, tint] = useState<Palette>(p.palette ?? 'daylight')
  const list = state.jobs.filter((j) => j.method === 'sampleBoard' && j.target === target)
  const disabled = st.busy || st.conflict || list.some(activeJob)
  const select = (
    label: string,
    opts: Record<string, string>,
    value: string,
    change: (s: string) => void,
  ) => (
    <Field title={label}>
      <select value={value} onChange={(e) => change(e.target.value)}>
        {Object.entries(opts).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </Field>
  )
  const ratings = votes(st)
  return (
    <details className="vp-criteria">
      <summary>本机样张 · {list.filter((j) => j.media).length} 版</summary>
      <small>
        按选项绘制。设定的文字保留。选用时绑定这张参考图并把色调应用于后续绘本，已有画面不自动重制。
      </small>
      {select('样张色调', palettes, palette, (v) => tint(v as Palette))}
      <div className="vp-pair">
        {select('样张场地', places, place, locate)}
        {select(
          '时段',
          { morning: '白天', dusk: '黄昏', night: '夜晚', rain: '雨天' },
          light,
          time,
        )}
      </div>
      {kind !== 'location' && (
        <div className="vp-pair">
          {select('首位角色外套', coatColors, coat, dress)}
          {select(
            '发型',
            { short: '短发', bob: '齐耳发', long: '长发', tied: '扎发' },
            hair,
            style,
          )}
        </div>
      )}
      <button
        className="outline"
        disabled={disabled}
        onClick={() =>
          void st.perform('sampleBoard', {
            episode: st.e!.id,
            target,
            kind,
            place,
            coat,
            hair,
            light,
            palette,
          })
        }
      >
        制作样张
      </button>
      <div className="vp-samples">
        {list
          .filter((j) => j.media && j.phase === 'ready')
          .map((j) => {
            const key = j.recipe?.request?.palette as Palette
            const targetObject =
              kind === 'shot'
                ? st.selected
                : [...p.cast, ...p.locations].find((x) => x.id === target)
            return (
              <div className="vp-take" key={j.id}>
                <img src={st.url(j.media!)} loading="lazy" alt={j.label} />
                <small>
                  {palettes[key]} · {j.media!.slice(0, 8)}
                </small>
                <button
                  disabled={disabled || !key || ratings.get(j.id)?.choice === '退回'}
                  onClick={() =>
                    st.edit((doc) => {
                      const obj =
                        kind === 'shot'
                          ? doc.episodes
                              .find((x) => x.id === st.e!.id)
                              ?.shots.find((x) => x.id === target)
                          : [...doc.cast, ...doc.locations].find((x) => x.id === target)
                      if (!obj || ('locked' in obj && obj.locked)) throw Error('目标已变化。')
                      obj.reference = j.media
                      doc.palette = key
                    })
                  }
                >
                  {targetObject?.reference === j.media && p.palette === key
                    ? '当前样张'
                    : '使用此图与色调'}
                </button>
                <Ballot st={st} job={j} />
              </div>
            )
          })}
      </div>
    </details>
  )
}

export function States({ st, s }: { st: Studio; s: Shot }) {
  const rows = s.continuity ?? []
  const items = new Map<string, { item: string; source: string }>()
  for (const ep of st.p!.episodes)
    for (const ref of ep.shots)
      for (const x of ref.continuity ?? [])
        if (x.itemId && !items.has(x.itemId))
          items.set(x.itemId, { item: x.item, source: ep.name + ' / ' + ref.title })
  return (
    <details className="vp-criteria">
      <summary>道具与状态 · {rows.length} 项</summary>
      <small>
        同一物件请选同一个编号。同名物件可分开。留空按全剧播放次序，倒叙可单独指定故事顺序。例外只适用于本镜。
      </small>
      <Field title="故事顺序">
        <input
          type="number"
          min={1}
          max={999999}
          value={s.storyOrder ?? ''}
          onChange={(ev) =>
            st.shotEdit({ storyOrder: ev.target.value ? Number(ev.target.value) : undefined })
          }
        />
      </Field>
      <small>旧记录按名称提示，确认后再绑定编号。</small>
      {rows.map((x, i) => (
        <div key={i} className="vp-take">
          <Field title="道具身份">
            <select
              value={x.itemId ?? ''}
              onChange={(ev) => {
                const id = ev.target.value
                const itemId = id === '+' ? uid() : id || undefined
                st.shotEdit({
                  continuity: rows.map((a, n) =>
                    n === i ? { ...a, itemId, item: items.get(id)?.item ?? a.item } : a,
                  ),
                })
              }}
            >
              <option value="">旧版 · 按名称</option>
              <option value="+">新建独立编号</option>
              {[...items].map(([id, entry]) => (
                <option key={id} value={id}>
                  {entry.item || '未命名'} · {id.slice(0, 8)} · {entry.source}
                </option>
              ))}
            </select>
          </Field>
          {(['item', 'enter', 'leave', 'reason'] as const).map((k) => (
            <Text
              key={k}
              title={
                {
                  item: '追踪对象',
                  enter: '开场事实',
                  leave: '结束事实',
                  reason: '与前次不同的原因',
                }[k]
              }
              value={x[k]}
              max={k === 'reason' ? 200 : 120}
              onChange={(v) =>
                st.shotEdit({ continuity: rows.map((a, n) => (i === n ? { ...a, [k]: v } : a)) })
              }
            />
          ))}
          <Field title="变化帧（从 0 开始）">
            <input
              type="number"
              min={0}
              max={s.frames - 1}
              value={x.at ?? ''}
              placeholder="默认镜头中点"
              onChange={(ev) =>
                st.shotEdit({
                  continuity: rows.map((a, n) =>
                    n === i
                      ? { ...a, at: ev.target.value === '' ? undefined : Number(ev.target.value) }
                      : a,
                  ),
                })
              }
            />
          </Field>
          <small>室内绘本支持「壁灯」在「未亮」与「已亮」之间切换。其他对象供检查衔接。</small>
          <button onClick={() => st.shotEdit({ continuity: rows.filter((_, n) => n !== i) })}>
            移除状态
          </button>
        </div>
      ))}
      <button
        disabled={rows.length >= 12}
        onClick={() =>
          st.shotEdit({
            continuity: [...rows, { itemId: uid(), item: '', enter: '', leave: '', reason: '' }],
          })
        }
      >
        添加追踪对象
      </button>
    </details>
  )
}
export function Effects({ st }: { st: Studio }) {
  const [sound, pick] = useState('switch'),
    [at, move] = useState(0)
  const s = st.selected
  if (!s) return null
  const jobs = st.state!.jobs.filter((j) => j.method === 'cueEffect' && j.target === s.id)
  return (
    <details className="vp-criteria">
      <summary>逐帧拟音 · {s.title}</summary>
      <Field title="声音">
        <select value={sound} onChange={(e) => pick(e.target.value)}>
          {Object.entries({
            switch: '开关',
            paper: '纸张',
            rain: '雨声',
            footstep: '脚步',
            bell: '钟声',
            train: '列车',
            wind: '风声',
            surf: '海浪',
            splash: '落水',
          }).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </Field>
      <Field title="镜内帧号（从 0 开始）">
        <input
          type="number"
          min={0}
          max={s.frames - 1}
          value={at}
          onChange={(e) => move(Number(e.target.value))}
        />
      </Field>
      <button
        disabled={
          s.locked ||
          st.busy ||
          jobs.some(activeJob) ||
          at < 0 ||
          at >= s.frames ||
          !Number.isInteger(at)
        }
        onClick={() =>
          void st.perform('cueEffect', { episode: st.e!.id, shot: s.id, sound, frame: at })
        }
      >
        生成拟音
      </button>
      {jobs
        .filter((j) => j.media && j.phase === 'ready')
        .map((j) => (
          <div className="vp-take" key={j.id}>
            <small>{j.detail}</small>
            <Audition studio={st} id={j.media!} />
            <button
              disabled={
                s.locked ||
                st.busy ||
                st.e!.sounds.some((a) => a.anchor === s.id && a.asset === j.media) ||
                st.state!.assets.find((a) => a.id === j.media)?.frames !== s.frames
              }
              onClick={() =>
                st.edit((doc) =>
                  doc.episodes
                    .find((x) => x.id === st.e!.id)!
                    .sounds.push({
                      id: uid(),
                      asset: j.media!,
                      role: 'fx',
                      anchor: s.id,
                      frames: s.frames,
                      trim: 0,
                      offset: 0,
                      gain: 80,
                      loop: false,
                      fade: 0,
                    }),
                )
              }
            >
              作为本镜音效
            </button>
          </div>
        ))}
    </details>
  )
}

export function PlotEvidence({ report }: { report: PlotReport }) {
  return (
    <details className="vp-criteria">
      <summary>原文与分镜核对 · {report.events.length} 项</summary>
      <small>这里只检查文字。镜号和引文来自该版分镜，仍需看片确认。</small>
      {report.partial && <p>原文覆盖不完整或未提取到可靠的因果，请指定关键情节再核对。</p>}
      {report.events.map((x, i) => (
        <p key={i}>
          <b>
            {i + 1} · {x.state}
          </b>
          　{x.chapter ? '原文第 ' + x.chapter + ' 章 · ' : ''}
          {x.source}
          <br />
          {x.shot ? '第 ' + x.shot + ' 镜 · 「' + x.quote + '」' : '没有可引用的分镜片段'}
        </p>
      ))}
      {report.relations.map((x, i) => (
        <p key={i}>
          情节 {x.from + 1} → {x.to + 1} · {x.state}
        </p>
      ))}
    </details>
  )
}
export function Plot({ st }: { st: Studio }) {
  const ep = st.e!,
    memory = st.p!.memory
  const rows = ep.beats ?? []
  const job = st.state!.jobs.find(
    (j) => j.method === 'storyAudit' && j.target === ep.id && j.base === st.state!.revision,
  )

  function set(beats: string[]) {
    st.edit((p) => {
      p.episodes.find((e) => e.id === ep.id)!.beats = beats.length ? beats : undefined
    })
  }
  return (
    <details className="vp-criteria">
      <summary>关键情节与原文 · {rows.length} 项</summary>
      <div className="vp-wrap">
        <button
          className="outline"
          disabled={
            !ep.shots.length ||
            !st.state?.services?.model ||
            st.busy ||
            st.conflict ||
            !!(job && activeJob(job))
          }
          onClick={() => void st.perform('storyAudit', { episode: ep.id })}
        >
          核对因果与改写
        </button>
        <small>本机模型只读核对。留空时从原文提取，手填时按指定情节核对。</small>
      </div>
      {job && !st.draft && <p>{job.detail}</p>}
      {job?.phase === 'ready' && !st.draft && <PlotEvidence report={job.output as PlotReport} />}
      <small>
        按叙事顺序填写必须出现的短语。清单与审片按字面检查动作、对白和首尾状态。改写后的同义表达请人工复核。
      </small>
      {rows.map((v, i) => (
        <div key={i} className="vp-toolbar">
          <Text
            title={'第 ' + (i + 1) + ' 个情节'}
            value={v}
            max={120}
            onChange={(t) => set(rows.map((x, n) => (n === i ? t : x)))}
          />
          <button onClick={() => set(rows.filter((_, n) => n !== i))}>移除情节</button>
        </div>
      ))}
      <button disabled={rows.length >= 40} onClick={() => set([...rows, ''])}>
        添加关键情节
      </button>
      {memory?.continuity
        .find((x) => x.episode === ep.id)
        ?.chapters.map((n) => (
          <details key={n}>
            <summary>
              原文第 {n} 章 · {memory.chapters[n - 1].name}
            </summary>
            <p className="vp-source">{memory.chapters[n - 1].text}</p>
            <button
              disabled={st.busy}
              onClick={() => {
                const text = memory.chapters[n - 1].text
                if (!ep.script || confirm('用这一章原文替换本集剧本草稿？保存前可以撤销。'))
                  st.edit((p) => {
                    p.episodes.find((e) => e.id === ep.id)!.script = text
                  })
              }}
            >
              用该章原文恢复正文草稿
            </button>
          </details>
        ))}
    </details>
  )
}

export function SourceText({ s, text }: { s: Shot; text: string }) {
  const q = s.note?.quote,
    at = q ? text.indexOf(q) : -1
  return (
    <details className="vp-criteria">
      <summary>回到原文 · 第 {s.note?.source} 章</summary>
      <p className="vp-source">
        {at >= 0 && q ? (
          <>
            {text.slice(Math.max(0, at - 160), at)}
            <mark>{q}</mark>
            {text.slice(at + q.length, at + q.length + 260)}
          </>
        ) : (
          text
        )}
      </p>
    </details>
  )
}
