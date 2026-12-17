import { reviewRequirements } from './assessment.ts'
import { criteriaHash } from './preproduction.ts'
import { createCanvas } from '@napi-rs/canvas'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { StudioIO, StudioTask } from '../../pack.ts'
import type { StudioState } from '../../../shared/studio.ts'
import {
  cueText,
  renderBasis,
  dimensions,
  cues,
  checkCut,
  fps,
  samplesPerFrame,
  seconds,
  timeline,
  type Episode,
  type Project,
  type Shot,
  type Sound,
} from '../../../shared/video.ts'
import { fault, hash } from './model.ts'
import {
  encodeAudio,
  encodeVideo,
  mediaAt,
  output,
  run,
  scaled,
  source,
  verifyFilm,
} from './media.ts'

function stamp(frame: number) {
  const ms = Math.round((1000 * frame) / fps)
  return (
    [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':') +
    ',' +
    String(ms % 1000).padStart(3, '0')
  )
}
export function subtitleText(subtitles: ReturnType<typeof cues>) {
  return subtitles
    .map(
      (c, i) =>
        String(i + 1) +
        '\n' +
        stamp(c.start) +
        ' --> ' +
        stamp(c.end) +
        '\n' +
        c.text.trim().replace(/\n{2,}/g, '\n') +
        '\n\n',
    )
    .join('')
}
function wrap(text: string, w: number, measure: (s: string) => number) {
  const lines: string[] = []
  for (const part of text.trim().split(/\r?\n/)) {
    let line = ''
    for (const c of part) {
      if (line && measure(line + c) > w) {
        lines.push(line)
        line = ''
      }
      line += c
    }
    if (line.trim()) lines.push(line)
  }
  return lines
}
function card(
  file: string,
  w: number,
  h: number,
  text: string,
  size: number,
  color: string,
  placeholder = false,
) {
  const canvas = createCanvas(w, h),
    ctx = canvas.getContext('2d')
  if (placeholder) {
    ctx.fillStyle = '#1c2022'
    ctx.fillRect(0, 0, w, h)
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '600 ' + size + 'px "PingFang SC", "Hiragino Sans GB", sans-serif'
  const lines = wrap(text, w * 0.9, (s) => ctx.measureText(s).width)
  if (!placeholder && lines.length > 3) fault('单条字幕超过三行，请拆句或减小字号。')
  const visible = placeholder ? lines.slice(0, 10) : lines
  ctx.lineWidth = Math.max(2, size * 0.12)
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'
  ctx.fillStyle = color
  visible.forEach((line, i) => {
    const y = h / 2 + (i - (visible.length - 1) / 2) * size * 1.36
    ctx.strokeText(line, w / 2, y)
    ctx.fillText(line, w / 2, y)
  })
  writeFileSync(file, canvas.toBuffer('image/png'), { flag: 'wx' })
}

function list(file: string, items: { file: string; length?: number }[]) {
  // All filenames here are internal, not user-controlled.
  writeFileSync(
    file,
    items
      .map(
        (i) =>
          "file '" +
          basename(i.file) +
          "'\n" +
          (i.length === undefined ? '' : 'duration ' + seconds(i.length) + '\n'),
      )
      .join(''),
    { flag: 'wx' },
  )
}
async function segment(
  io: StudioIO,
  state: StudioState,
  s: Shot,
  n: number,
  w: number,
  h: number,
  intermediate: boolean,
  fit: 'cover' | 'contain',
  grade: Project['grade'],
) {
  const out = output(io, 'part' + n + '.mp4')
  const a = s.media ? mediaAt(state.assets, s.media) : undefined
  const file = a ? await io.source(a.id) : output(io, 'card' + n + '.png')
  if (!a)
    card(
      file,
      w,
      h,
      '分镜草稿  ' +
        String(n + 1).padStart(2, '0') +
        '\n' +
        s.title +
        '\n' +
        (s.action || cueText(s)),
      Math.round(w * 0.052),
      '#e8f2d1',
      true,
    )
  const still = a?.kind !== 'video'
  const filters = ['fps=' + fps]
  if (!still) {
    // Preserve the sample values of untagged YUV. A forced 601 -> 709 matrix shifts luma.
    if (!a?.colorSpace || a.colorSpace === 'unknown') filters.push('setparams=colorspace=bt709')
    filters.push('trim=start_frame=' + s.trim, 'setpts=PTS-STARTPTS')
    if (s.fit === 'stretch') {
      if (!a?.frames || s.trim >= a.frames) fault('镜头入点超出素材。')
      filters.push('setpts=PTS*' + s.frames + '/' + (a.frames - s.trim), 'fps=' + fps)
    }
    if (s.fit === 'loop' && s.trim !== 0) fault('循环素材请从首帧开始。')
    if (s.fit === 'hold' || s.fit === 'stretch')
      filters.push('tpad=stop_mode=clone:stop_duration=' + seconds(s.frames))
  }
  // Mixed still and video metadata can reinitialize a concat filter graph mid-cut.
  filters.push(
    scaled(w, h, fit),
    ...(grade === 'cool'
      ? [
          'colorchannelmixer=rr=.40:rg=.28:gr=.09:gg=.84:gb=.08:br=.12:bg=.29:bb=.81',
          'colorbalance=bs=.08:bm=.08:bh=.05',
        ]
      : grade === 'warm'
        ? ['colorbalance=rs=.06:rm=.09:bm=-.09:bh=-.05']
        : []),
    'format=yuv420p',
    'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  )
  const input = source(
    file,
    still
      ? ['-loop', '1', '-framerate', String(fps)]
      : s.fit === 'loop'
        ? ['-stream_loop', '-1']
        : [],
  )
  await run(io, 'ffmpeg', [
    '-xerror',
    ...input,
    '-an',
    '-frames:v',
    String(s.frames),
    '-vf',
    filters.join(','),
    ...encodeVideo,
    ...(intermediate ? ['-crf', '10'] : []),
    '-video_track_timescale',
    '25000',
    out,
  ])
  return { file: out, length: s.frames }
}

type Repair = { previous: string; ranges: { start: number; end: number }[]; useNewMix?: boolean }
export function pictureSignature(
  p: Project,
  cuts: ReturnType<typeof timeline>,
  width: number,
  height: number,
  fit: string,
  subtitles: ReturnType<typeof cues> | null,
) {
  return hash([
    'video-v2',
    p.grade ?? 'original',
    width,
    height,
    fit,
    encodeVideo,
    cuts.map(({ shot: s }) => [s.media, s.frames, s.trim, s.fit]),
    subtitles ? [p.captions, subtitles] : null,
  ])
}

// A saved camera/acting change need not change the selected media. Reuse a prior
// render only when all input cuts, burn-in, output dimensions and color still match.
export function workRepair(
  state: StudioState,
  episodeId: string,
  ids: Set<string>,
): Repair | undefined {
  const p = state.project as Project
  const e = p.episodes.find((ep) => ep.id === episodeId)
  if (!e || !ids.size || e.shots.some((s) => !s.media)) return
  const rows = timeline(e)
  const { width, height } = dimensions(p.aspect, p.resolution)
  const captions = p.captions.enabled && p.captions.burn !== false ? cues(e, state.assets) : []
  const key = pictureSignature(
    p,
    rows,
    width,
    height,
    p.fit ?? 'cover',
    captions.length ? captions : null,
  )
  const previous = state.jobs.find(
    (j) =>
      j.method === 'render' &&
      j.phase === 'ready' &&
      j.target === e.id &&
      j.media &&
      j.recipe?.request?.draft === false &&
      (j.output as { pictureKey?: string } | undefined)?.pictureKey === key,
  )?.media
  if (!previous) return
  const ranges: Repair['ranges'] = []
  for (const row of rows) {
    if (!ids.has(row.shot.id)) continue
    const last = ranges.at(-1)
    if (last && last.end === row.start) last.end = row.end
    else ranges.push({ start: row.start, end: row.end })
  }
  if (ranges.length) return { previous, ranges, useNewMix: true }
}
type Settings = {
  draft: boolean
  burn: boolean
  fit: 'cover' | 'contain'
  review: boolean
  episode: string
}

export function renderTask(
  state: StudioState,
  p: Project,
  e: Episode,
  options: Settings,
  repair?: Repair,
): StudioTask {
  return {
    target: e.id,
    provider: 'FFmpeg',
    label: (options.draft ? '草片' : '成片') + ' · ' + e.name,
    signature: hash([
      state.revision,
      options,
      p.aspect,
      p.grade,
      p.resolution,
      p.captions,
      p.name,
      e,
      ...(repair ? [repair] : []),
    ]),
    recipe: {
      request: {
        ...options,
        criteria: criteriaHash(p, e.id),
        basis: renderBasis(p, e),
        requirements: reviewRequirements(p, e),
        sources: timeline(e).map(({ shot: s, start, end }) => ({
          shot: s.id,
          start,
          end,
          media: s.media,
          take: s.take,
          voice: s.voice,
          recording: s.recording,
        })),
        tracks: e.sounds.map((track) => {
          const start =
            (timeline(e).find((row) => row.shot.id === track.anchor)?.start ?? 0) + track.offset
          return { id: track.id, asset: track.asset, start, end: start + track.frames }
        }),
      },
    },
    run: (io) => compose(io, state, p, e, options, undefined, repair),
  }
}

// Encoder look-ahead can change frames outside the edit. Copy the original GOPs
// only when both cuts are keyframes in both files. Verify decoded output before use.
async function isolate(
  io: StudioIO,
  next: string,
  frames: number,
  { previous, ranges, useNewMix }: Repair,
) {
  const old = await io.source(previous)
  const bounds = [...new Set([0, ...ranges.flatMap((r) => [r.start, r.end]), frames])]
  const edited = (frame: number) => ranges.some((r) => frame >= r.start && frame < r.end)
  const soundSource = useNewMix ? next : old
  const edges = bounds.slice(1, -1)
  const keys = async (file: string) => {
    const times = await run(io, 'ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-skip_frame',
      'nokey',
      '-show_entries',
      'frame=pts_time',
      '-of',
      'csv=p=0',
      ...source(file),
    ])
    const indices = new Set(
      times
        .trim()
        .split('\n')
        .map((row) => Math.round(Number(row.split(',')[0]) * fps)),
    )
    return edges.every((x) => indices.has(x))
  }
  let result = next
  if (edges.length && (await keys(old)) && (await keys(next))) {
    for (const [label, file] of [
      ['base', old],
      ['fix', next],
    ]) {
      await run(io, 'ffmpeg', [
        ...source(file),
        '-an',
        '-c:v',
        'copy',
        '-f',
        'segment',
        '-segment_times',
        edges.map((x) => seconds(x)).join(','),
        '-reset_timestamps',
        '1',
        output(io, label + '%d.mp4'),
      ])
    }
    const cuts = output(io, 'repair.txt')
    list(
      cuts,
      bounds.slice(0, -1).map((x, i) => ({
        file: (edited(x) ? 'fix' : 'base') + i + '.mp4',
        length: bounds[i + 1] - x,
      })),
    )
    result = output(io, 'patched.mp4')
    await run(io, 'ffmpeg', [
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      cuts,
      ...source(soundSource),
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      result,
    ])
  }
  const hashes = async (file: string, label: string) => {
    const path = output(io, label + '.hashes')
    await run(io, 'ffmpeg', ['-xerror', ...source(file), '-an', '-f', 'framehash', path])
    const rows = readFileSync(path, 'utf8')
      .split('\n')
      .filter((x) => x && !x.startsWith('#'))
    if (rows.length !== frames) fault('返工帧数不符。')
    return rows
  }
  const before = await hashes(old, 'original')
  const changed = await hashes(next, 'candidate')
  const actual = result === next ? changed : await hashes(result, 'assembled')
  let outside = 0,
    inside = 0
  for (let i = 0; i < frames; i++) {
    const target = edited(i)
    if (result !== next && actual[i] !== (target ? changed : before)[i])
      fault('返工拼接帧与选定版本不一致。')
    if (actual[i] !== before[i]) {
      if (target) inside++
      else outside++
    }
  }
  const sound = (file: string) =>
    run(io, 'ffmpeg', ['-xerror', ...source(file), '-vn', '-c:a', 'pcm_f32le', '-f', 'hash', '-'])
  if ((await sound(soundSource)) !== (await sound(result)))
    fault('画面返工改变了混音，请保留原版。')
  return {
    file: result,
    detail:
      '逐帧核对 · 本镜变化 ' +
      inside +
      ' 帧，镜外变化 ' +
      outside +
      (useNewMix ? ' 帧，已核对新混音。' : ' 帧，混音一致。') +
      (outside ? '剪点未对齐关键帧，整片重编码，请复核相邻画面。' : ''),
  }
}

export async function compose(
  io: StudioIO,
  state: StudioState,
  p: Project,
  e: Episode,
  settings: { draft: boolean; burn: boolean; fit: 'cover' | 'contain'; review: boolean },
  focus?: string,
  repair?: Repair,
) {
  const timelineRows = timeline(e)
  const index = timelineRows.findIndex((c) => c.shot.id === focus)
  const cuts = focus ? timelineRows.slice(Math.max(0, index - 1), index + 2) : timelineRows
  const begin = cuts[0]?.start ?? 0,
    finish = cuts.at(-1)?.end ?? 0
  const frames = finish - begin
  if (!frames) fault('没有可播放的镜头。')
  const issues = checkCut(p, e, state.assets, state.jobs)
  const error = issues.find(
    (i) =>
      i.level === 'error' &&
      !(settings.draft && i.message === '尚未采用画面。') &&
      !(focus && i.id && !cuts.some((c) => c.shot.id === i.id) && i.message === '尚未采用画面。'),
  )
  if (error) fault(error.message)
  if (!settings.draft && issues.length && !settings.review) fault('请先核对成片检查项。')
  const { width, height } = dimensions(p.aspect, settings.draft ? 540 : p.resolution)
  const subtitles = cues(e, state.assets)
    .filter((c) => c.end > begin && c.start < finish)
    .map((c) => ({
      ...c,
      start: Math.max(0, c.start - begin),
      end: Math.min(frames, c.end - begin),
    }))
  // Reuse only a verified whole video stream. Mixing and independent decoding still run.
  // Any change to a cut, source, output size or burned cue invalidates it.
  const burn = settings.burn && p.captions.enabled && subtitles.length > 0
  const pictureKey =
    !focus && cuts.every((c) => c.shot.media)
      ? pictureSignature(p, cuts, width, height, settings.fit, burn ? subtitles : null)
      : undefined
  const prior =
    pictureKey &&
    state.jobs.find(
      (j) =>
        j.method === 'render' &&
        j.phase === 'ready' &&
        j.target === e.id &&
        j.media &&
        (j.output as { pictureKey?: string } | undefined)?.pictureKey === pictureKey,
    )
  const args = ['-xerror']
  const reuse = prior && prior.media
  if (reuse) {
    io.progress(12, '核对原件并复用相同画面，重新合成音轨。')
    for (const { shot } of cuts) await io.source(shot.media!)
    args.push(...source(await io.source(reuse)))
  } else {
    const segments = []
    for (const [index, { shot }] of cuts.entries()) {
      io.progress(
        2 + (index * 63) / cuts.length,
        '正在准备第 ' + (index + 1) + ' / ' + cuts.length + ' 镜',
      )
      segments.push(
        await segment(io, state, shot, index, width, height, burn, settings.fit, p.grade),
      )
    }
    const concat = output(io, 'edit.txt')
    list(concat, segments)
    args.push('-f', 'concat', '-safe', '1', '-i', concat)
  }
  const chain: string[] = []
  let inputCount = 1
  let sidecar: string | undefined
  const name = (p.name + ' · ' + e.name + (settings.draft ? ' · 草片' : '')).replace(
    /[/\\\x00-\x1f]/g,
    '_',
  )
  if (!focus && p.captions.enabled && subtitles.length) {
    const path = output(io, 'captions.srt')
    writeFileSync(path, subtitleText(subtitles), { flag: 'wx' })
    sidecar = await io.put(path, {
      kind: 'subtitle',
      name: name + '.srt',
      ext: 'srt',
      origin: '字幕',
    })
  }
  if (burn && !reuse) {
    const cards: { file: string; length?: number }[] = []
    const blank = output(io, 'blank.png')
    const size = Math.round((p.captions.size * Math.min(width, height)) / 1080)
    const hh = Math.round(size * 4.6)
    card(blank, width, hh, '', size, 'white')
    let cursor = 0
    for (const [i, c] of subtitles.entries()) {
      if (c.start > cursor) cards.push({ file: blank, length: c.start - cursor })
      const file = output(io, 'sub' + i + '.png')
      card(file, width, hh, c.text, size, p.captions.color === 'yellow' ? '#ffdb71' : 'white')
      cards.push({ file, length: c.end - c.start })
      cursor = c.end
    }
    if (cursor < frames) cards.push({ file: blank, length: frames - cursor })
    cards.push({ file: blank })
    const sub = output(io, 'sub.txt')
    list(sub, cards)
    args.push('-f', 'concat', '-safe', '1', '-i', sub)
    args.push(
      '-filter_complex',
      '[0:v][' +
        String(inputCount++) +
        ':v]overlay=0:' +
        Math.min(height - hh, Math.round(height * (1 - p.captions.bottom / 100) - hh / 2)) +
        ':format=yuv420,format=yuv420p[picture]',
    )
  }
  const soundLabels = ['[bed]']
  const total = frames * samplesPerFrame
  chain.push('anullsrc=r=48000:cl=stereo,atrim=end_sample=' + total + '[bed]')
  async function track(
    id: string,
    start: number,
    trim: number,
    length: number,
    gain: number,
    loop = false,
    fade = 0,
    levels?: Sound['levels'],
  ) {
    if (gain === 0 || start >= finish || start + length <= begin) return
    const item = mediaAt(state.assets, id)
    const file = await io.source(item.id)
    const stream = String(inputCount++)
    const name = '[a' + stream + ']'
    args.push(...source(file, loop ? ['-stream_loop', '-1'] : []))
    const fx = [
      'aresample=48000',
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      'atrim=start_sample=' +
        trim * samplesPerFrame +
        ':end_sample=' +
        (trim + length) * samplesPerFrame,
      'asetpts=PTS-STARTPTS',
      'volume=' + gain / 100,
    ]
    // Apply sample-accurate automation before cropping a neighboring-shot preview.
    const factors: string[] = []
    for (const level of levels ?? []) {
      const row = timelineRows.find((x) => x.shot.id === level.shot)!
      const lo = (row.start - start) * samplesPerFrame,
        hi = (row.end - start) * samplesPerFrame - 1
      if (hi >= 0 && lo < length * samplesPerFrame)
        factors.push('if(between(n,' + lo + ',' + hi + '),' + level.percent / 100 + ',1)')
    }
    if (factors.length) fx.push("aeval='val(ch)*" + factors.join('*') + "':c=same")
    const count = Math.min(fade, Math.floor(length / 2))
    if (count > 0)
      fx.push(
        'afade=t=in:ns=' + count * samplesPerFrame,
        'afade=t=out:ss=' + (length - count) * samplesPerFrame + ':ns=' + count * samplesPerFrame,
      )
    if (start < begin)
      fx.push('atrim=start_sample=' + (begin - start) * samplesPerFrame, 'asetpts=PTS-STARTPTS')
    else if (start > begin) fx.push('adelay=' + (start - begin) * samplesPerFrame + 'S:all=1')
    chain.push('[' + stream + ':a:0]' + fx.join(',') + name)
    soundLabels.push(name)
  }
  for (const { shot: s, start } of timelineRows) {
    if (s.media && mediaAt(state.assets, s.media).hasAudio)
      await track(s.media, start, s.trim, s.frames, s.originalGain, s.fit === 'loop')
    if (s.voice)
      await track(s.voice, start + s.delay, 0, mediaAt(state.assets, s.voice).frames!, s.voiceGain)
  }
  for (const a of e.sounds) {
    const start = (timelineRows.find((c) => c.shot.id === a.anchor)?.start ?? 0) + a.offset
    await track(a.asset, start, a.trim, a.frames, a.gain, a.loop, a.fade, a.levels)
  }
  chain.push(
    soundLabels.join('') +
      'amix=inputs=' +
      soundLabels.length +
      ':duration=first:normalize=0,alimiter=limit=0.94:latency=1,atrim=end_sample=' +
      total +
      '[mix]',
  )
  args.push(
    '-filter_complex',
    chain.join(';'),
    '-map',
    burn && !reuse ? '[picture]' : '0:v',
    '-map',
    '[mix]',
    ...(burn && !reuse ? encodeVideo : ['-c:v', 'copy']),
    ...encodeAudio,
    '-t',
    String(seconds(frames)),
    // FFmpeg fabricates a different average bitrate box on stream copy.
    // Omit that optional hint in both paths to keep identical exports byte-stable.
    '-write_btrt',
    '0',
    '-movflags',
    '+faststart',
  )
  let file = output(io, 'film.mp4')
  io.progress(68, '正在合成声轨和字幕。')
  await run(io, 'ffmpeg', [...args, file], undefined, 900000)
  const comparison = repair ? await isolate(io, file, frames, repair) : undefined
  if (comparison) file = comparison.file
  io.progress(91, '独立解码，核对帧数、画幅、时长与音轨。')
  const info = await verifyFilm(io, file, frames, width, height)
  const media = await io.put(file, {
    ...info,
    kind: 'video',
    ext: 'mp4',
    name: name + '.mp4',
    internal: focus ? true : undefined,
    origin: focus ? '连看' : settings.draft ? '草片' : '成片',
  })
  return {
    media,
    sidecar,
    detail:
      comparison?.detail ??
      (focus
        ? '相邻镜头已就绪，采用版本未改变。'
        : settings.draft
          ? '草片已核验，可连续回放。'
          : '成片已核验，待另存。'),
    output: {
      ...info,
      segments: reuse ? 0 : cuts.length,
      tracks: soundLabels.length - 1,
      captions: subtitles.length,
      burned: burn,
      pair: hash([io.id, e.id, media, sidecar, pictureKey]),
      pictureKey,
      reusedVideo: reuse || undefined,
      begin,
      finish,
      issues,
    },
  }
}
