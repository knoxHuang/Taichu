import { readFileSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import type { StudioIO, StudioTask } from '../../pack.ts'
import type { StudioLink } from '../../../shared/studio.ts'
import {
  visualInputs,
  direction,
  shotCriteria,
  dimensions,
  timeline,
  type Project,
  type Shot,
  type Episode,
} from '../../../shared/video.ts'
import { ingest, output, run, source, probe } from './media.ts'
import { fault, hash, parse } from './model.ts'

async function send(io: StudioIO, link: StudioLink | undefined, data: Record<string, unknown>) {
  if (!link) fault('需要在桌面重新选择服务并授权。')
  io.recheck()
  io.progress(15, '发送本次获准的素材', io.id)
  try {
    const response = await fetch('http://127.0.0.1:' + link.port + '/run', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([io.signal, AbortSignal.timeout(910000)]),
      headers: { Authorization: 'Bearer ' + link.nonce, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, id: io.id }),
    })
    if (response.status === 403) fault('未获外发授权。')
    if (response.status !== 200 || !response.body) throw Error('UNKNOWN')
    const parts: Buffer[] = []
    let size = 0
    for await (const part of response.body) {
      size += part.length
      if (size > 128 * 1024 * 1024) throw Error('UNKNOWN')
      parts.push(Buffer.from(part))
    }
    io.recheck()
    return Buffer.concat(parts)
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('STUDIO:')) throw err
    throw Error('UNKNOWN')
  }
}

export function customMedia(
  p: Project,
  s: Shot,
  kind: 'video' | 'image',
  profile: string,
  link?: StudioLink,
): StudioTask {
  const prompt = direction(p, s)
  const request = {
    kind,
    profile,
    prompt,
    frames: kind === 'image' ? 1 : s.frames,
    fps: 25,
    ...dimensions(p.aspect, 720),
  }
  return {
    target: s.id,
    signature: hash([s.id, request, s.reference]),
    provider: '自定义 · ' + profile.slice(0, 8),
    label: '制作' + (kind === 'image' ? '关键帧' : '镜头') + ' · ' + s.title,
    recipe: {
      inputs: visualInputs(p, s),
      request: {
        ...request,
        protocol: 'taichu.media/1',
        model: link?.models?.find((x) => x.id === profile)?.model,
        reference: kind === 'video' ? s.reference : undefined,
        recovery: 'manual',
      },
    },
    async run(io) {
      let image: string | undefined
      if (kind === 'video' && s.reference) {
        const frame = output(io, 'input.png')
        await run(io, 'ffmpeg', [
          ...source(await io.source(s.reference)),
          '-map_metadata',
          '-1',
          '-frames:v',
          '1',
          '-vf',
          'scale=1280:1280:force_original_aspect_ratio=decrease',
          frame,
        ])
        image = readFileSync(frame, 'base64')
      }
      const bytes = await send(io, link, {
        ...request,
        image,
        sha: image ? s.reference : undefined,
      })
      const ext = kind === 'video' ? '.mp4' : '.png',
        file = output(io, 'result' + ext)
      writeFileSync(file, bytes, { flag: 'wx' })
      const { video } = await probe(io, file, true)
      if (
        !video ||
        video.width !== request.width ||
        video.height !== request.height ||
        Number(video.nb_read_frames) !== request.frames ||
        (kind === 'video' && (video.avg_frame_rate !== '25/1' || video.codec_name !== 'h264'))
      )
        fault('自定义服务返回的帧数、编码或尺寸不符合请求。')
      return ingest(io, file, s.title + ext, '自定义 · ' + profile, true)
    },
  }
}
export const findings = z.strictObject({
  findings: z
    .array(
      z.strictObject({
        frame: z.int().nonnegative(),
        issue: z.string().min(1).max(300),
        evidence: z.string().min(1).max(350),
      }),
    )
    .max(32),
})
export function inspectSamples(
  p: Project,
  e: Episode,
  sha: string,
  profile: string,
  link?: StudioLink,
): StudioTask {
  const rows = timeline(e)
  const frames = rows
    .slice(0, 8)
    .flatMap((r) => [r.start, Math.floor((r.start + r.end - 1) / 2), r.end - 1])
  const request = {
    kind: 'review',
    profile,
    sha,
    frames,
    prompt:
      '仅报告有直接反证的核心事实。未看清或缺少证据不要推断。另核对字幕和前30秒对白，仅返回有时间证据的问题。' +
      JSON.stringify(
        rows
          .slice(0, 8)
          .map((r) => [
            r.start,
            r.end,
            shotCriteria(p, r.shot).required.slice(0, 200),
            r.shot.line.slice(0, 100),
          ]),
      ),
  }
  return {
    target: e.id,
    signature: hash(request),
    provider: '视听检查',
    label: '复核画面与听感',
    recipe: {
      request: {
        ...request,
        protocol: 'taichu.media/1',
        model: link?.models?.find((x) => x.id === profile)?.model,
        recovery: 'manual',
      },
    },
    async run(io) {
      const film = await io.source(sha)
      const audio = output(io, 'sound.wav')
      await run(io, 'ffmpeg', [
        ...source(film),
        '-t',
        '30',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-vn',
        audio,
      ])
      const images = []
      for (const frame of frames) {
        const file = output(io, frame + '-' + images.length + '.jpg')
        await run(io, 'ffmpeg', [
          ...source(film, ['-ss', String(frame / 25)]),
          '-frames:v',
          '1',
          '-vf',
          'scale=480:480:force_original_aspect_ratio=decrease',
          file,
        ])
        images.push(readFileSync(file, 'base64'))
      }
      const reply = await send(io, link, {
        ...request,
        images,
        audio: readFileSync(audio, 'base64'),
      })
      const result = parse(findings, JSON.parse(reply.toString()))
      if (
        result.findings.some(
          (f) => !frames.includes(f.frame) && f.frame >= Math.min(750, rows.at(-1)!.end),
        )
      )
        fault('审片报告包含观察范围外的时间点。')
      return { output: result, detail: '已取得视听模型报告，仅覆盖取样片段。' }
    },
  }
}
