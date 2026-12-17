import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { join, extname, basename } from 'node:path'
import { z } from 'zod'
import type { StudioIO } from '../../pack.ts'
import { fps, sampleRate } from '../../../shared/video.ts'
import type { StudioAsset, FileKind } from '../../../shared/studio.ts'
import { fault } from './model.ts'

type Command = 'ffmpeg' | 'ffprobe' | 'say' | 'qwen' | 'review'
const voiceRoot = () =>
  process.env.TAICHU_TTS_DIR || join(process.env.HOME || '/nonexistent', '.taichu', 'video-local')

export const reviewRoot = () => process.env.TAICHU_REVIEW_DIR || join(voiceRoot(), 'review')
function executable(name: Command) {
  if (name === 'review') return join(reviewRoot(), 'env/bin/python')
  if (name === 'qwen') {
    const binary = join(voiceRoot(), 'speech/bin/python')
    if (!fs.existsSync(binary)) fault('未配置本机 Qwen3-TTS，请选择系统语音或导入录音。')
    return binary
  }
  const file =
    name === 'say'
      ? '/usr/bin/say'
      : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
          .map((d) => join(d, name))
          .find((f) => fs.existsSync(f))
  if (!file || !fs.existsSync(file)) fault('本机未找到 ' + name + '。请安装本地媒体工具。')
  return file
}
const opts = [
  '-v',
  'error',
  '-nostdin',
  '-n',
  '-filter_threads',
  '2',
  '-filter_complex_threads',
  '2',
]
export function run(io: StudioIO, name: Command, args: string[], input?: string, limitMs = 240000) {
  io.signal.throwIfAborted()
  const bin = executable(name)
  return new Promise<string>((resolve, reject) => {
    const proc = spawn(bin, name === 'ffmpeg' ? [...opts, ...args] : args, {
      cwd: io.dir,
      env: {
        PATH: '/usr/bin:/bin',
        LANG: 'zh_CN.UTF-8',
        TMPDIR: io.dir,
        HOME: io.dir,
        HF_HUB_OFFLINE: '1',
        TRANSFORMERS_OFFLINE: '1',
        HF_HUB_DISABLE_TELEMETRY: '1',
      },
      stdio: 'pipe',
    })
    let message = '',
      out = '',
      timeout = false,
      size = false
    const cancel = () => {
      proc.kill('SIGKILL')
    }
    const timer = setTimeout(() => {
      timeout = true
      cancel()
    }, limitMs)
    io.signal.addEventListener('abort', cancel, { once: true })
    proc.stdin.on('error', () => {})
    proc.stdin.end(input)
    proc.stdout.setEncoding('utf8').on('data', (chunk) => {
      out += chunk
      if (out.length > 1_000_000) {
        size = true
        cancel()
      }
    })
    proc.stderr.setEncoding('utf8').on('data', (chunk) => {
      message = (message + chunk).slice(0, 800)
    })
    proc.once('error', () => {
      message = '无法启动 ' + name
    })
    proc.once('close', (code) => {
      clearTimeout(timer)
      io.signal.removeEventListener('abort', cancel)
      if (io.signal.aborted) return reject(Error('CANCELLED'))
      if (timeout) return reject(Error('TIMEOUT'))
      if (size) return reject(Error('OUTPUT_LIMIT'))
      if (code !== 0)
        return reject(
          Error('STUDIO:' + name + ' 未完成。' + message.replaceAll(io.dir, '…').slice(0, 280)),
        )
      resolve(out)
    })
  })
}

const mediaExt: Record<string, [FileKind, string]> = {
  mp4: ['video', 'mov'],
  mov: ['video', 'mov'],
  m4v: ['video', 'mov'],
  webm: ['video', 'matroska'],
  png: ['image', 'png_pipe'],
  jpg: ['image', 'jpeg_pipe'],
  jpeg: ['image', 'jpeg_pipe'],
  webp: ['image', 'webp_pipe'],
  wav: ['audio', 'wav'],
  aiff: ['audio', 'aiff'],
  aif: ['audio', 'aiff'],
  mp3: ['audio', 'mp3'],
  m4a: ['audio', 'mov'],
  aac: ['audio', 'aac'],
  flac: ['audio', 'flac'],
}
function type(path: string) {
  const ext = extname(path).slice(1).toLowerCase()
  if (!Object.hasOwn(mediaExt, ext)) fault('不支持的素材格式。')
  const [kind, format] = mediaExt[ext]!
  return { ext, kind, format }
}
// Force the expected elementary stream/container. Never let a playlist or URL select other inputs.
export function source(file: string, extra: string[] = []) {
  const { format } = type(file)
  return ['-protocol_whitelist', 'file', '-f', format, ...extra, '-i', file]
}
const stream = z.object({
  codec_type: z.string(),
  codec_name: z.string().optional(),
  color_space: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  duration: z.string().optional(),
  nb_frames: z.string().optional(),
  nb_read_frames: z.string().optional(),
  avg_frame_rate: z.string().optional(),
  sample_rate: z.string().optional(),
  start_time: z.string().optional(),
})
const probeResult = z.object({
  streams: z.array(stream),
  format: z.object({ duration: z.string().optional() }),
})
export async function probe(io: StudioIO, file: string, verify = false) {
  const { kind } = type(file)
  const args = [
    '-v',
    'error',
    ...(verify ? ['-count_frames'] : []),
    ...source(file),
    '-show_entries',
    'stream=codec_type,codec_name,color_space,width,height,avg_frame_rate,duration,start_time,nb_frames,nb_read_frames,sample_rate:format=duration',
    '-of',
    'json',
  ]
  const json = probeResult.parse(JSON.parse(await run(io, 'ffprobe', args)))
  const video = json.streams.find((s) => s.codec_type === 'video'),
    audio = json.streams.find((s) => s.codec_type === 'audio')
  if (
    kind !== 'audio' &&
    (!video?.width ||
      !video.height ||
      video.width * video.height > 24_000_000 ||
      Math.max(video.width, video.height) > 8192)
  )
    fault('画面缺失或分辨率超出范围。')
  if (kind === 'audio' && !audio) fault('素材中没有音轨。')
  const seconds =
    kind === 'image'
      ? 0
      : Number((kind === 'audio' ? audio : video)?.duration ?? json.format.duration)
  if (kind !== 'image' && (!Number.isFinite(seconds) || seconds <= 0 || seconds > 7200))
    fault('媒体时长无效或超过两小时。')
  return { video, audio, seconds }
}
export const encodeVideo = [
  '-c:v',
  'libx264',
  '-preset',
  'veryfast',
  '-threads',
  '4',
  '-crf',
  '17',
  '-pix_fmt',
  'yuv420p',
  '-g',
  '25',
]
export const encodeAudio = ['-c:a', 'aac', '-b:a', '192k', '-ar', String(sampleRate), '-ac', '2']
export const output = (io: StudioIO, name: string) => join(io.dir, name)
export function scaled(w: number, h: number, fit: 'cover' | 'contain' = 'cover') {
  return fit === 'cover'
    ? 'scale=' +
        w +
        ':' +
        h +
        ':out_color_matrix=bt709:out_range=tv:force_original_aspect_ratio=increase:force_divisible_by=2,crop=' +
        w +
        ':' +
        h +
        ',setsar=1'
    : 'scale=' +
        w +
        ':' +
        h +
        ':out_color_matrix=bt709:out_range=tv:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=' +
        w +
        ':' +
        h +
        ':(ow-iw)/2:(oh-ih)/2:black,setsar=1'
}
export async function verifyFilm(
  io: StudioIO,
  file: string,
  frames: number,
  w: number,
  h: number,
  audioRequired = true,
) {
  const info = await probe(io, file, true)
  const { video, audio } = info
  if (
    !video ||
    Number(video.nb_read_frames) !== frames ||
    video.width !== w ||
    video.height !== h ||
    video.avg_frame_rate !== fps + '/1' ||
    Math.abs(Number(video.start_time)) > 0.04 ||
    video.codec_name !== 'h264'
  )
    fault('导出画面帧数、编码或尺寸不符。')
  if (
    audioRequired &&
    (!audio ||
      !Number.isFinite(Number(audio.duration)) ||
      Math.abs(Number(audio.duration) - frames / fps) > 0.045 ||
      Math.abs(Number(audio.start_time)) > 0.04 ||
      Number(audio.sample_rate) !== sampleRate)
  )
    fault('音轨缺失或时长不符。')
  await run(io, 'ffmpeg', [
    '-xerror',
    ...source(file),
    '-map',
    '0:v',
    '-map',
    '0:a?',
    '-f',
    'null',
    '-',
  ])
  return { frames, width: w, height: h, duration: frames / fps, hasAudio: !!audio }
}
async function thumbnail(io: StudioIO, file: string, name: string) {
  const poster = output(io, 'poster.jpg')
  await run(io, 'ffmpeg', [
    ...source(file),
    '-frames:v',
    '1',
    '-vf',
    'scale=320:-2',
    '-q:v',
    '3',
    poster,
  ])
  return io.put(poster, { name, kind: 'image', ext: 'jpg', internal: true, origin: 'thumbnail' })
}

export async function ingest(
  io: StudioIO,
  file: string,
  name: string,
  origin: string,
  generated = false,
) {
  const { kind, ext } = type(file)
  const { video, audio, seconds } = await probe(io, file)
  io.progress(28, '已识别素材，准备本机预览。')
  let proxy: string | undefined,
    poster: string | undefined,
    frames: number | undefined,
    samples: number | undefined
  if (kind === 'video') {
    const playable = output(io, 'proxy.mp4')
    await run(io, 'ffmpeg', [
      '-xerror',
      ...source(file),
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-vf',
      'fps=25,scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1',
      ...encodeVideo,
      ...encodeAudio,
      '-movflags',
      '+faststart',
      playable,
    ])
    const checked = await probe(io, playable, true)
    frames = Number(checked.video?.nb_read_frames)
    if (
      !Number.isSafeInteger(frames) ||
      !frames ||
      !!audio !== !!checked.audio ||
      Math.abs(frames / fps - seconds) > 0.25
    )
      fault('转码前后时长或音轨不符。')
    proxy = await io.put(playable, {
      name,
      kind: 'video',
      ext: 'mp4',
      internal: true,
      frames,
      origin: 'proxy',
    })
    poster = await thumbnail(io, playable, name)
  } else if (kind === 'audio') {
    const wav = output(io, 'preview.wav')
    await run(io, 'ffmpeg', [
      '-xerror',
      ...source(file),
      '-map',
      '0:a:0',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      wav,
    ])
    const check = await probe(io, wav)
    samples = Math.round(check.seconds * sampleRate)
    frames = Math.ceil(check.seconds * fps)
    if (!frames || !samples) fault('音频为空。')
    proxy = await io.put(wav, {
      name,
      kind: 'audio',
      ext: 'wav',
      internal: true,
      frames,
      samples,
      origin: 'proxy',
    })
  } else {
    poster = await thumbnail(io, file, name)
  }
  io.progress(95, '正在核对素材摘要。')
  const media = await io.put(file, {
    name,
    kind,
    ext,
    origin,
    duration: seconds || undefined,
    width: video?.width,
    colorSpace: video?.color_space,
    height: video?.height,
    frames,
    samples,
    proxy,
    poster,
    hasAudio: !!audio,
  })
  return { media, detail: generated ? '生成完成，待选择。' : '已导入，原件未修改。' }
}
export async function speak(
  io: StudioIO,
  name: string,
  text: string,
  voice: string,
  rate: number,
  direction?: string,
) {
  if (/[\[\]\x00-\x08]/.test(text)) fault('不支持语音控制标记，请使用纯文字。')
  if (voice.startsWith('qwen:')) {
    const key = voice.slice(5)
    const model = join(voiceRoot(), 'Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit')
    if (!fs.existsSync(join(model, 'model.safetensors'))) fault('请先配置本机 Qwen3-TTS 权重。')
    io.progress(12, '正在使用本机 Qwen3-TTS 配音。')
    const style =
      direction?.trim() ||
      (key === 'uncle_fu'
        ? '中年人，语气温厚，平实自然，语速正常。'
        : '克制的电影对白，轻声、真诚、语速正常，自然地说话。')
    await run(io, 'qwen', [
      '-I',
      '-m',
      'mlx_audio.tts.generate',
      '--model',
      model,
      '--voice',
      key,
      '--text=' + text,
      '--instruct',
      style,
      '--lang_code',
      'Chinese',
      '--join_audio',
      '--file_prefix',
      'voice',
      '--output_path',
      io.dir,
      '--audio_format',
      'wav',
    ])
    const file = output(io, 'line.wav')
    await run(io, 'ffmpeg', [
      ...source(output(io, 'voice.wav')),
      ...(rate === 155 ? [] : ['-af', 'atempo=' + rate / 155]),
      '-ar',
      '48000',
      '-ac',
      '1',
      file,
    ])
    return ingest(io, file, name + '.wav', 'Qwen3-TTS · ' + key, true)
  }
  const file = output(io, 'speech.aiff')
  io.progress(10, '正在本机合成对白。')
  await run(io, 'say', ['-v', voice, '-r', String(rate), '-o', file, '-f', '-'], text)
  const result = await ingest(io, file, name + '.aiff', '系统语音 · ' + voice, true)
  return result
}
export async function imported(io: StudioIO, name: string) {
  if (!io.input) fault('请从本机选择文件。')
  return ingest(io, io.input, basename(name), '本机导入')
}
export function mediaAt(index: StudioAsset[], id: string) {
  const item = index.find((a) => a.id === id)
  if (!item) fault('素材不存在。')
  return item
}
