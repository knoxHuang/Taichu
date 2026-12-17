import { useState } from 'react'
import { Impact } from './Workflow.tsx'
import { History } from 'lucide-react'
import type { Project } from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'
import { Field } from './Fields.tsx'

const names: Record<string, string> = {
  aliases: '角色别名',
  storyOrder: '故事顺序',
  blocking: '人物调度',
  beats: '关键情节',
  palette: '绘本色调',
  continuity: '道具与状态',
  memory: '跨集记忆',
  aspect: '画幅',
  resolution: '成片短边',
  grade: '全剧调色',
  burn: '烧录字幕',
  name: '名称',
  idea: '梗概',
  style: '风格',
  script: '剧本',
  title: '镜名',
  look: '外观与服装',
  voice: '声音',
  reference: '参考图',
  description: '空间与道具',
  location: '场景',
  cast: '出场人',
  framing: '景别',
  movement: '运镜',
  action: '动作',
  acceptance: '验收标准',
  start: '开始状态',
  end: '结束状态',
  prompt: '提示词',
  media: '画面',
  take: '画面候选',
  locked: '锁定',
  frames: '时长（帧）',
  trim: '入点（帧）',
  originalGain: '原声',
  fit: '适配方式',
  line: '台词',
  speaker: '发声人',
  recording: '录音版本',
  voiceGain: '音量',
  delay: '延迟（帧）',
  caption: '字幕',
  captionFrames: '字幕帧数',
  rate: '语速',
  delivery: '表演提示',
  role: '类型',
  asset: '音频',
  anchor: '位置',
  offset: '偏移（帧）',
  gain: '音量',
  loop: '循环',
  fade: '淡化（帧）',
  levels: '逐镜音量',
  note: '拍摄设定',
  batch: '批次上限',
  enabled: '显示',
  size: '字号',
  bottom: '底部留白',
  color: '颜色',
}
type Row = { name: string; value: string }
function fields(p: Project) {
  const rows = new Map<string, Row>()
  const add = (prefix: string, owner: string, data: object) => {
    for (const [key, value] of Object.entries(data)) {
      if (names[key] && value !== undefined)
        rows.set(prefix + '.' + key, {
          name: owner + ' · ' + names[key],
          value:
            key === 'continuity' ||
            key === 'beats' ||
            key === 'blocking' ||
            key === 'memory' ||
            key === 'levels' ||
            key === 'note' ||
            key === 'acceptance'
              ? JSON.stringify(value)
              : Array.isArray(value)
                ? value.join('、')
                : typeof value === 'boolean'
                  ? value
                    ? '是'
                    : '否'
                  : String(value),
        })
    }
  }
  add('film', '全剧', {
    name: p.name,
    memory: p.memory,
    palette: p.palette,
    idea: p.idea,
    style: p.style,
    batch: p.budget.batch,
    aspect: p.aspect ?? '9:16',
    resolution: p.resolution ?? 1080,
    grade: p.grade ?? 'original',
    fit: p.fit ?? 'cover',
  })
  add('captions', '字幕', p.captions)
  p.cast.forEach((c) => add(c.id, '角色 ' + c.name, c))
  p.locations.forEach((l) => add(l.id, '场景 ' + l.name, l))
  p.episodes.forEach((e, i) => {
    const label = '第 ' + (i + 1) + ' 集'
    add(e.id, label, e)
    e.shots.forEach((s, j) => {
      const name = label + ' / ' + s.title
      rows.set(s.id, { name: name + ' · 位置', value: label + ' 第 ' + (j + 1) + ' 镜' })
      add(s.id, name, s)
    })
    e.sounds.forEach((a, j) => add(a.id, label + ' / 音轨 ' + (j + 1), a))
  })
  return rows
}
export function Versions({ studio }: { studio: Studio }) {
  const { p, state, perform, busy, draft, edit } = studio
  const [old, select] = useState<{ id: number; doc: Project }>()
  const list = state?.versions ?? []
  if (!p || !state) return null
  const before = fields(p),
    after = old && fields(old.doc)
  const changed = after
    ? [...new Set([...before.keys(), ...after.keys()])].filter(
        (k) => before.get(k)?.value !== after.get(k)?.value,
      )
    : []
  function label(row?: Row) {
    if (!row) return '—'
    const a = state?.assets.find((a) => a.id === row.value)
    if (a) return a.name + ' · ' + a.id.slice(0, 7)
    return row.value || '空'
  }
  const describe = (text: string) =>
    text.length <= 140 ? (
      text
    ) : (
      <details>
        <summary>{text.slice(0, 60)}…</summary>
        {text}
      </details>
    )
  async function load(id: number) {
    const version = await perform('version', id)
    if (version?.preview) select({ id, doc: version.preview as Project })
  }
  const priorShot = old?.doc.episodes
    .find((e) => e.id === studio.e?.id)
    ?.shots.find((s) => s.id === studio.selected?.id)
  const canRestore =
    !!priorShot &&
    !studio.selected?.locked &&
    changed.some((k) => k.startsWith(priorShot.id + '.') && !k.endsWith('.locked'))
  function restoreShot() {
    if (!old || !canRestore || !priorShot || draft || busy) return
    const episode = studio.e!.id
    if (
      !confirm(
        '只恢复「' +
          priorShot.title +
          '」的画面、对白与镜头参数？保留现有镜序、独立音轨、共享设定和其他镜头。',
      )
    )
      return
    edit((doc) => {
      const list = doc.episodes.find((e) => e.id === episode)!.shots
      const index = list.findIndex((s) => s.id === priorShot.id)
      if (index < 0 || list[index].locked) throw Error('当前镜头已变化。')
      list[index] = { ...structuredClone(priorShot), locked: list[index].locked }
    })
    void perform()
  }
  function restore() {
    if (!old || draft || busy || !changed.length) return
    if (
      !confirm(
        '将整个工程恢复到版本 ' + old.id + '？这会新增一个可撤销版本，所有媒体和任务仍保留。',
      )
    )
      return
    edit((doc) => {
      for (const key of Object.keys(doc) as (keyof Project)[]) Reflect.deleteProperty(doc, key)
      Object.assign(doc, structuredClone(old.doc))
    })
    void perform()
  }
  return (
    <div className="vp-form">
      <h2>版本记录</h2>
      <p>选择最近 100 次保存中的一版，比较全剧变化。撤销后另存的分支也会保留。</p>
      <Field title="保存版本">
        <select
          aria-label="保存版本"
          value={old?.id ?? ''}
          onChange={(ev) => void load(+ev.target.value)}
          disabled={busy}
        >
          <option value="" disabled>
            选择要比较的版本
          </option>
          {list.map((v) => (
            <option key={v.id} value={v.id}>
              版本 {v.id}　{new Date(v.at).toLocaleString()}
              {v.current ? ' · 当前' : ''}
              {v.parent ? '　来自 ' + v.parent : ''}
            </option>
          ))}
        </select>
      </Field>
      {old && after && (
        <>
          <Impact before={old.doc} next={p} studio={studio} />
          {(['cast', 'locations'] as const).map((kind) =>
            old.doc[kind].map((entry) => {
              const current = p[kind].find((x) => x.id === entry.id)
              if (!current || JSON.stringify(current) === JSON.stringify(entry)) return null
              return (
                <button
                  key={entry.id}
                  className="outline"
                  disabled={busy || !!draft}
                  onClick={() => {
                    if (
                      !confirm(
                        '只恢复「' +
                          entry.name +
                          '」的共享设定？关联画面与配音保持原样，请在清单中复核。',
                      )
                    )
                      return
                    edit((doc) => {
                      const list = doc[kind]
                      const index = list.findIndex((x) => x.id === entry.id)
                      if (index >= 0) list[index] = structuredClone(entry)
                    })
                    void perform()
                  }}
                >
                  只恢复{kind === 'cast' ? '角色' : '场景'} · {entry.name}
                </button>
              )
            }),
          )}
          <div className="vp-toolbar">
            <strong>共 {changed.length} 项变化</strong>
            <div className="grow" />
            {priorShot && (
              <button
                className="outline"
                disabled={!canRestore || busy || !!draft}
                onClick={restoreShot}
              >
                只恢复当前镜头
              </button>
            )}
            <button
              disabled={busy || !changed.length || !!draft}
              className="outline"
              onClick={restore}
            >
              <History />
              恢复为新版本
            </button>
          </div>
          {draft && <p>请保存或撤销当前草稿后再恢复。</p>}
          <div className="vp-change">
            <b>内容</b>
            <b>{draft ? '未保存草稿' : '当前版'}</b>
            <b>对照版 {old.id}</b>
          </div>
          {changed.map((k) => (
            <div key={k} className="vp-change">
              <b>{(before.get(k) ?? after.get(k))?.name}</b>
              <span>{describe(label(before.get(k)))}</span>
              <span>{describe(label(after.get(k)))}</span>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
