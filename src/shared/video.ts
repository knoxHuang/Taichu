import type { StudioAsset, StudioJob, StudioState } from './studio.ts'

// IDs, not array offsets, bind a take, dialogue and sound cues to a shot.
export const fps = 25
export const sampleRate = 48000
export const samplesPerFrame = sampleRate / fps
export const uid = () => crypto.randomUUID()
export type Character = {
  aliases?: string
  id: string
  name: string
  look: string
  voice: string
  reference?: string
}
export type Location = { id: string; name: string; description: string; reference?: string }
export type VisualNote = {
  scene: string
  costume: string
  props: string
  source: number
  quote?: string
  referenceVersion?: string
}
export type StoryMemory = {
  chapters: { name: string; text: string }[]
  identities: { name: string; aliases: string; description: string }[]
  continuity: {
    episode: string
    chapters: number[]
    time: string
    revealed: string
    state: string
  }[]
}
export const places = { station: '车站', pier: '码头', meadow: '草地', interior: '室内' } as const
export const gestures = {
  look: '看向',
  walk: '走动',
  wave: '挥手',
  hold: '手持',
  receive: '接过',
  offer: '递出',
  open: '拆信',
  read: '阅读',
} as const
export const props = { letter: '信', photo: '照片', book: '书', none: '空手' } as const
export const palettes = { daylight: '日光剪纸', indigo: '靛蓝夜景', amber: '琥珀暮色' } as const
export type Palette = keyof typeof palettes
export const coatColors = {
  red: '红',
  blue: '蓝',
  gold: '金',
  green: '绿',
  white: '白',
  black: '黑',
} as const
export type Continuity = {
  itemId?: string
  item: string
  enter: string
  leave: string
  reason: string
  at?: number
}
export type Blocking = {
  place?: keyof typeof places
  roles: {
    actor: string
    gesture: keyof typeof gestures
    prop: keyof typeof props
    coat?: keyof typeof coatColors
  }[]
}
export type Shot = {
  storyOrder?: number
  blocking?: Blocking
  continuity?: Continuity[]
  note?: VisualNote
  acceptance?: Partial<ShotCriteria>
  id: string
  title: string
  location?: string
  cast: string[]
  framing: string
  movement: string
  action: string
  start: string
  end: string
  prompt: string
  reference?: string
  media?: string
  take?: string
  locked: boolean
  frames: number
  trim: number
  originalGain: number
  fit: 'cut' | 'hold' | 'loop' | 'stretch'
  line: string
  speaker?: string
  voice?: string
  recording?: string
  voiceGain: number
  delay: number
  caption?: string
  captionFrames?: number
  rate: number
  delivery?: string
}
export type Sound = {
  id: string
  // Multipliers relative to track gain. Intervals follow the shot through a reorder.
  levels?: { shot: string; percent: number }[]
  role: 'music' | 'fx' | 'dialogue'
  asset: string
  anchor?: string
  offset: number
  trim: number
  frames: number
  gain: number
  loop: boolean
  fade: number
}
export type Episode = {
  beats?: string[]
  id: string
  name: string
  script: string
  shots: Shot[]
  sounds: Sound[]
}
export const aspectOptions = ['9:16', '16:9', '1:1', '4:5', '4:3'] as const
export type Aspect = (typeof aspectOptions)[number]
export function dimensions(aspect: Aspect = '9:16', shortSide = 1080, multiple = 2) {
  const [x, y] = aspect.split(':').map(Number)
  const step = shortSide / Math.min(x, y) / multiple
  return { width: multiple * Math.round(step * x), height: multiple * Math.round(step * y) }
}
// The workbench snapshot is validated by VideoPack before a revision is written.
export type WorkbenchLibrary = {
  projects: { id: string; name: string; ratio: Aspect; [field: string]: unknown }[]
  episodeId: string | null
}
export type Project = {
  workbench?: WorkbenchLibrary
  memory?: StoryMemory
  palette?: Palette
  aspect?: Aspect
  resolution?: 720 | 1080
  grade?: 'original' | 'cool' | 'warm'
  fit?: 'cover' | 'contain'
  format: 1
  name: string
  idea: string
  style: string
  cast: Character[]
  locations: Location[]
  episodes: Episode[]
  captions: {
    size: number
    bottom: number
    color: 'white' | 'yellow'
    enabled: boolean
    burn?: boolean
  }
  budget: { limit: number; shotLimit: number; batch: number }
}
export type Draft = {
  name: string
  script: string
  shots: {
    title: string
    framing: string
    movement: string
    action: string
    line: string
    speaker: string
    seconds: number
  }[]
}
export const scopes = {
  shot: '当前镜头',
  dialogue: '当前对白',
  range: '本集时间范围',
  episode: '当前剧集',
  cast: '角色',
  location: '场景',
  series: '整部短剧',
} as const
export type DirectorScope = {
  episode: string
  scope: keyof typeof scopes
  focus?: string
  start?: number
  end?: number
}
export const editable = {
  seconds: '时长（秒）',
  movement: '运镜',
  action: '动作与表演',
  line: '台词',
  delivery: '配音提示',
  delay: '对白延迟（秒）',
} as const
export type DirectorReply = {
  answer: string
  edits: {
    shot: string
    field: keyof typeof editable
    before: string | number
    after: string | number
    label: string
  }[]
}
export function directorRange(p: Project, selection: DirectorScope) {
  const { scope, episode, focus, start = 0, end = 0 } = selection
  return p.episodes.flatMap((e, n) => {
    if (!['series', 'cast', 'location'].includes(scope) && e.id !== episode) return []
    return timeline(e)
      .filter((row) => {
        const s = row.shot
        switch (scope) {
          case 'shot':
          case 'dialogue':
            return s.id === focus
          case 'cast':
            return !!focus && (s.cast.includes(focus) || s.speaker === focus)
          case 'location':
            return !!focus && s.location === focus
          case 'range':
            return row.end > start && row.start < end
          default:
            return true
        }
      })
      .map((row) => ({
        ...row,
        label: '第 ' + (n + 1) + ' 集 · 第 ' + (row.index + 1) + ' 镜 · ' + row.shot.title,
        partial: scope === 'range' && (row.start < start || row.end > end),
      }))
  })
}
// SQLite returns both collections newest first. Import jobs are inserted in the user's
// selection order, whereas asset commits can race. A repair must not move a source.
export function importedMedia(assets: StudioAsset[], jobs: StudioJob[]) {
  const order = new Map<string, number>()
  for (let i = jobs.length - 1; i >= 0; i--) {
    const j = jobs[i]
    if (j.method === 'import' && j.phase === 'ready' && j.media && !order.has(j.media))
      order.set(j.media, order.size)
  }
  return assets
    .filter((a) => !a.internal && a.origin === '本机导入' && a.kind !== 'subtitle')
    .reverse()
    .sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
}
export type VideoJob = StudioJob
export const voiceOptions = [
  ['Tingting', '婷婷 · 普通话'],
  ['Eddy (中文（中国大陆）)', 'Eddy · 普通话'],
  ['Grandpa (中文（中国大陆）)', 'Grandpa · 普通话'],
  ['Flo (中文（中国大陆）)', 'Flo · 普通话'],
  ['Meijia', '美佳 · 中文'],
  ['Samantha', 'Samantha · 英语'],
  ['qwen:serena', 'Qwen · Serena'],
  ['qwen:uncle_fu', 'Qwen · 福叔'],
  ['qwen:vivian', 'Qwen · Vivian'],
  ['qwen:ryan', 'Qwen · Ryan'],
] as const
export function bindMedia(file: StudioAsset | undefined, s: Shot, job?: StudioJob): Partial<Shot> {
  if (file?.kind === 'audio')
    return { voice: file.id, recording: job?.id ?? (s.voice === file.id ? s.recording : undefined) }
  if (file && !job && s.media === file.id) return { media: file.id, take: s.take }
  return {
    media: file?.id,
    take: job?.id,
    trim: 0,
    fit: file?.frames && file.frames < s.frames ? 'hold' : 'cut',
  }
}
export function shot(n: number): Shot {
  return {
    id: uid(),
    title: '镜头 ' + String(n).padStart(2, '0'),
    framing: '中景',
    movement: '固定',
    cast: [],
    action: '',
    prompt: '',
    start: '',
    end: '',
    locked: false,
    frames: 100,
    trim: 0,
    fit: 'cut',
    originalGain: 100,
    line: '',
    delay: 0,
    voiceGain: 100,
    rate: 155,
  }
}
export function episode(n: number): Episode {
  return {
    id: uid(),
    name: '第 ' + String(n).padStart(2, '0') + ' 集',
    script: '',
    shots: [],
    sounds: [],
  }
}
export function project(name: string): Project {
  return {
    format: 1,
    name,
    idea: '',
    style: '',
    cast: [],
    locations: [],
    episodes: [episode(1)],
    captions: { size: 46, bottom: 12, color: 'white', enabled: true },
    budget: { limit: 0, shotLimit: 0, batch: 3 },
  }
}
export function seconds(frames: number) {
  return +(frames / fps).toFixed(2)
}
export function clock(frame: number) {
  const f = Math.max(0, Math.floor(frame))
  return [Math.floor(f / (60 * fps)), Math.floor(f / fps) % 60, f % fps]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
}
export function timeline(e: Episode) {
  let t = 0
  return e.shots.map((shot, index) => {
    const start = t
    t += shot.frames
    return { shot, index, start, end: t }
  })
}
export const duration = (e: Episode) => e.shots.reduce((s, c) => s + c.frames, 0)
export function roughDraftIssue(e: Episode, picture?: 'wan' | 'assets' | 'local') {
  if (!e.shots.length || e.shots.length > 8)
    return '有声草片支持本集一至八镜。'
  if (e.shots.some((s) => s.locked)) return '请先解锁本集的镜头。'
  if (e.shots.some((s) => !s.title.trim() || (!s.action.trim() && !s.prompt.trim() && !s.media)))
    return '请为本集每个镜头填写镜名和画面描述，或绑定画面素材。'
  if (picture === 'wan' && e.shots.some((s) => s.frames > 126))
    return 'Wan 单镜最多 5.04 秒。请先缩短对应镜头。'
}
export function findShot(p: Project, id: string) {
  for (const e of p.episodes) {
    const s = e.shots.find((x) => x.id === id)
    if (s) return { episode: e, shot: s }
  }
}
export function visualInputs(p: Project, s: Shot) {
  const loc = p.locations.find((x) => x.id === s.location)
  return JSON.stringify([
    ...(p.aspect && p.aspect !== '9:16' ? [p.aspect] : []),
    p.style,
    s.framing,
    s.movement,
    s.start,
    s.end,
    s.action,
    s.prompt,
    ...(s.note ? [s.note] : []),
    ...(s.blocking ? [s.blocking] : []),
    ...(s.continuity ? [s.continuity] : []),
    ...(s.storyOrder === undefined ? [] : [s.storyOrder]),
    ...(p.palette ? [p.palette] : []),
    s.reference ?? null,
    s.frames,
    loc ? [loc.id, loc.name, loc.description, loc.reference ?? null] : null,
    s.cast.map((id) => {
      const c = p.cast.find((x) => x.id === id)
      return [id, c?.name, c?.look, c?.reference ?? null, ...(c?.aliases ? [c.aliases] : [])]
    }),
  ])
}
export type Reference = 'shot' | 'cast' | 'location' | 'none'
export function referenceImage(p: Project, s: Shot, kind: Reference) {
  if (kind === 'shot') return s.reference
  if (kind === 'cast')
    return s.cast.map((id) => p.cast.find((c) => c.id === id)?.reference).find(Boolean)
  if (kind === 'location') return p.locations.find((l) => l.id === s.location)?.reference
}
// Preserve old job fingerprints. New ones include only the image actually sent.
export function generationInputs(p: Project, s: Shot, reference: Reference) {
  return (
    'v2:' +
    JSON.stringify([
      p.aspect ?? '9:16',
      direction(p, s),
      s.frames,
      reference,
      referenceImage(p, s, reference) ?? null,
    ])
  )
}
export function blockingText(p: Project, s: Shot) {
  return (
    s.blocking?.roles.map((a) =>
      [
        p.cast.find((c) => c.id === a.actor)?.name,
        gestures[a.gesture],
        props[a.prop],
        a.coat && coatColors[a.coat] + '衣',
      ]
        .filter(Boolean)
        .join(' '),
    ) ?? []
  )
}
export function direction(p: Project, s: Shot) {
  const loc = p.locations.find((l) => l.id === s.location)
  return [
    p.style,
    p.palette && palettes[p.palette],
    ...stateText(s),
    loc && [loc.name, loc.description].join(' '),
    ...s.cast.map((id) => p.cast.find((c) => c.id === id)).map((c) => c && c.name + ' ' + c.look),
    s.framing,
    s.movement,
    s.start,
    s.action,
    s.end,
    s.prompt,
    s.note?.costume,
    s.note?.props,
    s.blocking?.place && places[s.blocking.place],
    ...blockingText(p, s),
  ]
    .filter(Boolean)
    .join('。')
}
export const wanSizes = [288, 384, 448, 576] as const
export function wanFrames(s: Shot) {
  return Math.max(17, Math.min(121, Math.ceil(((24 * s.frames) / fps - 1) / 4) * 4 + 1))
}
export function voiceInputs(p: Project, s: Shot) {
  return JSON.stringify([
    s.speaker ?? null,
    p.cast.find((x) => x.id === s.speaker)?.voice ?? voiceOptions[0][0],
    s.rate,
    ...(s.delivery ? [s.delivery] : []),
    s.line,
  ])
}
export function sourceChanged(p: Project, s: Shot, j: VideoJob) {
  const before = j.recipe?.inputs
  if (j.phase !== 'ready' || j.target !== s.id) return true
  if (before?.startsWith('v2:')) {
    const ref = j.recipe?.request?.reference
    if (ref !== 'shot' && ref !== 'cast' && ref !== 'none' && ref !== 'location') return true
    return before !== generationInputs(p, s, ref)
  }
  return !!before && before !== (j.method === 'speech' ? voiceInputs(p, s) : visualInputs(p, s))
}
export function motionNote(j: StudioJob) {
  const change = (j.output as { change?: { peak?: number; frame?: number } } | undefined)?.change
  return typeof change?.peak === 'number' && change.peak >= 25 && Number.isSafeInteger(change.frame)
    ? '源片第 ' + (change.frame! + 1) + ' 帧附近明暗变化较大，请检查是否跳镜。'
    : undefined
}
export function cueText(s: Shot) {
  return s.caption ?? s.line
}
export function cues(e: Episode, assets: StudioAsset[]) {
  const index = new Map(assets.map((a) => [a.id, a]))
  return timeline(e).flatMap(({ shot: s, start }) => {
    const text = cueText(s).trim()
    if (!text) return []
    const length =
      s.captionFrames ??
      (s.voice ? index.get(s.voice)?.frames : undefined) ??
      Math.max(1, s.frames - s.delay)
    return [{ start: start + s.delay, end: start + s.delay + length, text, id: s.id }]
  })
}
export type Finding = { id?: string; level: 'error' | 'review'; message: string }
export const stateText = (s: Shot) =>
  (s.continuity ?? []).map(
    (x) =>
      x.item +
      '（' +
      x.enter +
      ' → ' +
      x.leave +
      '）' +
      (x.at !== undefined ? '第 ' + x.at + ' 帧' : '') +
      (x.reason ? ' · ' + x.reason : ''),
  )
export function roleNames(c: Character) {
  return [
    c.name,
    ...(c.aliases
      ?.split(/[、，,]/)
      .map((s) => s.trim())
      .filter(Boolean) ?? []),
  ]
}

export function storyRows(p: Project) {
  let n = 0
  return p.episodes
    .flatMap((ep) =>
      ep.shots.map((shot, index) => {
        n++
        return { ep, shot, index, order: shot.storyOrder ?? n }
      }),
    )
    .sort((a, b) => a.order - b.order)
}

export function propKey(x: Continuity) {
  return x.itemId ? 'id:' + x.itemId : 'name:' + x.item
}

// Playback order and story time are independent. A legacy name never aliases an explicit ID.
export function previousStates(p: Project) {
  type Fact = { shot: string; state: string; label: string }
  const prior = new Map<string, Fact>()
  const inputs = new Map<string, Map<string, Fact>>()
  for (const { ep, shot, index } of storyRows(p)) {
    if (!shot.continuity?.length) continue
    const seen = new Map<string, Fact>()
    for (const x of shot.continuity) {
      const key = propKey(x)
      const last = prior.get(key)
      if (last) seen.set(key, last)
      prior.set(key, {
        shot: shot.id,
        state: x.leave,
        label: ep.name + ' 第 ' + (index + 1) + ' 镜',
      })
    }
    inputs.set(shot.id, seen)
  }
  return inputs
}

// Only compare declared facts. Image left/right can reverse across camera cuts.
export function storyChecks(p: Project, e: Episode): Finding[] {
  const warnings: Finding[] = []
  function warn(message: string, id?: string) {
    warnings.push({ level: 'review', id, message })
  }
  const prior = previousStates(p)
  for (const s of e.shots) {
    for (const x of s.continuity ?? []) {
      const a = prior.get(s.id)?.get(propKey(x))
      if (a && a.state !== x.enter && !x.reason.trim())
        warn(
          x.item +
            ' · ' +
            a.label +
            ' 结束为「' +
            a.state +
            '」，本镜开场为「' +
            x.enter +
            '」，请核对或说明变化。',
          s.id,
        )
    }
  }
  let cursor = -1,
    position = 0
  const shots = e.shots.map((s) => [s.start, s.action, s.line, s.end].join('\n'))
  for (const beat of e.beats ?? []) {
    const i = shots.findIndex(
      (x, n) => n >= cursor && x.indexOf(beat, n === cursor ? position : 0) !== -1,
    )
    if (i < 0)
      warn(
        '关键情节「' +
          beat +
          '」' +
          (shots.some((x) => x.includes(beat))
            ? '与指定顺序不符。'
            : '未在动作、台词或首尾状态中找到，请对照原文。'),
        e.shots[Math.max(cursor, 0)]?.id,
      )
    else {
      position = shots[i].indexOf(beat, i === cursor ? position : 0) + beat.length
      cursor = i
    }
  }
  return warnings
}
export function checkCut(
  p: Project,
  e: Episode,
  assets: StudioAsset[],
  jobs: VideoJob[],
): Finding[] {
  const rows: Finding[] = storyChecks(p, e)
  const index = new Map(assets.map((a) => [a.id, a]))
  const length = duration(e)
  const add = (level: Finding['level'], message: string, id?: string) =>
    rows.push({ level, message, id })
  if (!length) add('error', '请先添加镜头。')
  let priorVoice = 0
  for (const { shot: s, start, index: i } of timeline(e)) {
    const a = s.media && index.get(s.media)
    if (!a) add('error', '尚未采用画面。', s.id)
    else if (a.kind === 'video') {
      if (s.fit === 'hold' && a.frames !== undefined && s.trim + s.frames > a.frames)
        add(
          'review',
          '末尾使用停帧补足 ' + (s.trim + s.frames - a.frames) + ' 帧，请核对动作是否完整。',
          s.id,
        )
      if (s.trim >= (a.frames ?? 0)) add('error', '入点超出源片。', s.id)
      else if (s.frames + s.trim > (a.frames ?? 0) && s.fit === 'cut')
        add('error', '源片不足，请缩短镜头或明确选择补足方式。', s.id)
      if (s.fit === 'loop' && s.trim !== 0) add('error', '循环素材的入点需设为 0。', s.id)
      if (s.fit === 'stretch' && s.originalGain && a.hasAudio)
        add('error', '变速前请将原声静音，或使用独立音轨。', s.id)
    }
    if (!s.voice && s.line.trim()) add('review', '对白尚未关联录音，将只显示字幕。', s.id)
    for (const jobId of [s.take, s.recording]) {
      const job = jobs.find((j) => j.id === jobId)
      const warning = job && motionNote(job)
      if (warning) add('review', warning, s.id)
      if (job && sourceChanged(p, s, job))
        add(
          'review',
          job.method === 'speech'
            ? '台词或声音已变化，需重新配音或核对。'
            : '生成依据已变化，保留原画面待复核。',
          s.id,
        )
    }
    if (s.voice) {
      const audio = index.get(s.voice)
      const end = start + s.delay + (audio?.frames ?? 0)
      if (start + s.delay < priorVoice) add('review', '与前一句对白重叠。', s.id)
      if (end > length) add('error', '对白超过片尾，请延长镜头或更换录音。', s.id)
      else if (end > start + s.frames) add('review', '对白跨镜播放，请试听衔接。', s.id)
      priorVoice = Math.max(priorVoice, end)
    }
    const previous = e.shots[i - 1]
    if (
      previous?.end &&
      s.start &&
      s.start !== previous.end &&
      s.location === previous.location &&
      !/反打|换机位|转场/.test(s.movement + ' ' + s.framing)
    )
      add('review', '上一镜的结束状态与本镜开场不同，请检查连续性。', s.id)
  }
  let last = 0
  if (p.captions.enabled)
    for (const cue of cues(e, assets)) {
      if (cue.end > length) add('error', '字幕超出片尾。', cue.id)
      if (cue.start < last) add('error', '字幕时间重叠。', cue.id)
      if (cue.text.length > 38) add('review', '字幕较长，建议分句或拆镜。', cue.id)
      last = cue.end
    }
  for (const a of e.sounds) {
    const at = timeline(e).find((x) => x.shot.id === a.anchor)?.start ?? 0
    const file = index.get(a.asset)
    if (
      !file ||
      a.trim >= (file.frames ?? 0) ||
      (!a.loop && a.trim + a.frames > (file.frames ?? 0))
    )
      add('error', '音频入出点超出素材。', a.anchor)
    if (at + a.offset + a.frames > length) add('error', '音轨超出片尾，请调整时长。', a.anchor)
  }
  return rows
}
export function fromDraft(p: Project, e: Episode, draft: Draft) {
  const next = structuredClone(p)
  const target = next.episodes.find((t) => t.id === e.id)!
  if (!target.script.trim())
    target.script = [
      draft.script,
      ...draft.shots.map(
        (x) => x.title + '　' + x.action + (x.line ? '\n' + x.speaker + '「' + x.line + '」' : ''),
      ),
    ].join('\n\n')
  target.shots = draft.shots.map((x, i) => {
    const s = shot(i + 1)
    const name = x.speaker.trim()
    let role = next.cast.find((c) => c.name === name)
    if (name && x.line && !role) {
      role = { id: uid(), name, look: '', voice: voiceOptions[next.cast.length % 2]![0] }
      next.cast.push(role)
    }
    return {
      ...s,
      title: x.title,
      framing: x.framing,
      movement: x.movement,
      action: x.action,
      line: x.line,
      frames: Math.round(x.seconds * fps),
      speaker: role?.id,
      cast: role ? [role.id] : [],
    }
  })
  target.sounds = []
  return next
}
export function splitShot(e: Episode, id: string, at: number) {
  const i = e.shots.findIndex((s) => s.id === id)
  const first = e.shots[i]
  if (!first || first.locked || at <= 0 || at >= first.frames || first.fit !== 'cut')
    throw Error('请在未锁定、原速镜头的内部拆分。')
  const second = {
    ...first,
    take: undefined,
    id: uid(),
    title: first.title.slice(0, 114) + ' · 后段',
    trim: first.trim + at,
    frames: first.frames - at,
    start: '',
    continuity: first.continuity?.map((x) => {
      const change = x.at ?? Math.floor(first.frames / 2)
      return {
        ...x,
        enter: change < at ? x.leave : x.enter,
        at: change < at ? undefined : change - at,
        reason: '',
      }
    }),
  }
  if (first.continuity)
    first.continuity = first.continuity.map((x) => {
      const change = x.at ?? Math.floor(first.frames / 2)
      return change < at ? { ...x, at: change } : { ...x, leave: x.enter, at: undefined }
    })
  first.frames = at
  first.end = ''
  const noDialogue = first.delay >= at ? first : second
  if (noDialogue === first) {
    second.delay -= at
    second.recording = undefined
  } else if (!first.voice && first.captionFrames === undefined && cueText(first))
    first.captionFrames = at + second.frames - first.delay
  Object.assign(noDialogue, {
    line: '',
    voice: undefined,
    speaker: undefined,
    caption: undefined,
    captionFrames: undefined,
    recording: undefined,
    delay: 0,
  })
  for (const track of e.sounds) {
    const level = track.levels?.find((x) => x.shot === id)
    if (level) track.levels!.push({ ...level, shot: second.id })
  }
  e.shots.splice(i + 1, 0, second)
  return second.id
}

export type ProductionMode = 'plan' | 'draft' | 'auto'
export type ShotCriteria = { required: string; performance: string; preference: string }

// Defaults follow the shot. Only explicit creator overrides are saved.
export function shotCriteria(p: Project, s: Shot): ShotCriteria {
  const clauses = s.action
    .replace(/^\s*\d+(?:\s*[-–至]\s*\d+)?\s*秒[：:]?/, '')
    .match(/(?:“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|[^，。；\n])+/gu)
  const parts = (clauses ?? []).map((x) => x.trim()).filter(Boolean)
  const presentation =
    /(?:轻声|大声|低声)?说[：:]|镜头|运镜|特写|推近|拉远|景别|发丝|衣角|手指|指尖|表情|微笑|音效|拟音|配乐|听[见到]|看见|声音|[钟步风雨水]声|音乐|配音/
  const style = /光影|光线|逆光|氛围|情绪|色调|微风|风吹|阳光|意境/
  const facts = parts.filter(
    (x) =>
      !(presentation.test(x) || style.test(x)) ||
      /转身|递给|接过|挥手|打开|出镜|走向|手持|抱着|拿着|穿着/.test(x),
  )
  return {
    required: s.acceptance?.required?.trim() || facts.join('，').slice(0, 350),
    performance:
      s.acceptance?.performance?.trim() ||
      [s.framing, s.movement, ...parts.filter((x) => presentation.test(x))]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 350),
    preference:
      s.acceptance?.preference?.trim() ||
      [p.style, ...parts.filter((x) => style.test(x))].filter(Boolean).join(' · ').slice(0, 350),
  }
}
// Render decisions are evidence about a particular take, not a description of any replacement.
export function directorMemory(s: Shot, jobs: StudioJob[]) {
  if (!s.media) return
  return jobs.find(
    (j) =>
      j.phase === 'ready' &&
      j.target === s.id &&
      j.media === s.media &&
      (j.method === 'animate' || j.method === 'illustrate') &&
      j.detail?.startsWith('场记 · '),
  )?.detail
}
export type WorkItem = { shot: string; picture: boolean; voice: boolean }
export type PlotReport = {
  episode: string
  partial: boolean
  events: {
    source: string
    chapter: number
    shot: number
    quote: string
    state: '有依据' | '缺失' | '冲突' | '存疑'
  }[]
  relations: { from: number; to: number; state: '顺序成立' | '顺序相反' | '证据不足' }[]
}
export type ProductionRecord = {
  plan?: { op: string; field?: string }
  calls?: { callId: string; name: string; outcome: string }[]
  plots?: PlotReport[]
  queue?: { key: string; label: string; needs: string[]; status: string; reason?: string }[]
  rejected?: string
  passed?: boolean
  safeguard?: { episode: Episode }
  steps?: Record<string, string>
  vision?: string
  message: string
  decisions: string[]
  trace: { action: string; facts: string }[]
  candidate?: Project
  episode?: string
  phase: 'proposal' | 'working' | 'review' | 'question' | 'blocked'
  preview?: string
  final?: string
  sidecar?: string
  previous?: string
  audits?: {
    episode: string
    media: string
    job: string
    pass: number
    problems: { shot: number; frame: number; kind: string; detail: string }[]
    samples?: {
      shot: number
      frames: number[]
      target?: string
      criteria?: ShotCriteria
      checks?: { goal: string; verdict: string; evidence: string }[]
      dialogue?: string
      subtitle?: string
      heard: string
      modelJudgment?: { verdict: string; reason: string }
      incomplete?: boolean
      blind?: string
      detail?: {
        visible: string
        count: number
        people: { coat: string; hands: string; raised: string }[]
      }
      lead?: number
      mix?: { rms: number; voice?: number; margin?: number; result: string }
      observed: string
      verdict: string
      reason: string
    }[]
  }[]
  report?: string[]
  runs?: string[]
}
export function productionRecord(job: StudioJob): ProductionRecord | undefined {
  if (job.method !== 'produce' || !job.output || typeof job.output !== 'object') return
  const data = job.output as ProductionRecord
  if (
    typeof data.message !== 'string' ||
    !Array.isArray(data.decisions) ||
    !Array.isArray(data.trace)
  )
    return
  return data
}

// Keep the serializable input small and independent of property insertion order.
// An edit to another episode may advance the project without invalidating this cut.
export function renderBasis(p: Project, e: Episode) {
  return JSON.stringify([
    p.aspect ?? '9:16',
    p.resolution ?? 1080,
    p.grade ?? 'original',
    p.fit ?? 'cover',
    p.captions.size,
    p.captions.bottom,
    p.captions.color,
    p.captions.enabled,
    p.captions.burn !== false,
    e.shots.map((s) => [
      s.id,
      s.media,
      s.frames,
      s.trim,
      s.fit,
      s.originalGain,
      s.voice,
      s.voiceGain,
      s.delay,
      cueText(s),
      s.captionFrames,
    ]),
    e.sounds.map((a) => [
      a.role,
      a.asset,
      a.anchor,
      a.offset,
      a.trim,
      a.frames,
      a.gain,
      a.loop,
      a.fade,
      a.levels?.map((l) => [l.shot, l.percent]),
    ]),
  ])
}
export function approvedSample(
  p: Project,
  target: string,
  ref: string | undefined,
  jobs: StudioJob[],
) {
  if (!ref || !p.palette) return
  return jobs.find(
    (j) =>
      j.phase === 'ready' &&
      j.method === 'sampleBoard' &&
      j.target === target &&
      j.media === ref &&
      j.recipe?.request?.palette === p.palette,
  )
}
export function canDrawWithoutModel(p: Project, s: Shot, jobs: StudioJob[]) {
  return !!approvedSample(p, s.id, s.reference, jobs) || !!(s.blocking && directorMemory(s, jobs))
}
// Child renders belong to an adopted version only if this exact take survived the last pass.
export function currentRender(state: StudioState, e: Episode, j: StudioJob) {
  if (j.method !== 'render' || !j.media || j.target !== e.id || j.phase !== 'ready') return false
  const version = state.versions?.find((v) => v.current)?.id
  const unchanged =
    !!version &&
    !!state.project &&
    j.recipe?.request?.draft === false &&
    j.recipe?.request?.basis === renderBasis(state.project as Project, e)
  const adopted = state.jobs.filter(
    (j) =>
      j.method === 'produce' &&
      j.phase === 'ready' &&
      (j.adoptedRevision === state.revision ||
        (version !== undefined && j.adoptedVersion === version) ||
        (unchanged && !!j.adoptedVersion)),
  )

  if (!j.parent)
    return (
      j.base === state.revision || (version !== undefined && j.version === version) || unchanged
    )
  return adopted.some((parent) => {
    const r = productionRecord(parent)
    if (!r?.runs?.includes(j.parent!)) return false
    if (j.recipe?.request?.draft === true) return r.steps?.['rough-' + e.id] === j.id && !r.final
    return (
      r.steps?.['final-' + e.id + '-retry'] === j.id ||
      (!r.steps?.['final-' + e.id + '-retry'] && r.steps?.['final-' + e.id] === j.id)
    )
  })
}

// Interrupted work can carry a provisional still or no media yet. Never replace an
// existing take with a placeholder when handing a partial batch back to the editor.
export function handoff(project: Project, job: StudioJob, jobs: StudioJob[]) {
  const record = productionRecord(job)
  if (!record?.candidate) throw Error('没有可以接管的检查点。')
  const next = structuredClone(record.candidate)
  if (record.safeguard) {
    const initial = record.safeguard.episode
    const i = next.episodes.findIndex((e) => e.id === initial.id)
    if (i >= 0) next.episodes[i] = structuredClone(initial)
  }
  const work = job.recipe?.request?.work
  if (!Array.isArray(work)) return next
  for (const item of work) {
    const s = findShot(next, item.shot)?.shot
    const saved = findShot(project, item.shot)?.shot
    if (!s || !saved) throw Error('原镜头已失效。')
    const done = (step: string, media?: string) =>
      !!media &&
      jobs.some(
        (j) =>
          j.id === record.steps?.[step + '-' + s.id] &&
          j.phase === 'ready' &&
          j.target === s.id &&
          j.media === media,
      )
    if (item.picture && !done('video', s.media)) {
      Object.assign(s, {
        media: saved.media,
        take: saved.take,
        reference: saved.reference,
        note: saved.note,
        trim: saved.trim,
        fit: saved.fit,
      })
    }
    if (item.voice && !done('voice', s.voice)) {
      s.recording = saved.recording
      s.voice = saved.voice
    }
  }
  return next
}

// Shared by the read-only tool, the work list and the player. Only Core supplies
// the current keys. A human review never implies adoption or closes frame notes.
export function renderReview(state: StudioState, e: Episode, j: StudioJob) {
  const p = state.project as Project | undefined
  const request = j.recipe?.request
  const no = (label: string) => ({
    eligible: false,
    label,
    changed: [] as number[],
    reviewed: false,
  })
  if (j.method !== 'render' || j.target !== e.id || !p || !currentRender(state, e, j))
    return no('历史或未采用 · 待合成')
  if (request?.draft !== false) return no('草片 · 仅供预览')
  if (request.basis !== renderBasis(p, e)) return no('合成依据已变化')
  const info = j.output as {
    burned: boolean
    captions: number
    pictureKey: string
    width: number
    height: number
  }
  const size = dimensions(p.aspect, p.resolution)
  if (!info?.pictureKey || !state.reviewKeys?.[e.id]) return no('缺少依据 · 请重新合成')
  if (
    request.fit !== (p.fit ?? 'cover') ||
    size.width !== info.width ||
    size.height !== info.height ||
    (p.captions.enabled && request.burn !== (p.captions.burn !== false)) ||
    info.burned !== (p.captions.enabled && p.captions.burn !== false && info.captions > 0)
  )
    return no('其他输出规格 · 仅供对照')
  const original = request.requirements as { key?: string; shots?: string[] } | undefined
  const key = state.reviewKeys[e.id]
  const last = state.jobs.find((x) => x.method === 'reviewCut' && x.target === j.id)
  const review = last?.output as
    | { key: string; media: string; sidecar?: string; picture: string; shots?: string[] }
    | undefined
  const reviewed =
    last?.phase === 'ready' &&
    review?.key === key &&
    review.media === j.media &&
    review.sidecar === j.sidecar &&
    review.picture === info.pictureKey
  const baseline = review?.shots ?? original?.shots
  const changed = reviewed
    ? []
    : e.shots.flatMap((s, i) => (baseline?.[i] === state.reviewKeys?.[s.id] ? [] : [i + 1]))
  const label = reviewed
    ? '本版已人工复审'
    : !original?.key
      ? '旧版缺少依据 · 待复审'
      : original.key !== key || last
        ? '要求或设定变化 · 待复审'
        : '本版待人工复审'
  return { eligible: true, label, changed, reviewed }
}

// Standalone renders have a source version. A child must be the final take of an adopted run.
export function deliveryVersion(state: StudioState, episode: string, job: StudioJob) {
  if (
    job.method !== 'render' ||
    job.phase !== 'ready' ||
    job.target !== episode ||
    job.recipe?.request?.draft !== false ||
    !job.media
  )
    return
  if (!job.parent) return job.version
  return state.jobs.find((parent) => {
    if (parent.phase !== 'ready' || !parent.adoptedVersion) return false
    const record = productionRecord(parent)
    const final =
      record?.steps?.['final-' + episode + '-retry'] ?? record?.steps?.['final-' + episode]
    return final === job.id && record?.runs?.includes(job.parent!) && record.final === job.media
  })?.adoptedVersion
}

export function deliveryRender(state: StudioState, e: Episode) {
  return state.jobs.find((j) => renderReview(state, e, j).eligible)
}

export type FrameAnchor = {
  shot: string
  frame: number
  offset: number
  source?: string
  trim: number
  fit: Shot['fit']
  length: number
}

export function frameAnchor(e: Episode, frame: number): FrameAnchor | undefined {
  const row = timeline(e).find((r) => r.start <= frame && frame < r.end)
  if (!row) return
  const { shot: s, start } = row
  return {
    shot: s.id,
    frame,
    offset: frame - start,
    source: s.media,
    trim: s.trim,
    fit: s.fit,
    length: s.frames,
  }
}

export function locateFrame(e: Episode, point: FrameAnchor) {
  const row = timeline(e).find((r) => r.shot.id === point.shot)
  if (!row || !point.source || point.offset < 0 || point.offset >= row.shot.frames) return
  const s = row.shot
  if (
    s.media !== point.source ||
    s.trim !== point.trim ||
    s.fit !== point.fit ||
    s.frames !== point.length
  )
    return
  return row.start + point.offset
}

export type FrameNote = {
  episode: string
  render: string
  media: string
  shot: string
  frame: number
  status: '通过' | '待改'
  text: string
  anchor?: FrameAnchor
}
export type FrameEvidence = {
  note: string
  episode: string
  render: string
  key: string
  media: string
  sidecar?: string
  picture: string
  anchor: FrameAnchor
  reason: string
  decision: string | null
}
export type FrameDecision = {
  evidence: string
  verdict: '关闭' | '退回' | '例外'
  reason: string
}

// Jobs are returned newest first. Evidence and author decisions have separate heads.
export function frameThreads(state: StudioState, e: Episode, render?: StudioJob) {
  const jobs = state.jobs
  const threads = []
  for (const job of jobs) {
    if (job.method !== 'markFrame' || job.phase !== 'ready') continue
    const note = job.output as FrameNote
    if (note.episode !== e.id || note.status !== '待改') continue
    const proof = jobs.find((j) => j.method === 'reviewFrame' && j.target === job.id)
    const decision = jobs.find((j) => j.method === 'decideFrame' && j.target === job.id)
    const evidence = proof?.phase === 'ready' ? (proof.output as FrameEvidence) : undefined
    const choice = decision?.phase === 'ready' ? (decision.output as FrameDecision) : undefined
    const current = !!(
      render &&
      evidence &&
      evidence.render === render.id &&
      evidence.media === render.media &&
      evidence.sidecar === render.sidecar &&
      evidence.picture === (render.output as { pictureKey?: string })?.pictureKey &&
      evidence.key === state.reviewKeys?.[e.id] &&
      renderReview(state, e, render).eligible
    )
    const anchor = evidence?.anchor ?? note.anchor
    const frame = anchor
      ? locateFrame(e, anchor)
      : render?.id === note.render
        ? note.frame
        : undefined
    const verdict = current && choice?.evidence === proof?.id ? choice?.verdict : undefined
    threads.push({
      id: job.id,
      note,
      proof,
      decision,
      evidence,
      choice,
      frame,
      current,
      verdict,
      shot: anchor?.shot ?? note.shot,
      closed: verdict === '关闭' || verdict === '例外',
    })
  }
  return threads
}

// Editing decisions are expressed in project frames, before encoding or limiter look-ahead.
export function soundImpact(before: Episode, next: Episode, assets: StudioAsset[]) {
  const old = timeline(before)
  const rows = timeline(next)
  const result = new Set<string>()
  function touch(start: number, end: number) {
    if (end <= start) return
    for (const row of rows) if (row.start < end && row.end > start) result.add(row.shot.id)
  }
  function span(track: Sound, line: typeof rows) {
    const start = (line.find((r) => r.shot.id === track.anchor)?.start ?? 0) + track.offset
    return { start, end: start + track.frames }
  }
  for (const id of new Set([...before.sounds, ...next.sounds].map((x) => x.id))) {
    const a = before.sounds.find((x) => x.id === id)
    const b = next.sounds.find((x) => x.id === id)
    const x = a && span(a, old)
    const y = b && span(b, rows)
    const base = (s: Sound) => JSON.stringify({ ...s, levels: undefined })
    if (!a || !b || !x || !y || x.start !== y.start || base(a) !== base(b)) {
      if (x) touch(x.start, x.end)
      if (y) touch(y.start, y.end)
      continue
    }
    for (const shot of new Set([...(a.levels ?? []), ...(b.levels ?? [])].map((l) => l.shot))) {
      const range = (s: Sound, line: typeof rows) => {
        const level = s.levels?.find((l) => l.shot === shot)
        const row = line.find((r) => r.shot.id === shot)
        return row && level
          ? {
              start: Math.max(x.start, row.start),
              end: Math.min(x.end, row.end),
              percent: level.percent,
            }
          : undefined
      }
      const l = range(a, old),
        r = range(b, rows)
      if (JSON.stringify(l) === JSON.stringify(r)) continue
      if (l) touch(l.start, l.end)
      if (r) touch(r.start, r.end)
    }
  }
  // Dialogue can extend well beyond its source shot. Check both sides of each edit.
  for (const [line, other] of [
    [old, rows],
    [rows, old],
  ]) {
    for (const { shot: s, start } of line) {
      const prev = other.find((r) => r.shot.id === s.id)
      const cue = (v: Shot, t: number) =>
        JSON.stringify([
          v.voice,
          v.line,
          v.speaker,
          v.voiceGain,
          v.rate,
          v.delivery,
          t + v.delay,
          v.caption,
          v.captionFrames,
        ])
      if (prev && cue(s, start) === cue(prev.shot, prev.start)) continue
      const length = assets.find((a) => a.id === s.voice)?.frames ?? 0
      const end = Math.max(
        length,
        cueText(s) ? (s.captionFrames ?? (length || s.frames - s.delay)) : 0,
      )
      touch(start + s.delay, start + s.delay + end)
    }
  }
  return result
}
