import fs from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fail, validEndpoint, type ModelEndpoint } from './protocol.ts'

export function modelEndpoint(): ModelEndpoint {
  const modelId = process.env.TAICHU_PI_MODEL_ID || 'default_model'
  return {
    agent: process.env.TAICHU_AGENT === 'codex' ? 'codex' : undefined,
    port: Number(process.env.TAICHU_PI_PORT),
    relayToken: process.env.TAICHU_RELAY_TOKEN || undefined,
    remote: process.env.TAICHU_REMOTE === '1',
    modelId,
    name: process.env.TAICHU_PI_MODEL_NAME || modelId,
  }
}
export function selectModel(x: ModelEndpoint) {
  if (!validEndpoint(x)) fail('INVALID_INPUT')
  process.env.TAICHU_AGENT = x.agent ?? ''
  process.env.TAICHU_RELAY_TOKEN = x.relayToken ?? ''
  process.env.TAICHU_REMOTE = x.remote ? '1' : '0'
  process.env.TAICHU_PI_PORT = String(x.port)
  process.env.TAICHU_PI_MODEL_NAME = x.name
  process.env.TAICHU_PI_MODEL_ID = x.modelId
}
export function runtime(endpoint = modelEndpoint()) {
  const dir = process.env.TAICHU_PI_DIR ?? ''
  if (process.platform !== 'darwin' || !validEndpoint(endpoint)) return
  const { port, name: model, modelId } = endpoint
  if (endpoint.agent === 'codex')
    return {
      port,
      relayToken: endpoint.relayToken,
      nativeTools: false,
      agent: { name: 'Codex', model, port, modelId, remote: true },
    }
  if (!isAbsolute(dir)) return
  try {
    const pkg = fs.realpathSync(dir)
    const info = JSON.parse(fs.readFileSync(join(pkg, 'package.json'), 'utf8'))
    if (
      info.name !== '@earendil-works/pi-coding-agent' ||
      info.version !== '1.10.0' ||
      !fs.existsSync(join(pkg, 'dist/bundle/cli.js'))
    )
      return
    return {
      pkg,
      port,
      relayToken: endpoint.relayToken,
      // Desktop relays reject tool payloads even when the upstream address is loopback.
      nativeTools: !endpoint.remote && !endpoint.relayToken,
      agent: { name: 'Pi ' + info.version, model, port, modelId, remote: endpoint.remote },
    }
  } catch {
    return
  }
}
export function agentInfo() {
  return runtime()?.agent
}
export function configured() {
  return !!agentInfo()
}
