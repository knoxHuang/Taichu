import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { validName } from '../shared/models.ts'
import { fail, tokenCount } from '../shared/protocol.ts'
export const root = join(homedir(), '.taichu/local-ai')
export const pi = join(root, 'pi')
export const models = ['Qwen3-4B-Instruct-2507-4bit', 'Qwen3-0.6B-4bit']
export function installed(model: string, folder = join(root, model)) {
  try {
    return (
      process.platform === 'darwin' &&
      validName(model) &&
      !model.includes('/') &&
      !model.startsWith('.') &&
      existsSync(join(root, 'python/bin/python')) &&
      existsSync(join(pi, 'dist/bundle/cli.js')) &&
      ['tokenizer_config.json', 'config.json'].every((p) => existsSync(join(folder, p))) &&
      readdirSync(folder).some((name) => name.endsWith('.safetensors'))
    )
  } catch {
    return false
  }
}
export async function launch(model: string, folder = join(root, model)) {
  if (!installed(model, folder)) fail('MODEL_FAILED')
  const python = join(root, 'python/bin/python')
  const host = '127.0.0.1'
  const probe = createServer()
  probe.listen(0, host)
  await once(probe, 'listening')
  const address = probe.address()
  probe.close()
  if (!address || typeof address === 'string') fail('MODEL_FAILED')
  const port = String(address.port)
  const service = spawn(
    python,
    [
      '-I',
      '-m',
      'mlx_lm.server',
      '--host',
      host,
      '--port',
      port,
      '--model',
      folder,
      '--allowed-origins',
      'http://127.0.0.1:' + port,
      ...(model === models[1] ? ['--chat-template-args', '{"enable_thinking":false}'] : []),
      '--temp',
      '0',
    ],
    {
      cwd: root,
      env: {
        HOME: homedir(),
        PATH: '/usr/bin:/bin',
        HF_HUB_OFFLINE: '1',
        TRANSFORMERS_OFFLINE: '1',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  const ready = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => finish(false), 30000)
    const lines = createInterface({ input: service.stderr })
    function finish(ok: boolean) {
      clearTimeout(timer)
      lines.close()
      service.stderr.resume()
      resolve(ok)
    }
    service.once('error', () => finish(false))
    service.once('exit', () => finish(false))
    lines.on('line', (line) => {
      if (line.includes('Starting httpd at ' + host + ' on port ' + port + '...')) finish(true)
    })
  })
  if (!ready) {
    service.kill()
    throw Error('本地 MLX 模型启动失败，请检查本机环境。')
  }
  let contextWindow: number | undefined
  try {
    const config = JSON.parse(readFileSync(join(folder, 'config.json'), 'utf8'))
    contextWindow = tokenCount(config?.max_position_embeddings)
  } catch {
    // Optional model metadata must not prevent an otherwise healthy launch.
  }
  return {
    service,
    contextWindow,
    endpoint: { port: Number(port), modelId: 'default_model', name: model },
  }
}
