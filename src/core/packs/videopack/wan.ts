import fs from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { StudioIO } from '../../pack.ts'
import { wanSizes, dimensions, aspectOptions } from '../../../shared/video.ts'
import { asset, fault, hash } from './model.ts'
import { ingest, probe, output, source, run } from './media.ts'

export function service() {
  const port = Number(process.env.TAICHU_COMFY_PORT)
  return Number.isInteger(port) && port > 1023 && port <= 65535 ? port : undefined
}
export const parameters = z
  .strictObject({
    model: z.literal('Wan2.2-TI2V-5B'),
    prompt: z.string().trim().min(1).max(4000),
    reference: z.enum(['shot', 'cast', 'location', 'none']),
    image: asset.optional(),
    seed: z.int().min(0).max(4294967295),
    width: z.int(),
    height: z.int(),
    length: z
      .int()
      .min(17)
      .max(121)
      .refine((n) => n % 4 === 1),
    steps: z.int().min(8).max(50),
    fps: z.literal(24),
    cfg: z.literal(5),
    shift: z.literal(8),
    sampler: z.literal('uni_pc'),
    scheduler: z.literal('simple'),
  })
  .refine(
    (v) =>
      aspectOptions.some((a) =>
        wanSizes.some((size) => {
          const { width, height } = dimensions(a, size, 32)
          return v.height === height && v.width === width
        }),
      ) && (v.reference === 'none') === !v.image,
  )
type Params = z.infer<typeof parameters>

// Fixed stock nodes. A project supplies text, numbers and a verified image, never a workflow.
function workflow(id: string, p: Params) {
  const node = (class_type: string, inputs: Record<string, unknown>) => ({ class_type, inputs })
  return {
    1: node('UNETLoader', {
      unet_name: 'wan2.2_ti2v_5B_fp16.safetensors',
      weight_dtype: 'default',
    }),
    2: node('CLIPLoader', {
      clip_name: 'umt5_xxl_fp16.safetensors',
      type: 'wan',
      device: 'default',
    }),
    3: node('VAELoader', { vae_name: 'wan2.2_vae.safetensors' }),
    4: node('CLIPTextEncode', { text: p.prompt, clip: ['2', 0] }),
    5: node('CLIPTextEncode', {
      text: 'overexposed, distracting text, shaky camera, watermarks, graphic violence, deformed faces, extra people, exaggerated movements, blurry image, flicker, distortion, duplicate objects, sudden cut',
      clip: ['2', 0],
    }),
    6: node('ModelSamplingSD3', { model: ['1', 0], shift: p.shift }),
    7: node('Wan22ImageToVideoLatent', {
      vae: ['3', 0],
      width: p.width,
      height: p.height,
      length: p.length,
      batch_size: 1,
      ...(p.image ? { start_image: ['12', 0] } : {}),
    }),
    8: node('KSampler', {
      model: ['6', 0],
      positive: ['4', 0],
      negative: ['5', 0],
      seed: p.seed,
      steps: p.steps,
      cfg: p.cfg,
      sampler_name: p.sampler,
      scheduler: p.scheduler,
      denoise: 1,
      latent_image: ['7', 0],
    }),
    9: node('VAEDecodeTiled', {
      samples: ['8', 0],
      vae: ['3', 0],
      tile_size: 384,
      overlap: 64,
      temporal_size: 32,
      temporal_overlap: 8,
    }),
    10: node('CreateVideo', { images: ['9', 0], fps: p.fps }),
    11: node('SaveVideo', {
      video: ['10', 0],
      filename_prefix: 'taichu-' + id,
      format: 'mp4',
      'format.codec': 'h264',
    }),
    ...(p.image ? { 12: node('LoadImage', { image: id + '.png' }) } : {}),
  }
}

const info = z.object({
  system: z.object({ comfyui_version: z.string().max(40), argv: z.array(z.string()) }),
})
const entry = z.object({
  prompt: z.array(z.unknown()),
  status: z.object({ status_str: z.string(), completed: z.boolean() }),
  outputs: z.record(z.string(), z.unknown()),
})
const video = z.object({
  images: z
    .array(z.object({ filename: z.string(), subfolder: z.literal(''), type: z.literal('output') }))
    .length(1),
})
async function bytes(response: Response, limit: number) {
  const reader = response.body?.getReader()
  if (!reader) throw Error('UNKNOWN')
  const chunks: Buffer[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return Buffer.concat(chunks)
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      fault('本机服务返回的数据过大。')
    }
    chunks.push(Buffer.from(value))
  }
}

// WebSocket only drives progress. The job's own history and independent decode decide success.
function listen(port: number, io: StudioIO, steps: number) {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws?clientId=' + io.id)
  const progress = z.object({
    type: z.literal('progress'),
    data: z.object({
      prompt_id: z.literal(io.id),
      node: z.literal('8'),
      value: z.int().positive().max(steps),
      max: z.literal(steps),
    }),
  })
  socket.onmessage = (event) => {
    if (io.signal.aborted || typeof event.data !== 'string' || event.data.length > 8192) return
    let data: unknown
    try {
      data = JSON.parse(event.data)
    } catch {
      return
    }
    const parsed = progress.safeParse(data)
    if (!parsed.success) return
    const step = parsed.data.data.value
    try {
      io.progress(20 + (62 * step) / steps, '扩散采样 ' + step + ' / ' + steps)
    } catch {
      socket.close()
    }
  }
  socket.onerror = () => {}
  return () => {
    socket.onmessage = null
    socket.close()
  }
}

export async function checkMotion(io: StudioIO, file: string) {
  const log = await run(io, 'ffmpeg', [
    ...source(file),
    '-vf',
    'scale=90:160:flags=area,format=yuv420p,tblend=all_mode=difference,signalstats,metadata=mode=print:key=lavfi.signalstats.YAVG:file=-',
    '-an',
    '-f',
    'null',
    '-',
  ])
  const changes = Array.from(log.matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g), (m) =>
    Number(m[1]),
  )
  const peak = Math.max(...changes)
  if (!Number.isFinite(peak)) fault('无法核对镜内亮度变化。')
  return { peak, frame: changes.indexOf(peak) + 1 }
}

export async function runWan(io: StudioIO, port: number, p: Params, recover?: string) {
  const id = recover ?? io.id
  const base = 'http://127.0.0.1:' + port
  let sent = !!recover
  const fetchLocal = async (path: string, init?: RequestInit) => {
    const res = await fetch(base + path, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.any([io.signal, AbortSignal.timeout(45000)]),
    })
    if (res.status === 400 && path === '/prompt')
      fault('本机服务拒绝了生成参数，请核对 Wan 2.2 权重及节点。')
    if (!res.ok) throw Error('UNKNOWN')
    return res
  }
  const json = async (path: string, init?: RequestInit): Promise<unknown> =>
    JSON.parse((await bytes(await fetchLocal(path, init), 2 * 1024 * 1024)).toString())
  const graph = workflow(id, p)
  let stop: (() => void) | undefined
  try {
    io.progress(2, '检查本机离线生成环境。', recover)
    const { system } = info.parse(await json('/system_stats'))
    if (!system.argv.includes('--offline') || !system.argv.includes('--disable-all-custom-nodes'))
      fault('请使用离线模式并禁用自定义节点，未提交。')
    if (!recover) {
      if (p.image) {
        io.progress(6, '核对首帧并移除图片附带信息。')
        const png = output(io, 'frame.png')
        await run(io, 'ffmpeg', [
          ...source(await io.source(p.image)),
          '-map_metadata',
          '-1',
          '-frames:v',
          '1',
          '-vf',
          'scale=2048:2048:force_original_aspect_ratio=decrease',
          png,
        ])
        const body = new FormData()
        body.set(
          'image',
          new Blob([new Uint8Array(await fs.promises.readFile(png))], { type: 'image/png' }),
          id + '.png',
        )
        io.recheck()
        const uploaded = await json('/upload/image', { method: 'POST', body })
        if (
          !z
            .object({
              name: z.literal(id + '.png'),
              type: z.literal('input'),
              subfolder: z.literal(''),
            })
            .safeParse(uploaded).success
        )
          fault('首帧写入未确认，未提交。')
      }
      stop = listen(port, io, p.steps)
      // Persist the chosen id before the only POST that starts a generation.
      io.recheck()
      io.progress(12, '向本机提交一次请求。', id)
      sent = true
      const receipt = await json('/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: io.id, prompt_id: id, prompt: graph }),
      })
      if (!z.object({ prompt_id: z.literal(id) }).safeParse(receipt).success) throw Error('UNKNOWN')
    }
    io.progress(20, recover ? '只核对原任务，不重复提交。' : '已受理，等待本机推理。', id)
    const until = Date.now() + (recover ? 30000 : 6 * 3600000)
    while (Date.now() < until) {
      const records = z.record(z.string(), entry).parse(await json('/history/' + id))
      const record = records[id]
      if (!record) {
        await wait(2400, undefined, { signal: io.signal })
        continue
      }
      if (record.prompt[1] !== id || !isDeepStrictEqual(graph, record.prompt[2]))
        fault('返回的任务或参数不一致，未接收。')
      if (record.status.status_str !== 'success' || !record.status.completed)
        fault('本机视频任务未完成，原画面仍保留。请检查服务日志。')
      const item = video.safeParse(record.outputs['11'])
      const name = item.success ? item.data.images[0].filename : ''
      if (!name.startsWith('taichu-' + id + '_') || !/^[a-z0-9_-]+\.mp4$/.test(name))
        fault('本机生成文件与任务号不符。')
      io.progress(86, '核对本机结果的分辨率、帧数和时长。')
      const file = output(io, 'take.mp4')
      const data = await bytes(
        await fetchLocal(
          '/view?' + new URLSearchParams({ filename: name, type: 'output', subfolder: '' }),
        ),
        128 * 1024 * 1024,
      )
      await fs.promises.writeFile(file, data, { flag: 'wx' })
      const { video: v, seconds } = await probe(io, file, true)
      if (
        v?.codec_name !== 'h264' ||
        v.width !== p.width ||
        v.height !== p.height ||
        Number(v.nb_read_frames) !== p.length ||
        v.avg_frame_rate !== '24/1' ||
        Math.abs(seconds - p.length / p.fps) > 0.01
      )
        fault('输出与请求的尺寸、帧数或时长不符。')
      const change = await checkMotion(io, file)
      const result = await ingest(io, file, '候选 · ' + id.slice(0, 8) + '.mp4', p.model, true)
      return {
        ...result,
        detail: change.peak >= 25 ? '画面变化较大，请在候选中逐帧核对。' : result.detail,
        output: {
          change,
          version: system.comfyui_version,
          graph,
          requestDigest: hash(graph),
          seconds,
          sha: result.media,
        },
      }
    }
    throw Error('UNKNOWN')
  } catch (err) {
    if (io.signal.aborted) {
      if (sent && !recover && io.signal.reason?.message === 'CANCELLED') {
        await fetch(base + '/api/jobs/' + id + '/cancel', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        }).catch(() => {})
      }
      throw Error('CANCELLED')
    }
    if (err instanceof Error && err.message.startsWith('STUDIO:')) throw err
    if (sent) throw Error('UNKNOWN')
    fault('本机 ComfyUI 未就绪，未提交生成请求。')
  } finally {
    stop?.()
  }
}
