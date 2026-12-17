import {
  applyBlocking,
  finishPalette,
  blockScene,
  describeStage,
  perform,
  staging,
  type Scene,
} from './performance.ts'
import { writeFileSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { z } from 'zod'
import type { StudioIO, StudioTask } from '../../pack.ts'
import {
  duration,
  dimensions,
  visualInputs,
  direction,
  fps,
  sampleRate,
  timeline,
  type Project,
  type Episode,
  type Shot,
} from '../../../shared/video.ts'
import { ingest, encodeVideo, output, run, source } from './media.ts'
import { hash, fault } from './model.ts'
import { structured } from './adapt.ts'

function mono(n: number) {
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(sampleRate, 24)
  b.writeUInt32LE(sampleRate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  return b
}
export function soundtrack(e: Episode, mood: 'calm' | 'tense' | 'bright'): StudioTask {
  const frames = duration(e)
  return {
    label: '配乐 · ' + e.name,
    target: e.id,
    signature: hash([e.id, frames, mood]),
    provider: '本机合成',
    recipe: { request: { mood, frames } },
    async run(io) {
      const notes = {
        calm: [0, 7, 14, 12, 4, 9, 7, 2],
        bright: [0, 4, 7, 14, 16, 12, 7, 9],
        tense: [0, 1, 7, 0, 6, 1, 0, 7],
      }[mood]
      const beat = mood === 'calm' ? 0.51 : mood === 'bright' ? 0.32 : 0.24
      const n = (frames * sampleRate) / fps
      const b = mono(n)
      const wave = (x: number) => Math.sin(2 * Math.PI * x)
      for (let i = 0; i < n; i++) {
        if (i % sampleRate === 0) io.signal.throwIfAborted()
        const t = i / sampleRate,
          step = Math.floor(t / beat)
        let y = 0.14 * wave(110 * t) * (0.6 + 0.4 * wave(0.3 * t))
        for (let j = 0; j <= Math.min(4, step); j++) {
          const u = t - (step - j) * beat,
            hz = 220 * 2 ** (notes[(step - j) % 8] / 12)
          y +=
            (wave(u * hz) + 0.38 * wave(2.006 * u * hz) + 0.16 * wave(3 * u * hz)) *
            Math.min(1, u * 54) *
            Math.exp(-u * 3.6) *
            0.22
        }
        if (mood === 'tense') {
          const u = t % (beat * 2)
          y += 0.4 * wave(52 * u + 1.5 * (1 - Math.exp(-u * 50))) * Math.exp(-u * 15)
        }
        b.writeInt16LE(Math.round(27500 * y * Math.min(1, i / 2700, (n - i) / 12500)), 44 + i * 2)
      }
      const file = output(io, 'music.wav')
      writeFileSync(file, b, { flag: 'wx' })
      return ingest(io, file, '配乐 · ' + mood + '.wav', '本机原创配乐', true)
    },
  }
}

// Limited, declarative animation language. No code, native paths, URLs or fonts from the model.
const drawing = z.strictObject({
  sky: z.enum(['dawn', 'night', 'sunset', 'day']),
  terrain: z.enum(['sea', 'mountain', 'city', 'space']),
  weather: z.enum(['rain', 'snow', 'stars', 'clear']),
  subject: z.enum([
    'boat',
    'bird',
    'balloon',
    'train',
    'person',
    'whale',
    'lantern',
    'rocket',
    'robot',
    'star',
  ]),
  action: z.enum(['rise', 'fall', 'cross', 'approach', 'drift', 'depart']),
  color: z.enum(['gold', 'red', 'white', 'blue']),
  view: z.enum(['close', 'wide', 'medium']),
})
type Drawing = z.infer<typeof drawing>
function artwork(p: Project, style: Drawing, frame: number, length: number, seed: number) {
  const { width: w, height: h } = dimensions(p.aspect, 720)
  const canvas = createCanvas(w, h),
    g = canvas.getContext('2d')
  const time = frame / fps,
    t = frame / Math.max(length - 1, 1),
    tau = 2 * Math.PI
  const { sin, cos } = Math
  let v = seed
  const rand = () => (v = (Math.imul(1664525, v) + 1013904223) >>> 0) / 4294967296
  const [top, base, light, dark] = {
    night: ['#07182f', '#246384', '#ffd28a', '#061724'],
    sunset: ['#423267', '#ff885e', '#ffe89c', '#211c38'],
    dawn: ['#244664', '#ffb893', '#fff6dc', '#173c50'],
    day: ['#267699', '#a8e4e4', '#fff6da', '#044957'],
  }[style.sky]
  const color = { red: '#ff4835', gold: '#ffbf42', white: '#fff2d6', blue: '#4edac8' }[style.color]
  function ellipse(x: number, y: number, a: number, b: number, c: string) {
    g.fillStyle = c
    g.beginPath()
    g.ellipse(x, y, a, b, 0, 0, tau)
    g.fill()
  }
  function shape(pts: number[], c: string) {
    g.fillStyle = c
    g.beginPath()
    for (let j = 0; j < pts.length; j += 2) g.lineTo(pts[j], pts[j + 1])
    g.closePath()
    g.fill()
  }
  function rect(x: number, y: number, a: number, b: number, c: string) {
    g.fillStyle = c
    g.fillRect(x, y, a, b)
  }
  const grad = g.createLinearGradient(0, 0, 0, h * 0.86)
  grad.addColorStop(0, top)
  grad.addColorStop(1, base)
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  const sun = w * (0.66 - 0.06 * t),
    alt = h * (0.31 - 0.033 * t)
  const halo = g.createRadialGradient(sun, alt, 5, sun, alt, w * 0.46)
  halo.addColorStop(0, light + 'cc')
  halo.addColorStop(1, light + '00')
  g.fillStyle = halo
  g.fillRect(0, 0, w, h)
  if (style.terrain !== 'space') ellipse(sun, alt, w * 0.089, w * 0.089, light)
  for (let i = 0; i < 250; i++) {
    const x = rand() * w,
      y = rand() * h * 0.7
    if (style.sky === 'night' || style.terrain === 'space')
      ellipse(x, y, 0.5 + rand() * 1.7, 1.1, '#ffffff99')
    else if (i < 36)
      ellipse(x - w * t * 0.09, y, rand() * w * 0.17, rand() * h * 0.008, '#fff1cb38')
  }
  const horizon = 0.65 * h
  if (style.terrain !== 'space') {
    for (let i = 0; i < 3; i++) {
      const fill = [dark + '38', dark + '70', dark + 'd0'][i]
      for (let a = 0; a < 36; a++) {
        const x = (a / 27 - 0.06 * t * (i + 1)) * w,
          dy = rand() * h * 0.17 + h * (0.15 - 0.07 * i)
        if (style.terrain === 'city') {
          rect(x, horizon - dy, w * 0.05, dy + 1, fill)
          for (let k = 0; k < 7; k++)
            if (rand() < 0.48) rect(x + 4, horizon - dy + 9 + 13 * k, 7, 3, light)
        } else if (style.terrain !== 'sea' || i !== 2)
          shape([x - w * 0.21, horizon, x, horizon - dy * 0.74, x + w * 0.19, horizon], fill)
      }
    }
    rect(0, horizon, w, h, dark)
    for (let i = 0; i < 950; i++) {
      const x = rand() * w,
        y = rand() * h * 0.35,
        z = Math.abs(x - sun)
      ellipse(
        x + sin(i + time * 2) * 12,
        horizon + y,
        rand() * w * 0.042,
        0.45 + rand() * 1.7,
        z < rand() * w * 0.11 ? light + 'af' : base + '48',
      )
    }
  }
  const sway = sin(3.6 * time)
  const x = (style.action === 'cross' ? 0.13 + t * 0.74 : 0.43 + 0.058 * t) * w
  const land = ['train', 'person', 'boat', 'robot', 'whale'].includes(style.subject)
  const y =
    h *
      (land
        ? 0.665
        : style.action === 'rise'
          ? 0.72 - 0.4 * t
          : style.action === 'fall'
            ? 0.2 + 0.45 * t
            : 0.51) +
    sway * 4
  const scale =
    (Math.min(w, h) / 680) *
    { close: 1.85, wide: 1, medium: 1.38 }[style.view] *
    (style.action === 'approach' ? 0.6 + t : style.action === 'depart' ? 1.45 - 0.92 * t : 1)
  g.save()
  g.translate(x, y)
  g.scale(scale, scale)
  const pearl = '#fff8df'
  const flare = (x: number, y: number, size: number, c: string) => {
    const radial = g.createRadialGradient(x, y, 0, x, y, size)
    radial.addColorStop(0, c)
    radial.addColorStop(0.24, c + '77')
    radial.addColorStop(1, c + '00')
    g.fillStyle = radial
    g.fillRect(x - size, y - size, 2 * size, 2 * size)
  }
  switch (style.subject) {
    case 'person':
    case 'robot': {
      rect(-1200, 4, 2400, 450, dark)
      const robo = style.subject === 'robot'
      rect(-1200, 4, 2400, 2, light)
      for (let i = 0; i < 18; i++) {
        rect(i * 88 - 780, 11, 82, 2, base + '51')
        rect(i * 88 - 780, 17, 73, 3, base + '26')
      }
      for (const leg of [-1, 1]) {
        const d = leg * sin(time * 7) * 15
        shape([leg * 8, -55, leg * 13 + d, 0, leg * 13 + d + 12, 0, leg * 8 + 7, -55], dark)
      }
      shape([-16, -96, 9, -96, 32, -40, -31, -41], color)
      if (robo) {
        g.save()
        g.translate(0, -109)
        g.rotate(-0.15 - 0.32 * t)
        rect(-20, -38, 2, 28, pearl)
        ellipse(-19, -38, 4, 4, color)
        flare(-19, -38, 17, color)
        rect(-26, -23, 55, 44, pearl)
        rect(-24, -21, 52, 40, dark)
        rect(-16, -14, 44, 25, top)
        rect(-14, -10, 40, 16, color)
        rect(1, -9, 3, 10, dark)
        rect(15, -9, 3, 10, dark)
        rect(-32, -9, 9, 15, color)
        rect(-14, 12, 30, 2, light)
        g.restore()
        shape([-16, -81, 10, -81, 22, -43, -21, -43], dark)
        rect(-8, -75, 19, 23, color)
        rect(-5, -71, 15, 9, top)
        ellipse(4, -56, 2, 2, light)
        flare(4, -56, 12, light)
      } else {
        ellipse(0, -112, 16, 19, dark)
        ellipse(1, -121, 34, 6, color)
      }
      shape([0, -91, -85, -79 + 12 * sway, -51, -88, 3, -100], '#e65836')
      break
    }
    case 'train':
      rect(-1800, 0, 3600, 16, dark)
      for (let k = 0; k < 3; k++) {
        rect(-140 * k - 70, -67, 134, 64, color)
        for (let j = 0; j < 5; j++) rect(-140 * k - 62 + 24 * j, -58, 19, 27, dark)
      }
      ellipse(59, -14, 7, 7, light)
      break
    case 'bird':
      for (const dir of [-1, 1])
        shape(
          [0, 13, 48 * dir, -22 * sway, 108 * dir, -58 * sway, 71 * dir, -35 * sway, 22 * dir, 14],
          dir === 1 ? color : pearl,
        )
      ellipse(0, 5, 13, 22, pearl)
      break
    case 'boat':
      g.rotate(sway * 0.04)
      shape([-109, -12, 110, -15, 76, 11, -80, 10], color)
      rect(-8, -129, 5, 118, pearl)
      shape([-11, -124, -14, -23, -86, -23], pearl)
      shape([1, -117, 64, -28, 1, -27], color)
      break
    case 'whale':
      ellipse(0, -12, 107, 36, color)
      shape([-80, 1, -147, -45, -169, -40, -136, -67, -115, -20, -50, -17], color)
      ellipse(71, -20, 4, 4, dark)
      for (let k = 0; k < 28; k++) {
        const t = (k / 28 + time * 0.6) % 1
        ellipse(32 + cos(k) * t * 46, -38 - 320 * t * (1 - t), 2, 4, pearl)
      }
      break
    case 'lantern':
    case 'balloon':
      g.rotate(0.1 * sway)
      ellipse(0, -42, 52, 69, color)
      ellipse(-10, -34, 33, 58, light)
      ellipse(-22, -46, 10, 31, pearl)
      rect(-17, 20, 34, 7, dark)
      rect(-3, 26, 4, 19, dark)
      rect(-15, 43, 28, 18, color)
      break
    case 'rocket':
      g.rotate(0.23)
      for (let i = 0; i < 62; i++) {
        const travel = (i / 62 + time * 0.91) % 1
        ellipse(
          sin(16 * i) * travel * 57,
          35 + travel * 248,
          13 * travel + 2,
          27 * travel + 5,
          '#fff2b339',
        )
      }
      flare(0, 44, 121, '#ff9432')
      shape([-16, 24, 0, 108 + sway * 16, 16, 24], light)
      shape([-9, 25, 0, 76, 11, 25], pearl)
      shape([0, -91, 14, -67, 24, -37, 22, 19, -22, 19, -24, -37, -14, -67], pearl)
      shape([0, -91, 14, -67, 21, -49, -21, -49, -14, -67], color)
      shape([0, -46, 21, -49, 24, -37, 22, 19, 2, 19, 12, -10], base + 'aa')
      for (const d of [-1, 1]) shape([d * 21, -14, d * 39, 21, d * 38, 44, d * 15, 21], color)
      rect(-21, 13, 42, 8, color)
      rect(-16, 21, 32, 6, dark)
      ellipse(0, -20, 16, 16, dark)
      ellipse(0, -20, 11, 11, top)
      ellipse(-4, -24, 4, 4, pearl)
      break
    case 'star': {
      flare(0, 0, 105 + 105 * t, color)
      ellipse(0, 0, 160, 1.5, light)
      g.rotate(time * 0.14)
      g.scale(0.38 + 0.72 * t, 0.38 + 0.72 * t)
      for (let j = 0; j < 8; j++) {
        g.rotate(Math.PI / 4)
        shape([-6, 0, 0, j % 2 ? -95 : -42, 8, 0], j % 2 ? pearl : light)
      }
      ellipse(0, 0, 14, 14, pearl)
      break
    }
  }
  g.restore()
  for (let i = 0; i < 245; i++) {
    const xx = (rand() * w + time * 17) % w,
      yy = (rand() * h + time * (style.weather === 'rain' ? 515 : 21)) % h
    if (style.weather === 'rain') shape([xx, yy, xx + 7, yy - 28, xx + 1.6, yy], '#caf4ff7f')
    else if (style.weather !== 'clear')
      ellipse(xx + sin(time + i) * 11, yy, rand() * 2 + 1, 1.9, i % 2 ? light + '80' : '#ffffff66')
  }
  finishPalette(p, canvas)
  return canvas
}
export function illustrate(
  p: Project,
  e: Episode,
  s: Shot,
  animate: boolean,
  correction?: Scene,
): StudioTask {
  const prompt = direction(p, s)
  const seed = parseInt(hash([s.note?.scene || e.name, p.style]).slice(0, 8), 16)
  const source = visualInputs(p, s)
  return {
    target: s.id,
    label: (animate ? '绘制动态插画 · ' : '设计镜头图 · ') + s.title,
    provider: '本机绘本',
    signature: hash([
      'scene-v6',
      seed,
      source,
      s.id,
      p.aspect,
      prompt,
      animate,
      s.frames,
      s.reference,
      correction,
    ]),
    recipe: {
      brief: prompt,
      inputs: source,
      request: {
        model: 'scene-v6',
        seed,
        frames: animate ? s.frames : 1,
        fps,
        reference: s.reference,
        recovery: 'local',
      },
    },
    async run(io) {
      const reference = io.read!().jobs.find(
        (j) =>
          s.reference &&
          j.target === s.id &&
          j.phase === 'ready' &&
          (j.method === 'illustrate' ||
            (j.method === 'sampleBoard' && j.recipe?.request?.palette === p.palette)) &&
          j.media === s.reference,
      )
      const settings = z
        .union([drawing, staging, staging.extend({ actors: z.tuple([]), boat: z.literal(false) })])
        .safeParse(reference?.output)
      if (reference?.method === 'sampleBoard') {
        const a = settings.data
        if (
          !a ||
          !('actors' in a) ||
          s.cast.length !== a.actors.length ||
          a.actors.some((x) => !x.roleId || !s.cast.includes(x.roleId))
        )
          fault('样张与当前出镜名单不一致，请重新制作样张。')
        settings.data = applyBlocking(p, s, a)
      }
      const d =
        correction ??
        (settings.success
          ? settings.data
          : s.cast.length
            ? await blockScene(io, p, s)
            : s.continuity?.some((x) => x.item === '壁灯') &&
                /室内|屋|房间|客厅|卧室|走廊|书房/.test(s.note?.scene ?? '')
              ? { place: 'interior' as const, light: 'dusk' as const, actors: [], boat: false }
              : await structured(
                  io,
                  drawing,
                  [
                    '从下列固定词表为一幅动态剪纸插画选择构图。只返回 JSON，每个字段只选一个英文值，不允许组合。角色不匹配时选最接近的主体意象。',
                    '{"sky":"dawn|night|sunset|day","terrain":"sea|mountain|city|space","weather":"rain|snow|stars|clear","subject":"boat|bird|balloon|train|person|whale|lantern|rocket|robot|star","action":"rise|fall|cross|approach|drift|depart","color":"gold|red|white|blue","view":"close|wide|medium"}',
                    '只绘制本镜实际可见的首要主体与地点。以动作主语为准，不能把发声人、隐喻、背景人物或上镜地点画成主角。' +
                      JSON.stringify({
                        动作: s.action,
                        主体: p.cast.filter((c) => s.cast.includes(c.id)).map((c) => c.name),
                        服装与颜色: s.note?.costume,
                        强调: s.prompt,
                        环境: s.note?.scene,
                        镜头: s.framing,
                        移动: s.movement,
                      }),
                  ].join('\n'),
                ))
      const total = animate ? s.frames : 1
      if (total > 750) fault('绘本单镜最长30秒。')
      const paint = (n: number) =>
        'actors' in d
          ? perform(p, d, n, s.frames, seed, s.continuity)
          : artwork(p, d, n, s.frames, seed)
      const scene = paint(0)
      const file = output(io, animate ? 'scene.mp4' : 'frame.png')
      if (!animate) writeFileSync(file, scene.toBuffer('image/png'), { flag: 'wx' })
      else {
        const { spawn } = await import('node:child_process')
        const { existsSync } = await import('node:fs')
        const bin = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].find(
          (f) => existsSync(f),
        )
        if (!bin) fault('本机未找到 FFmpeg。')
        const proc = spawn(
          bin,
          [
            '-v',
            'error',
            '-n',
            '-f',
            'rawvideo',
            '-s',
            scene.width + 'x' + scene.height,
            '-pix_fmt',
            'rgba',
            '-r',
            '25',
            '-i',
            'pipe:0',
            ...encodeVideo,
            file,
          ],
          { cwd: io.dir, stdio: ['pipe', 'ignore', 'ignore'], signal: io.signal },
        )
        const done = new Promise<number | null>((resolve) => {
          proc.once('error', () => resolve(null))
          proc.once('close', resolve)
        })
        proc.stdin.on('error', () => {})
        try {
          for (let i = 0; i < total; i++) {
            io.signal.throwIfAborted()
            const image = i === 0 ? scene : paint(i)
            await new Promise<void>((res, rej) =>
              proc.stdin.write(image.data(), (err) => (err ? rej(err) : res())),
            )
            if (i % 20 === 0)
              io.progress((i * 80) / total, '绘制第 ' + (i + 1) + ' / ' + total + ' 帧')
          }
          proc.stdin.end()
          if ((await done) !== 0) fault('插画编码中断。')
        } finally {
          if (proc.exitCode === null) proc.kill()
        }
      }
      const result = await ingest(io, file, s.title + (animate ? '.mp4' : '.png'), '本机绘本', true)
      return {
        ...result,
        output: d,
        ...('actors' in d ? { detail: '场记 · ' + describeStage(d) } : {}),
      }
    },
  }
}
export async function inspectFilm(io: StudioIO, media: string, e: Episode) {
  const file = await io.source(media)
  const report: string[] = []
  const detail = await run(io, 'ffmpeg', [
    ...source(file),
    '-vf',
    'scale=90:160,blackframe=amount=97:threshold=12,metadata=mode=print:key=lavfi.blackframe.pblack:file=-',
    '-af',
    'silencedetect=n=-50dB:d=1,ametadata=mode=print:key=lavfi.silence_start:file=-',
    '-f',
    'null',
    '-',
  ])
  for (const row of detail.matchAll(
    /pts_time:([\d.]+)\s+lavfi\.(blackframe\.pblack|silence_start)=([\d.]+)/g,
  )) {
    const t = Number(row[2] === 'silence_start' ? row[3] : row[1]),
      index = timeline(e).find((x) => x.end > t * fps)?.index
    report.push(
      '第 ' +
        ((index ?? 0) + 1) +
        ' 镜 · ' +
        t.toFixed(2) +
        ' 秒起疑似' +
        (row[2] === 'silence_start' ? '静音' : '黑帧'),
    )
    if (report.length >= 12) break
  }
  return [...new Set(report), '已解码检查黑帧与静音。未通过模型核对人物、动作和听感，请人工审看。']
}

// Sound design is a bounded cue sheet. Placement comes from the model,
// synthesis and mixing are sample-accurate and do not depend on network assets.
export function soundEffects(
  e: Episode,
  manual?: { shot: number; frame: number; sound: string },
): StudioTask {
  const rows = timeline(e)
  const shots = rows.map(({ index, shot: s }) => [
    index + 1,
    s.frames,
    s.note?.scene,
    s.action,
    s.note?.props,
  ])
  const cue = z.strictObject({
    shot: z.int().min(1).max(rows.length),
    sound: z.enum([
      'surf',
      'rain',
      'bell',
      'train',
      'wind',
      'paper',
      'footstep',
      'splash',
      'switch',
    ]),
    at: z.number().min(0).max(0.98),
  })
  return {
    label: '独立拟音 · ' + e.name,
    target: e.id,
    provider: '本机合成',
    signature: hash([e.id, shots, manual]),
    recipe: { request: manual ?? { shots } },
    async run(io) {
      const { events } = manual
        ? { events: [cue.parse({ shot: manual.shot, at: 0, sound: manual.sound })] }
        : await structured(
            io,
            z.strictObject({ events: z.array(cue).max(16) }),
            [
              '请根据每镜真实动作编排拟音。不添加对白或音乐。仅返回 JSON {"events":[{"shot":1,"sound":"wind","at":0}]}。',
              'shot 镜号从1开始，at 是镜头内相对位置0到0.98之间。环境声从0开始，拟音按动作时点。每镜最多两项，不需要时留空。',
              'sound 只能是 surf 海浪、rain 雨、bell 钟、train 火车、wind 风、paper 纸张、footstep 脚步、splash 落水、switch 开关。',
              '分镜素材 ' + JSON.stringify(shots),
            ].join('\n'),
          )
      if (!events.length) return { detail: '模型未选择拟音，保留现有声音。', output: events }
      const n = (duration(e) * sampleRate) / fps
      const b = mono(n)
      const used = new Set<string>()
      const sheet = events.map(({ shot, sound, at }) => {
        const row = rows[shot - 1],
          frame =
            row.start +
            (manual?.frame ?? Math.min(row.shot.frames - 1, Math.round(row.shot.frames * at)))
        if (used.has(shot + sound) || events.filter((x) => x.shot === shot).length > 2)
          fault('拟音清单重复或过密，未写入。')
        used.add(shot + sound)
        const offset = (frame * sampleRate) / fps
        const end = (row.end * sampleRate) / fps
        let seed = 12517 + offset,
          low = 0,
          mid = 0
        const tone = (cycles: number) => Math.sin(2 * Math.PI * cycles)
        for (let i = offset; i < end; i++) {
          if (i % sampleRate === 0) io.signal.throwIfAborted()
          const t = (i - offset) / sampleRate,
            noise = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
          low += 0.013 * (noise - low)
          mid += 0.19 * (noise - mid)
          let y = 0
          switch (sound) {
            case 'surf':
              y = (low * 1.1 + mid * 0.13) * (0.72 + 0.28 * tone(0.52 * t))
              break
            case 'rain':
              y = 0.07 * noise + 0.16 * mid
              break
            case 'wind':
              y = low * (0.9 + 0.6 * tone(0.4 * t))
              break
            case 'bell':
              y =
                (0.21 * tone(494 * t) + 0.12 * tone(990 * t) + 0.05 * tone(1730 * t)) *
                Math.exp(-2.4 * t)
              break
            case 'train':
              y =
                (low + 0.13 * mid + 0.06 * tone(t * 74)) * (0.4 + 0.7 * Math.exp(-30 * (t % 0.24)))
              break
            case 'paper':
              y = 0.22 * (noise - mid) * Math.exp(-3 * t) * (0.58 + 0.42 * tone(t * 9))
              break
            case 'footstep':
              y = (0.19 * tone(88 * t) + mid * 0.18) * Math.exp(-27 * (t % 0.48))
              break
            case 'switch':
              y =
                (noise * 0.43 + tone(1310 * t) * 0.17) * Math.exp(-92 * t) +
                (t >= 0.038
                  ? (noise * 0.31 + tone(870 * t) * 0.11) * Math.exp(-121 * (t - 0.038))
                  : 0)
              break
            case 'splash':
              y = (1.4 * low + 0.56 * mid) * Math.exp(-2 * t)
              break
          }
          const index = 44 + i * 2
          const value =
            b.readInt16LE(index) + y * 27000 * Math.min(1, (i - offset) / 180, (end - i) / 2300)
          b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(value))), index)
        }
        return { shot, frame, sound }
      })
      const file = output(io, 'effects.wav')
      writeFileSync(file, b, { flag: 'wx' })
      const item = await ingest(io, file, e.name + ' · 拟音.wav', '本机原创拟音', true)
      return {
        ...item,
        output: sheet,
        detail: e.name + ' · 独立拟音 ' + sheet.map((x) => x.frame + ' 帧 ' + x.sound).join('、'),
      }
    },
  }
}
