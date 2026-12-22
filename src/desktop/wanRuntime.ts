// Explicit local launch only. The runtime never downloads or accepts a path or graph from UI input.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { checkWan } from '../shared/wanService.ts'

const root = join(homedir(), '.taichu', 'video-local')
const python = join(root, 'venv', 'bin', 'python')
const server = join(root, 'ComfyUI')
const dependencies = [
  python,
  join(server, 'main.py'),
  ...[
    'diffusion_models/wan2.2_ti2v_5B_fp16.safetensors',
    'text_encoders/umt5_xxl_fp16.safetensors',
    'vae/wan2.2_vae.safetensors',
  ].map((name) => join(server, 'models', name)),
]

export function missingWanDependency() {
  return dependencies.find((file) => {
    try {
      return !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
    } catch {
      return true
    }
  })
}

function availablePort() {
  return new Promise<number>((resolve, reject) => {
    const listener = createServer()
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', () => {
      const address = listener.address()
      listener.close((error) => {
        if (error || !address || typeof address === 'string')
          reject(Error('无法分配本机端口。'))
        else resolve(address.port)
      })
    })
  })
}

export async function launchWan({ signal, logToFile = false }: { signal?: AbortSignal; logToFile?: boolean } = {}) {
  signal?.throwIfAborted()
  const missing = missingWanDependency()
  if (missing) throw Error('缺少本机依赖 ' + missing + '。请按 README 安装。')
  const port = await availablePort()
  signal?.throwIfAborted()
  const runs = join(root, 'runs')
  fs.mkdirSync(runs, { recursive: true, mode: 0o700 })
  const directory = fs.mkdtempSync(join(runs, 'session-'))
  const output = join(directory, 'output')
  const log = logToFile ? join(directory, 'service.log') : undefined
  const fd = log ? fs.openSync(log, 'wx', 0o600) : undefined
  const child = (() => {
    try {
      return spawn(
        python,
        [
          '-u',
          'main.py',
          '--listen', '127.0.0.1',
          '--port', String(port),
          '--offline',
          '--disable-all-custom-nodes',
          '--disable-auto-launch',
          '--disable-metadata',
          '--preview-method', 'none',
          '--cache-none',
          '--use-pytorch-cross-attention',
          '--fp16-unet',
          '--fp16-text-enc',
          '--fp32-vae',
          '--input-directory', join(directory, 'input'),
          '--temp-directory', join(directory, 'tmp'),
          '--output-directory', output,
        ],
        {
          cwd: server,
          stdio: fd === undefined ? 'inherit' : ['ignore', fd, fd],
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
    } finally {
      if (fd !== undefined) fs.closeSync(fd)
    }
  })()
  let exited = false
  const closed = new Promise<void>((resolve) => {
    // Spawn errors are reported through the same startup path as an early exit.
    child.on('error', () => {})
    child.once('close', () => {
      exited = true
      resolve()
    })
  })
  const stop = async () => {
    if (exited) return
    child.kill('SIGTERM')
    const force = setTimeout(() => child.kill('SIGKILL'), 2500)
    try {
      await closed
    } finally {
      clearTimeout(force)
    }
  }
  const queueBusy = async () => {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/queue', {
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      })
      if (!response.ok) return
      const data = await response.json()
      if (Array.isArray(data?.queue_running) && Array.isArray(data.queue_pending))
        return !!(data.queue_running.length || data.queue_pending.length)
    } catch {
      // A lost queue response does not provide evidence that the service is idle.
    }
  }
  const end = Date.now() + 90000
  try {
    while (!exited && Date.now() < end) {
      signal?.throwIfAborted()
      const health = await checkWan(port, signal, output)
      if (health === 'ready' && !exited)
        return { port, directory, output, closed, stop, queueBusy }
      if (health === 'incompatible') break
      await wait(350, undefined, { signal })
    }
    throw Error('本机视频服务未能启动。' + (log ? '日志位于 ' + log : '请检查日志。'))
  } catch (error) {
    await stop()
    throw error
  }
}
