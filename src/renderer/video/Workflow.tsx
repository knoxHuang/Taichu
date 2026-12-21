import { Delivery } from './Delivery.tsx'
import { useState } from 'react'
import { ArrowRight, Check, ClipboardList } from 'lucide-react'
import { activeJob } from '../../shared/studio.ts'
import {
  clock,
  stateText,
  canDrawWithoutModel,
  deliveryRender,
  renderReview,
  frameThreads,
  seconds,
  duration,
  directorMemory,
  type Project,
  type WorkItem,
} from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'
import { impact } from './impact.ts'
import { Text } from './Fields.tsx'

export function Impact({
  before,
  next,
  studio,
}: {
  before: Project
  next: Project
  studio: Studio
}) {
  const all = impact(before, next, studio.state!)
  const changed = all.flatMap((x) => x.rows).filter((x) => x.status !== '保留')
  const missing = changed.filter((x) => x.status === '补制')
  return (
    <details className="vf-impact">
      <summary>
        改稿影响 · {missing.length} 镜待补制，{changed.length - missing.length} 镜待复核，
        {all.flatMap((x) => x.rows).length - changed.length} 镜可保留
      </summary>
      {all.map(({ e, rows, removed }) => (
        <div key={e.id}>
          {rows
            .filter((x) => x.status !== '保留')
            .map((x) => (
              <p key={x.s.id}>
                {e.name} / {x.index + 1} · {x.s.title}　{x.status}
                {x.s.locked ? ' · 已锁定' : ''}
                <br />
                <small>
                  {[x.picture && '缺画面', x.voice && '缺配音', ...x.reasons]
                    .filter(Boolean)
                    .join('、')}
                </small>
              </p>
            ))}
          {removed.map((s) => (
            <p key={s.id}>
              {e.name} · 移除「{s.title}」
            </p>
          ))}
        </div>
      ))}
      {before.episodes
        .filter((ep) => !next.episodes.some((x) => x.id === ep.id))
        .map((ep) => (
          <p key={ep.id}>移除剧集 · {ep.name}</p>
        ))}
    </details>
  )
}

export function Workflow({
  studio: st,
  open,
  done,
}: {
  studio: Studio
  open: (view: string) => void
  done: () => void
}) {
  const state = st.state!,
    p = st.p!,
    e = st.e!
  const [base, compare] = useState<{ id: number; doc: Project }>()
  const [items, choose] = useState<WorkItem[]>([])
  const [review, inspect] = useState(false)
  const [engine, useEngine] = useState('local')
  const [filter, show] = useState('全部')
  const all = impact(base?.doc ?? (state.project as Project), p, state)
  const here = all.find((x) => x.e.id === e.id)!
  const { rows } = here
  const blocked =
    st.busy || st.conflict || state.jobs.some((j) => j.method === 'produce' && activeJob(j))
  const current = state.versions?.find((v) => v.current)
  const memo = p.memory?.continuity.find((c) => c.episode === e.id)
  const work = items.filter((item) =>
    rows.some(({ s }) => s.id === item.shot && !s.locked && (!item.voice || s.line.trim())),
  )
  const frames = work.reduce(
    (n, item) => n + (item.picture ? e.shots.find((s) => s.id === item.shot)!.frames : 0),
    0,
  )
  const [opinion, setOpinion] = useState('')
  const available = frameThreads(state, e, deliveryRender(state, e)).filter(
    (x) => !x.closed && x.frame !== undefined && work.length === 1 && work[0].shot === x.shot,
  )
  const linked = available.find((x) => opinion === x.id)
  const count = work.filter((x) => x.voice).length
  const needsModel =
    engine === 'local' &&
    work.some(
      (x) =>
        x.picture && !canDrawWithoutModel(p, e.shots.find((s) => s.id === x.shot)!, state.jobs),
    )
  const manual = st.draft
  const submit = async () => {
    if (blocked || manual || !work.length || work.length > 8) return
    const result = await st.perform('produce', {
      episode: e.id,
      mode: 'auto',
      page: '导演台',
      picture: engine,
      review: review ? 'local' : undefined,
      limit: work.length,
      text: linked?.note.text ?? '按制作清单只重制所选内容，保留其他镜头。',
      note: linked?.id,
      work,
    })
    if (result?.job) {
      choose([])
      setOpinion('')
      done()
    }
  }
  function toggle(id: string, field: 'picture' | 'voice') {
    const current = work.find((x) => x.shot === id) ?? { shot: id, picture: false, voice: false }
    const item = { ...current, [field]: !current[field] }
    choose([...work.filter((x) => x.shot !== id), ...(item.picture || item.voice ? [item] : [])])
  }
  const select = async (id: number) => {
    if (!id) {
      compare(undefined)
      return
    }
    const result = await st.perform('version', id)
    if (result?.preview) compare({ id, doc: result.preview as Project })
  }
  const issues = here.findings.filter((x) => !x.id)
  const missing = rows.filter((x) => !x.s.locked && (x.picture || x.voice))
  return (
    <div className="dd-doc vf">
      <h2>
        <ClipboardList /> 制作清单
      </h2>
      <small>
        按{manual ? '手工草稿' : '已保存的工程'}
        重新计算。改稿不会自动重制。可先处理难镜，再补齐其余内容。
      </small>
      <h3>全剧交付</h3>
      <Delivery key={state.revision} studio={st} blocked={blocked} />
      {all.map(({ e: ep, rows, findings }, i) => {
        const movie = !manual && deliveryRender(state, ep)
        const review = movie && renderReview(state, ep, movie)
        const pending = frameThreads(state, ep, movie || undefined).filter((x) => !x.closed)
        const old = state.jobs.some(
          (j) =>
            j.method === 'render' &&
            j.target === ep.id &&
            j.phase === 'ready' &&
            j.recipe?.request?.draft === false,
        )
        return (
          <div className="vf-line" key={ep.id}>
            <button
              aria-pressed={ep.id === e.id}
              onClick={() => {
                if (ep.id !== e.id) st.changeEpisode(ep.id)
              }}
            >
              {i + 1} · {ep.name}
            </button>
            <small>
              {rows.length} 镜 / {seconds(duration(ep))} 秒 · 缺画面{' '}
              {rows.filter((x) => x.picture).length} / 配音 {rows.filter((x) => x.voice).length} ·
              阻断 {findings.filter((x) => x.level === 'error').length}
            </small>
            {review && (
              <small className={review.reviewed ? 'vp-ok' : 'vp-review-note'}>
                {review.label}
                {review.changed.length ? ' · 第 ' + review.changed.join('、') + ' 镜' : ''}
              </small>
            )}
            {!!pending.length && <small>待改意见 {pending.length} 条</small>}
            {movie ? (
              <>
                <button
                  disabled={blocked}
                  onClick={() => void st.perform('deliver', { id: movie.media })}
                >
                  另存 MP4
                </button>
                {movie.sidecar && (
                  <button
                    disabled={blocked}
                    onClick={() => void st.perform('deliver', { id: movie.sidecar })}
                  >
                    另存 SRT
                  </button>
                )}
              </>
            ) : (
              <small>{manual ? '草稿未保存' : old ? '仅有旧版或候选' : '待合成'}</small>
            )}
          </div>
        )
      })}
      <div className="vf-line">
        <b>{e.name}</b>
        <button onClick={() => open('审片')}>
          合成与审片 <ArrowRight />
        </button>
      </div>
      {memo && (
        <details>
          <summary>编辑本集记忆 · 原文 {memo.chapters.join('、')} 章</summary>
          {(['time', 'revealed', 'state'] as const).map((k) => (
            <Text
              key={k}
              title={{ time: '剧情时序', revealed: '已经揭晓', state: '集末状态' }[k]}
              rows={2}
              max={k === 'time' ? 300 : 500}
              value={memo[k]}
              onChange={(v) =>
                st.edit((doc) => {
                  doc.memory!.continuity.find((c) => c.episode === e.id)![k] = v
                })
              }
            />
          ))}
        </details>
      )}
      <h3>改稿影响</h3>
      <div className="vf-line">
        <select
          disabled={blocked}
          aria-label="改稿对照版"
          value={base?.id ?? 0}
          onChange={(ev) => void select(+ev.target.value)}
        >
          <option value={0}>与当前保存版比较</option>
          {state.versions
            ?.filter((v) => !v.current)
            .map((v) => (
              <option key={v.id} value={v.id}>
                与版本 {v.id} 比较{v.id === current?.parent ? ' · 上一版' : ''}
              </option>
            ))}
        </select>
        <button onClick={() => open('历史')}>恢复设定或单镜</button>
      </div>
      <Impact before={base?.doc ?? (state.project as Project)} next={p} studio={st} />
      {issues.map((x, i) => (
        <p key={i} className={x.level === 'error' ? 'vp-error' : 'vp-review-note'}>
          {x.message}
        </p>
      ))}
      <h3>本集补制</h3>
      <div className="vf-line">
        <button
          disabled={blocked || !missing.length}
          onClick={() =>
            choose(
              missing.slice(0, 8).map(({ s, picture, voice }) => ({ shot: s.id, picture, voice })),
            )
          }
        >
          选中缺项{missing.length > 8 ? ' · 前八镜' : ''}
        </button>
        <button onClick={() => choose([])} disabled={!work.length}>
          清空
        </button>
        <select aria-label="筛选镜头" value={filter} onChange={(ev) => show(ev.target.value)}>
          {['全部', '补制', '复核', '保留', '锁定'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <div className="vf-order">
        <div className="vf-line">
          <b>已选 {work.length} / 8 镜</b>
          <small>
            画面 {frames} 帧 · {seconds(frames)} 秒 / 试音 {count} 句 / 锁定{' '}
            {rows.filter((x) => x.s.locked).length} 镜
          </small>
        </div>
        <div className="vf-line">
          <select
            aria-label="补制画面来源"
            value={engine}
            onChange={(ev) => useEngine(ev.target.value)}
          >
            <option value="local">本机绘本</option>
            <option value="wan" disabled={!state.services?.generation}>
              本机 Wan
            </option>
          </select>
          <label>
            <input
              type="checkbox"
              checked={review}
              disabled={!state.services?.review}
              onChange={(ev) => inspect(ev.target.checked)}
            />{' '}
            合成后本机审片
          </label>
          {!!available.length && (
            <label>
              关联待改意见
              <select
                aria-label="关联待改意见"
                value={linked?.id ?? ''}
                onChange={(ev) => setOpinion(ev.target.value)}
              >
                <option value="">不关联</option>
                {available.map((x) => (
                  <option key={x.id} value={x.id}>
                    {clock(x.frame!)} · {x.note.text.slice(0, 40)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {manual ? (
            <button className="primary" disabled={blocked} onClick={() => void st.perform()}>
              保存后重排
            </button>
          ) : (
            <button
              className="primary"
              disabled={
                blocked || !work.length || work.length > 8 || (needsModel && !state.services?.model)
              }
              onClick={() => void submit()}
            >
              制作所选候选
            </button>
          )}
        </div>
        <small>
          {needsModel && !state.services?.model
            ? '请先制作并选用本机镜头样张，或连接直连模型。'
            : work.length > 8
              ? '每批最多八镜，请缩小范围。'
              : '勾选已有画面或录音会重制该项。按镜序执行，采用前原版不变。'}
        </small>
      </div>
      {!rows.length && (
        <p>可在太初 AI 里委托起稿，或在资产页选择素材按顺序入剪。续写小说请在末尾空集导入下一卷。</p>
      )}
      {rows
        .filter(
          (x) => filter === '全部' || filter === x.status || (filter === '锁定' && x.s.locked),
        )
        .map(({ s, index, start, status, reasons }) => {
          const chosen = work.find((x) => x.shot === s.id)
          const prior = e.shots[index - 1]
          return (
            <div className="vf-item" key={s.id}>
              <div className="vf-line">
                <button
                  title="定位到分镜"
                  onClick={() => {
                    st.shotSelect(s.id)
                    open('分镜')
                  }}
                >
                  {index + 1} · {s.title}
                </button>
                <small>
                  {clock(start)}　{status === '保留' && <Check />}
                  {s.locked ? '锁定 · ' : ''}
                  {status}
                </small>
                {(['picture', 'voice'] as const).map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      aria-label={'第' + (index + 1) + '镜' + (k === 'picture' ? '画面' : '配音')}
                      disabled={blocked || s.locked || (k === 'voice' && !s.line.trim())}
                      checked={!!chosen?.[k]}
                      onChange={() => toggle(s.id, k)}
                    />
                    {k === 'picture'
                      ? s.media
                        ? '重拍'
                        : '补画面'
                      : s.voice
                        ? '重配'
                        : s.line
                          ? '补配音'
                          : '无对白'}
                  </label>
                ))}
              </div>
              <small>{reasons.join(' · ')}</small>
              {(s.cast.length > 1 || s.frames > 126 || s.note?.props) && (
                <small>
                  {' '}
                  · 建议先试拍
                  {[
                    s.cast.length > 1 && '多人同框',
                    s.frames > 126 && '长镜需拆分或续拍',
                    s.note?.props && '道具状态',
                  ]
                    .filter(Boolean)
                    .join('、')}
                </small>
              )}
              <details>
                <summary>场记与前后衔接</summary>
                {prior && (
                  <p>
                    上镜落点 · {prior.end || '未填写'}
                    <br />
                    {directorMemory(prior, state.jobs) || prior.note?.props || '无绘本场记'}
                  </p>
                )}
                <p>
                  本镜开场 · {s.start || '未填写'}
                  <br />
                  {directorMemory(s, state.jobs) || s.note?.props || '无绘本场记'}
                </p>
                <p>{s.action}</p>
                {stateText(s).map((text) => (
                  <p key={text}>{text}</p>
                ))}
              </details>
            </div>
          )
        })}
    </div>
  )
}
