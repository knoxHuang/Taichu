// Explicit local launch only. No downloads, third-party nodes, user-defined graphs or remote hosts.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const [workspace, extra] = process.argv.slice(2)
if (extra || (workspace?.startsWith('-') && workspace !== '--server'))
  throw Error('用法 npm run video -- [工作区目录或 --server]')
const root = join(homedir(), '.taichu', 'video-local')
const python = join(root, 'venv', 'bin', 'python')
const server = join(root, 'ComfyUI')
for (const path of [
  python,
  join(server, 'main.py'),
  ...[
    'diffusion_models/wan2.2_ti2v_5B_fp16.safetensors',
    'text_encoders/umt5_xxl_fp16.safetensors',
    'vae/wan2.2_vae.safetensors',
  ].map((name) => join(server, 'models', name)),
]) {
  if (!fs.statSync(path, { throwIfNoEntry: false })?.isFile())
    throw Error('缺少本机依赖 ' + path + '。请按 README 安装，或用 npm start 离线剪辑。')
}

const test = createServer()
test.listen(0, '127.0.0.1')
await once(test, 'listening')
const address = test.address()
if (!address || typeof address === 'string') throw Error('无法分配本机端口。')
await new Promise<void>((resolve) => test.close(() => resolve()))
const port = String(address.port)
const base = 'http://127.0.0.1:' + port
const runs = join(root, 'runs')
fs.mkdirSync(runs, { recursive: true, mode: 0o700 })
const dir = fs.mkdtempSync(join(runs, 'session-'))
const output = join(dir, 'output')
const child = spawn(
  python,
  [
    '-u',
    'main.py',
    '--listen',
    '127.0.0.1',
    '--port',
    port,
    '--offline',
    '--disable-all-custom-nodes',
    '--disable-auto-launch',
    '--disable-metadata',
    '--preview-method',
    'none',
    '--cache-none',
    '--use-pytorch-cross-attention',
    '--fp16-unet',
    '--fp16-text-enc',
    '--fp32-vae',
    '--input-directory',
    join(dir, 'input'),
    '--temp-directory',
    join(dir, 'tmp'),
    '--output-directory',
    output,
  ],
  {
    cwd: server,
    stdio: 'inherit',
    env: {
      HOME: homedir(),
      PATH: process.env.PATH,
      LANG: process.env.LANG,
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
      HF_HUB_DISABLE_TELEMETRY: '1',
      PYTORCH_ENABLE_MPS_FALLBACK: '1',
      DO_NOT_TRACK: '1',
    },
  },
)
const closed = once(child, 'exit')
const stop = () => {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
const get = async (route: string) => {
  const response = await fetch(base + route, {
    redirect: 'error',
    signal: AbortSignal.timeout(2500),
  })
  if (!response.ok) throw Error('本机服务未就绪。')
  return response.json()
}
try {
  const end = Date.now() + 90000
  while (true) {
    if (child.exitCode !== null || child.signalCode !== null || Date.now() >= end)
      throw Error('本机视频服务未能启动，请检查日志。')
    const stats = await get('/system_stats').catch(() => undefined)
    if (stats?.system?.argv?.includes(output)) break
    await wait(350)
  }
  console.log('TAICHU_COMFY_PORT=' + port)
  console.log('本次首帧与生成结果保存在 ' + dir)
  if (workspace === '--server') {
    await closed
  } else {
    const desktop = spawn(
      process.execPath,
      ['src/desktop/start.ts', ...(workspace ? [resolve(workspace)] : [])],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          TAICHU_COMFY_PORT: port,
          TAICHU_CPU_COMPOSITING: process.env.TAICHU_CPU_COMPOSITING ?? '1',
        },
      },
    )
    const [code] = await once(desktop, 'exit')
    process.exitCode = code ?? 1
    // Allow already accepted tasks and the current studio batch to finish on window close.
    let idle = 0
    while (idle < 3 && child.exitCode === null && child.signalCode === null) {
      const queue = await get('/queue').catch(() => undefined)
      if (queue) idle = queue.queue_running.length || queue.queue_pending.length ? 0 : idle + 1
      await wait(2000)
    }
  }
} finally {
  stop()
  await closed
}
