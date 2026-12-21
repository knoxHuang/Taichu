import { Boards, States, Effects } from './Preparation.tsx'
import { Writer } from './Writer.tsx'
import { type ReactNode } from 'react'
import { Copy, Lock, LockOpen, Mic, Plus, Trash2, Volume2 } from 'lucide-react'
import {
  uid,
  coatColors,
  places,
  gestures,
  props,
  type Blocking,
  seconds,
  duration,
  sourceChanged,
  voiceOptions,
  bindMedia,
  shotCriteria,
  type Shot,
  type Sound,
} from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'
import { Field, Text, Dial, Frames, FileChoice, Audition } from './Fields.tsx'

export function Inspector({ studio, generate }: { studio: Studio; generate?: ReactNode }) {
  const { state, p, e, selected: s, edit, shotEdit, perform } = studio
  const { inspector: tab, inspect: setTab } = studio
  if (!p || !e || !state) return null
  const media = state.assets
  function remove() {
    if (!s || s.locked) return
    if (!window.confirm('移除此镜头和它的对白？原素材会保留。')) return
    edit((p) => {
      const ep = p.episodes.find((x) => x.id === e!.id)!
      if (ep.sounds.some((x) => x.anchor === s.id)) throw Error('请先移动关联音轨。')
      for (const a of ep.sounds) if (a.levels) a.levels = a.levels.filter((l) => l.shot !== s.id)
      ep.shots = ep.shots.filter((x) => x.id !== s.id)
    })
  }
  function duplicate() {
    if (!s) return
    const key = uid()
    edit((p) => {
      const list = p.episodes.find((x) => x.id === e!.id)!.shots
      list.splice(list.findIndex((x) => x.id === s.id) + 1, 0, {
        ...structuredClone(s),
        id: key,
        title: s.title.slice(0, 115) + ' 副本',
        locked: false,
        take: undefined,
        recording: undefined,
      })
    })
    studio.shotSelect(key)
  }
  const lead = state.jobs.find(
    (j) =>
      j.method === 'inspectLead' &&
      j.phase === 'ready' &&
      j.base === state.revision &&
      j.target === s?.id &&
      !studio.draft,
  )
  const suggested = (lead?.output as { trim?: number } | undefined)?.trim
  const file = media.find((m) => m.id === s?.media)
  return (
    <div className="vp-inspector">
      <div className="vp-tabs">
        {['镜头', '对白', '混音', ...(generate ? ['生成'] : [])].map((k) => (
          <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {k}
          </button>
        ))}
      </div>
      {tab === '混音' ? (
        <Mix studio={studio} />
      ) : !s ? (
        <div className="vp-empty">先选择一个镜头。</div>
      ) : (
        <>
          <div className="vp-toolbar">
            <b className="cut" title={s.title}>
              {s.title || '未命名'}
            </b>
            <div className="grow" />
            <button
              title={s.locked ? '解锁' : '锁定镜头'}
              onClick={() => shotEdit({ locked: !s.locked })}
            >
              {s.locked ? <Lock /> : <LockOpen />}
            </button>
            <button title="复制镜头" onClick={duplicate}>
              <Copy />
            </button>
            <button title="删除镜头" disabled={s.locked} onClick={remove}>
              <Trash2 />
            </button>
          </div>
          {s.locked && <div className="vp-lock-hint">本镜已锁定。解锁并保存后才能修改。</div>}
          <fieldset disabled={s.locked || studio.busy}>
            {tab === '镜头' && (
              <>
                <Text
                  title="镜头名称"
                  value={s.title}
                  max={120}
                  onChange={(title) => shotEdit({ title })}
                />
                <div className="vp-pair">
                  <Frames title="时长" min={1} value={s.frames} change={studio.resize} />
                  <Frames
                    title="素材入点"
                    value={s.trim}
                    max={Math.max(0, (file?.frames ?? 1) - 1)}
                    change={(trim) => shotEdit({ trim })}
                  />
                </div>
                {!s.locked &&
                  !studio.busy &&
                  !studio.conflict &&
                  studio.field?.({
                    target: s.id,
                    base: state.revision,
                    revision: p,
                    value: s.frames,
                    apply: studio.resize,
                  })}
                <FileChoice
                  title="当前画面"
                  files={media}
                  kind={['image', 'video']}
                  value={s.media}
                  change={(id) =>
                    shotEdit(
                      bindMedia(
                        media.find((m) => m.id === id),
                        s,
                      ),
                    )
                  }
                />
                {file?.kind === 'video' && (
                  <>
                    {s.fit === 'cut' && (
                      <div className="vp-take">
                        <button
                          disabled={
                            studio.busy ||
                            state.jobs.some(
                              (j) =>
                                j.method === 'inspectLead' &&
                                j.target === s.id &&
                                ['running', 'queued'].includes(j.phase),
                            )
                          }
                          onClick={() => void perform('inspectLead', { episode: e.id, shot: s.id })}
                        >
                          检查开场黑帧
                        </button>
                        {lead && <small>{lead.detail}</small>}
                        {suggested !== undefined && (
                          <button onClick={() => shotEdit({ trim: suggested })}>
                            入点改为第 {suggested} 帧
                          </button>
                        )}
                      </div>
                    )}
                    <Field title={'源片 ' + seconds(file.frames ?? 0) + ' 秒 · 时长处理'}>
                      <select
                        value={s.fit}
                        onChange={(ev) => shotEdit({ fit: ev.target.value as Shot['fit'] })}
                      >
                        <option value="cut">原速裁切</option>
                        <option value="hold">不足时保持末帧</option>
                        <option value="loop">循环补足</option>
                        <option value="stretch">变速铺满 · 需静音</option>
                      </select>
                    </Field>
                    {file.hasAudio && (
                      <Dial
                        title="原声"
                        value={s.originalGain}
                        set={(originalGain) => shotEdit({ originalGain })}
                      />
                    )}
                  </>
                )}
                <div className="vp-pair">
                  <Text
                    title="景别"
                    value={s.framing}
                    max={60}
                    onChange={(framing) => shotEdit({ framing })}
                  />
                  <Text
                    title="运镜"
                    value={s.movement}
                    max={120}
                    onChange={(movement) => shotEdit({ movement })}
                  />
                </div>
                <Text
                  title="画面与动作"
                  value={s.action}
                  placeholder="这一镜发生什么？"
                  rows={3}
                  onChange={(action) => shotEdit({ action })}
                />
                <States st={studio} s={s} />
                <Boards key={s.id} st={studio} target={s.id} kind="shot" />
                <details className="vp-criteria">
                  <summary>逐镜验收标准</summary>
                  <small>留空时跟随分镜。只有核心事实的明确冲突可进入画面返工。</small>
                  {(['required', 'performance', 'preference'] as const).map((key) => (
                    <Text
                      key={key}
                      title={
                        { required: '必须看见', performance: '表现要求', preference: '审美偏好' }[
                          key
                        ]
                      }
                      value={s.acceptance?.[key] ?? ''}
                      placeholder={
                        shotCriteria(p, { ...s, acceptance: undefined })[key] || '未指定'
                      }
                      max={350}
                      rows={2}
                      onChange={(value) => {
                        const next = { ...s.acceptance }
                        if (value) next[key] = value
                        else delete next[key]
                        shotEdit({ acceptance: Object.keys(next).length ? next : undefined })
                      }}
                    />
                  ))}
                </details>
                <Field title="场景">
                  <select
                    value={s.location ?? ''}
                    onChange={(ev) => shotEdit({ location: ev.target.value || undefined })}
                  >
                    <option value="">未指定</option>
                    {p.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {!!p.cast.length && (
                  <div>
                    <small>出镜角色</small>
                    <div className="vp-wrap">
                      {p.cast.map((c) => (
                        <button
                          key={c.id}
                          aria-pressed={s.cast.includes(c.id)}
                          onClick={() =>
                            shotEdit({
                              blocking: s.cast.includes(c.id)
                                ? s.cast.length === 1
                                  ? undefined
                                  : s.blocking && {
                                      ...s.blocking,
                                      roles: s.blocking.roles.filter((a) => a.actor !== c.id),
                                    }
                                : s.cast.length >= 2
                                  ? undefined
                                  : s.blocking,
                              cast: s.cast.includes(c.id)
                                ? s.cast.filter((x) => x !== c.id)
                                : [...s.cast, c.id],
                            })
                          }
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {!!s.cast.length && s.cast.length <= 2 && (
                  <details className="vp-criteria">
                    <summary>绘本调度 · 人物、动作与道具</summary>
                    <small>
                      保存后在导演台清单勾选重拍。指定动作只作用于对应角色，其他角色沿用已采用绘本的表演。
                    </small>
                    <Field title="绘本场地">
                      <select
                        value={s.blocking?.place ?? ''}
                        onChange={(ev) => {
                          const place = ev.target.value as Blocking['place']
                          const roles = s.blocking?.roles ?? []
                          shotEdit({
                            blocking:
                              place || roles.length
                                ? { place: place || undefined, roles }
                                : undefined,
                          })
                        }}
                      >
                        <option value="">自动选择</option>
                        {Object.entries(places).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {s.cast.map((id) => {
                      const role = p.cast.find((x) => x.id === id)!
                      const cue = s.blocking?.roles.find((x) => x.actor === id)
                      const set = (
                        gesture?: keyof typeof gestures,
                        prop: keyof typeof props = 'none',
                      ) => {
                        const roles = s.blocking?.roles.filter((x) => x.actor !== id) ?? []
                        if (gesture) roles.push({ actor: id, gesture, prop, coat: cue?.coat })
                        shotEdit({
                          blocking:
                            roles.length || s.blocking?.place
                              ? { ...s.blocking, roles }
                              : undefined,
                        })
                      }
                      return (
                        <div key={id}>
                          <Field title={role.name + '的动作'}>
                            <select
                              value={cue?.gesture ?? ''}
                              onChange={(ev) => {
                                const g = ev.target.value as keyof typeof gestures
                                set(
                                  g,
                                  g === 'wave'
                                    ? 'none'
                                    : ['open', 'read'].includes(g)
                                      ? 'letter'
                                      : ['hold', 'offer', 'receive'].includes(g) &&
                                          (!cue || cue.prop === 'none')
                                        ? 'letter'
                                        : cue?.prop,
                                )
                              }}
                            >
                              <option value="">沿用表演</option>
                              {Object.entries(gestures).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </Field>
                          {cue && (
                            <Field title={role.name + '的本镜外套'}>
                              <select
                                value={cue.coat ?? ''}
                                onChange={(ev) =>
                                  shotEdit({
                                    blocking: {
                                      ...s.blocking,
                                      roles: s.blocking!.roles.map((a) =>
                                        a.actor === id
                                          ? {
                                              ...a,
                                              coat: (ev.target.value || undefined) as
                                                | keyof typeof coatColors
                                                | undefined,
                                            }
                                          : a,
                                      ),
                                    },
                                  })
                                }
                              >
                                <option value="">沿用造型</option>
                                {Object.entries(coatColors).map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                          {cue && (
                            <Field title={role.name + '的道具'}>
                              <select
                                value={cue.prop}
                                disabled={['wave', 'open', 'read'].includes(cue.gesture)}
                                onChange={(ev) =>
                                  set(cue.gesture, ev.target.value as keyof typeof props)
                                }
                              >
                                {Object.entries(props).map(([k, v]) => (
                                  <option
                                    key={k}
                                    value={k}
                                    disabled={
                                      k === 'none' &&
                                      ['hold', 'offer', 'receive'].includes(cue.gesture)
                                    }
                                  >
                                    {v}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                        </div>
                      )
                    })}
                  </details>
                )}
                <Text
                  title="开始状态"
                  value={s.start}
                  max={500}
                  onChange={(start) => shotEdit({ start })}
                />
                <Text
                  title="结束状态"
                  value={s.end}
                  max={500}
                  onChange={(end) => shotEdit({ end })}
                />
              </>
            )}
            {tab === '对白' && (
              <>
                <Field title="发声角色">
                  <select
                    value={s.speaker ?? ''}
                    onChange={(ev) => shotEdit({ speaker: ev.target.value || undefined })}
                  >
                    <option value="">旁白 · {voiceOptions[0][1]}</option>
                    {p.cast.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {voiceOptions.find((v) => v[0] === c.voice)?.[1]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Text
                  title="台词"
                  value={s.line}
                  rows={4}
                  max={1000}
                  placeholder="写下角色说的话"
                  onChange={(line) => shotEdit({ line })}
                />
                {p.cast.find((c) => c.id === s.speaker)?.voice.startsWith('qwen:') && (
                  <>
                    <Text
                      title="表演提示"
                      value={s.delivery ?? ''}
                      max={300}
                      placeholder="如，停顿片刻，轻声告别"
                      rows={2}
                      onChange={(delivery) => shotEdit({ delivery })}
                    />
                    <small>本机 Qwen3-TTS，155 为原速。调整语速后生成新版本。</small>
                  </>
                )}
                <Dial
                  title="语速"
                  value={s.rate}
                  min={80}
                  max={280}
                  unit=""
                  set={(rate) => shotEdit({ rate })}
                />
                <button
                  className="outline"
                  disabled={!s.line.trim()}
                  onClick={() => void perform('speech', { episode: e.id, shot: s.id })}
                >
                  <Mic />
                  生成试音
                </button>
                <FileChoice
                  title="使用录音"
                  files={media}
                  kind={['audio']}
                  value={s.voice}
                  change={(voice) => shotEdit({ voice, recording: undefined })}
                />
                {s.voice && (
                  <>
                    <Audition studio={studio} id={s.voice} />
                    <Dial
                      title="音量"
                      value={s.voiceGain}
                      set={(voiceGain) => shotEdit({ voiceGain })}
                    />
                  </>
                )}
                <div className="vp-pair">
                  <Frames
                    title="起始延迟"
                    value={s.delay}
                    change={(delay) => shotEdit({ delay })}
                  />
                  <Frames
                    title="字幕长度"
                    value={s.captionFrames ?? 0}
                    change={(captionFrames) =>
                      shotEdit({ captionFrames: captionFrames || undefined })
                    }
                  />
                </div>
                <small>长度为 0 时跟随录音或镜长，可跨镜。</small>
                <Text
                  title="字幕文本"
                  placeholder={s.line || '默认跟随台词'}
                  rows={2}
                  value={s.caption ?? ''}
                  max={1000}
                  onChange={(caption) => shotEdit({ caption: caption || undefined })}
                />
                {s.recording &&
                  state.jobs.some((j) => j.id === s.recording && sourceChanged(p, s, j)) && (
                    <p className="vp-review-note">
                      当前录音与最新台词或声音设置不同。请重新试音，或试听后确认保留。
                    </p>
                  )}
                <h4>试音版本</h4>
                {state.jobs
                  .filter((j) => j.target === s.id && j.method === 'speech' && j.media)
                  .map((j) => (
                    <div key={j.id} className="vp-take">
                      <small>
                        {j.provider} · {seconds(media.find((a) => a.id === j.media)?.frames ?? 0)}{' '}
                        秒 · {new Date(j.created).toLocaleTimeString()}{' '}
                        {sourceChanged(p, s, j) ? ' · 已过期' : ''}
                      </small>
                      <Audition studio={studio} id={j.media!} />
                      <button
                        disabled={s.voice === j.media || sourceChanged(p, s, j)}
                        onClick={() => {
                          const recording = media.find((a) => a.id === j.media)
                          if (recording) shotEdit(bindMedia(recording, s, j))
                        }}
                      >
                        {s.voice === j.media ? '使用中' : '采用录音'}
                      </button>
                    </div>
                  ))}
              </>
            )}
            {tab === '镜头' && <Writer studio={studio} key={s.id} shot={s} />}
            {tab === '生成' && generate}
          </fieldset>
        </>
      )}
    </div>
  )
}

export function Mix({ studio }: { studio: Studio }) {
  const { state, e, edit } = studio
  if (!e || !state) return null
  function change(id: string, patch: Partial<Sound>) {
    edit((p) =>
      Object.assign(
        p.episodes.find((t) => t.id === e!.id)!.sounds.find((x) => x.id === id)!,
        patch,
      ),
    )
  }
  return (
    <div className="vp-pad">
      <h4>
        <Volume2 />
        背景音与音效
      </h4>
      <Effects key={studio.selected?.id} st={studio} />
      <small>混音在整集草片与成片中试听。时长按帧对齐。</small>
      <FileChoice
        title="添加音轨"
        files={state.assets}
        kind={['audio']}
        empty="选择已导入的音频"
        change={(id) => {
          const file = state.assets.find((a) => a.id === id)
          if (!file) return
          edit((p) =>
            p.episodes
              .find((t) => t.id === e.id)!
              .sounds.push({
                id: uid(),
                role: 'music',
                asset: file.id,
                offset: 0,
                trim: 0,
                gain: 40,
                frames: Math.min(file.frames ?? 1, duration(e) || 100),
                loop: false,
                fade: 0,
              }),
          )
        }}
      />
      {e.sounds.map((a) => (
        <div className="vp-take" key={a.id}>
          <div className="vp-toolbar">
            <b className="cut">{state.assets.find((t) => t.id === a.asset)?.name}</b>
            <button
              title="移除音轨"
              onClick={() =>
                edit((p) => {
                  const ep = p.episodes.find((t) => t.id === e.id)!
                  ep.sounds = ep.sounds.filter((t) => t.id !== a.id)
                })
              }
            >
              <Trash2 />
            </button>
          </div>
          <Audition studio={studio} id={a.asset} />
          <FileChoice
            title="音频来源"
            files={state.assets}
            kind={['audio']}
            value={a.asset}
            change={(asset) => {
              if (asset) change(a.id, { asset })
            }}
          />
          <div className="vp-pair">
            <Field title="类别">
              <select
                value={a.role}
                onChange={(ev) => change(a.id, { role: ev.target.value as Sound['role'] })}
              >
                <option value="music">配乐</option>
                <option value="fx">音效</option>
                <option value="dialogue">对白</option>
              </select>
            </Field>
            <Field title="锚点">
              <select
                value={a.anchor ?? ''}
                onChange={(ev) => change(a.id, { anchor: ev.target.value || undefined })}
              >
                <option value="">片头</option>
                {e.shots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </Field>
            <Frames title="延迟" value={a.offset} change={(offset) => change(a.id, { offset })} />
            <Frames
              title="长度"
              value={a.frames}
              min={1}
              change={(frames) => change(a.id, { frames })}
            />
            <Frames title="入点" value={a.trim} change={(trim) => change(a.id, { trim })} />
            <Frames title="淡入淡出" value={a.fade} change={(fade) => change(a.id, { fade })} />
          </div>
          <Dial title="音量" value={a.gain} set={(gain) => change(a.id, { gain })} />
          <label>
            <input
              type="checkbox"
              checked={a.loop}
              onChange={(ev) => change(a.id, { loop: ev.target.checked })}
            />{' '}
            循环
          </label>
        </div>
      ))}
      {!e.sounds.length && (
        <button className="outline" onClick={() => void studio.perform('import')}>
          <Plus />
          导入音频
        </button>
      )}
    </div>
  )
}
