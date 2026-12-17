// E4/E5. Only a local, offline ComfyUI with the stock Wan nodes. No partner or custom nodes.
import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const [dir, shot = '02', mode = 'i2v', size = '288', frames = '49', steps = '20', seed = '2807'] =
  process.argv.slice(2)
const port = Number(process.env.TAICHU_COMFY_PORT)
assert(Number.isInteger(port) && port > 1023 && port <= 65535)
const base = 'http://127.0.0.1:' + port
const out = fs.mkdtempSync('/tmp/taichu-wan-')
console.log(out)
const address = async (path, options = {}) => {
  const response = await fetch(base + path, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  })
  if (!response.ok) throw Error(response.status + ' ' + (await response.text()).slice(0, 1200))
  return response
}
const prompts = {
  '01': 'Wide static street view through the shop window. Rain streaks, trickling water down the roof. A woman lowers one brass alarm clock gently into a paper carton. The outside enamel lamp is dark.',
  '02': 'Close side profile. She is very still, listening to an old dark green phone at her right ear. She gently blinks once and breathes out. Sadness in her downcast eyes. The camera pushes in very slowly. Rain slides down the window.',
  '03': 'An extreme close view of an old green mobile phone held in one hand, a voice memo on its screen. The phone stays still. Warm clock bokeh in the background.',
  '04': 'Medium shot from behind, she leans forward and slowly closes the cardboard box in front of the window then stops. Only her back is seen. A brass clock on the worktop. The small green mobile phone lies flat on the wooden table. Still camera.',
  '05': 'Extreme closeup of a vintage porcelain and brass switch. Her single index finger clicks the switch up. A pool of warm light spreads along the dark wood. Fingers withdraw.',
  '06': 'Wide shot of the store from the wet alley looking through a rainy front window. An emerald green enamel wall lamp glowing brightly. The woman carrying a carton walks away to the left and exits. Soft ripples in the puddles. Fixed camera.',
}
const prompt =
  'Hand painted cinematic Chinese drama, rainy night, old watch repair shop by a Suzhou canal, teal shadows and amber desk lamp. Lin, a thirty-one year old Chinese woman with short black bob, rust red barrette, grey sweater. ' +
  prompts[shot]
const name = randomUUID()
const node = (class_type, inputs) => ({ class_type, inputs })
const graph = {
  1: node('UNETLoader', { unet_name: 'wan2.2_ti2v_5B_fp16.safetensors', weight_dtype: 'default' }),
  2: node('CLIPLoader', { clip_name: 'umt5_xxl_fp16.safetensors', type: 'wan', device: 'default' }),
  3: node('VAELoader', { vae_name: 'wan2.2_vae.safetensors' }),
  4: node('CLIPTextEncode', { text: prompt, clip: ['2', 0] }),
  5: node('CLIPTextEncode', {
    text: 'overexposed, distracting text, shaky camera, watermarks, graphic violence, deformed faces, extra people, exaggerated movements, blurry image, flicker, distortion, duplicate objects, sudden cut',
    clip: ['2', 0],
  }),
  6: node('ModelSamplingSD3', { model: ['1', 0], shift: 8 }),
  7: node('Wan22ImageToVideoLatent', {
    vae: ['3', 0],
    width: +size,
    height: Math.round((+size * 16) / 9 / 32) * 32,
    length: +frames,
    batch_size: 1,
  }),
  8: node('KSampler', {
    model: ['6', 0],
    positive: ['4', 0],
    negative: ['5', 0],
    seed: +seed,
    steps: +steps,
    cfg: 5,
    sampler_name: 'uni_pc',
    scheduler: 'simple',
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
  10: node('CreateVideo', { images: ['9', 0], fps: 24 }),
  11: node('SaveVideo', {
    video: ['10', 0],
    filename_prefix: 'trial-' + name,
    format: 'mp4',
    'format.codec': 'h264',
  }),
}
if (process.env.TAICHU_WAN_DECODE === 'full')
  graph[9] = node('VAEDecode', { samples: ['8', 0], vae: ['3', 0] })
if (process.env.TAICHU_WAN_SHIFT) graph[6].inputs.shift = Number(process.env.TAICHU_WAN_SHIFT)
if (process.env.TAICHU_WAN_ENGLISH === '0')
  graph[4].inputs.text =
    '手绘动画，近景。雨夜江南的老修表店，黑色齐耳短发的中国成年女子穿着灰色毛衣，红发卡，手中拿着墨绿色手机紧贴耳边，安静地倾听。低垂的眼眸含着泪光。她缓慢眨眼，轻轻呼吸。窗外雨水落下，台灯亮着温暖的光。同一机位的连续镜头，缓慢推进。'
let reference
if (mode !== 't2v') {
  const file = fs.readFileSync(join(dir, shot + '.png'))
  reference = createHash('sha256').update(file).digest('hex')
  const body = new FormData()
  body.set('image', new Blob([file], { type: 'image/png' }), name + '.png')
  const uploaded = await (await address('/upload/image', { method: 'POST', body })).json()
  assert.equal(uploaded.name, name + '.png')
  graph[12] = node('LoadImage', { image: uploaded.name })
  graph[7].inputs.start_image = ['12', 0]
  if (mode === 'io') {
    delete graph[9]
    graph[13] = node('ImageScale', {
      image: ['12', 0],
      upscale_method: 'lanczos',
      width: 288,
      height: 512,
      crop: 'center',
    })
    graph[10].inputs.images = ['13', 0]
    for (let i = 1; i <= 8; i++) delete graph[i]
  }
}
const start = Date.now()
const data = { client_id: randomUUID(), prompt_id: name, prompt: graph }
fs.writeFileSync(
  join(out, 'request.json'),
  JSON.stringify({ data, reference, mode, shot }, null, 2),
)
const receipt = await (
  await address('/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
).json()
console.log(receipt)
assert.equal(receipt.prompt_id, name)
for (let i = 0; i < 3600; i++) {
  const history = await (await address('/history/' + name)).json()
  if (!history[name]) {
    await wait(mode === 'io' ? 500 : 2500)
    continue
  }
  const { outputs, status } = history[name]
  const item = (outputs['11']?.images ?? outputs['11']?.videos)?.[0]
  if (status.status_str !== 'success' || !item) {
    console.log(status.status_str, JSON.stringify(outputs).slice(0, 350))
    throw Error('generation failed')
  }
  const response = await address(
    '/view?' +
      new URLSearchParams({ filename: item.filename, subfolder: item.subfolder, type: item.type }),
  )
  const file = Buffer.from(await response.arrayBuffer())
  const path = join(out, 'result.mp4')
  fs.writeFileSync(path, file)
  const probe = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=width,height,nb_frames,codec_type,duration',
      '-of',
      'json',
      path,
    ]),
  )
  const result = {
    ms: Date.now() - start,
    sha: createHash('sha256').update(file).digest('hex'),
    probe,
  }
  fs.writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2))
  console.log(result)
  assert.equal(+probe.streams[0].nb_frames, mode === 'io' ? 1 : +frames)
  process.exit(0)
}
throw Error('Timed out; query existing job before resubmission')
