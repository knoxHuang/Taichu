import { wanPort } from './videoModels.ts'
export { wanPort } from './videoModels.ts'

function offlineArgs(argv: string[]) {
  if (!argv.includes('--offline') || !argv.includes('--disable-all-custom-nodes')) return false
  for (const [index, arg] of argv.entries()) {
    const [flag, value] = arg.split('=', 2)
    if (!flag.startsWith('--') || flag.length < 3) continue
    // argparse also accepts unambiguous abbreviations of these flags.
    if ('--whitelist-custom-nodes'.startsWith(flag)) return false
    if ('--listen'.startsWith(flag)) {
      const addresses = (value ?? argv[index + 1])?.split(',')
      if (!addresses?.every((address) => address === '127.0.0.1' || address === '::1'))
        return false
    }
  }
  return true
}

export type WanProbe = { status: 'ready'; version: string } | { status: 'offline' | 'incompatible' }

// Only the fixed loopback endpoint is used for discovery and health checks.
export async function probeWan(port: number, signal?: AbortSignal, expectedOutput?: string): Promise<WanProbe> {
  if (!wanPort(port)) return { status: 'offline' }
  let response: Response
  try {
    const timeout = AbortSignal.timeout(2500)
    response = await fetch('http://127.0.0.1:' + port + '/system_stats', {
      redirect: 'manual',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch {
    return { status: 'offline' }
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    return { status: 'incompatible' }
  }
  const reader = response.body.getReader()
  try {
    const decoder = new TextDecoder()
    let size = 0
    let text = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > 65536) {
        await reader.cancel().catch(() => {})
        return { status: 'incompatible' }
      }
      text += decoder.decode(value, { stream: true })
    }
    const system = JSON.parse(text + decoder.decode())?.system
    if (
      typeof system?.comfyui_version !== 'string' ||
      !system.comfyui_version.trim() ||
      system.comfyui_version.length > 40 ||
      !Array.isArray(system.argv) ||
      !system.argv.every((value: unknown) => typeof value === 'string') ||
      !offlineArgs(system.argv) ||
      (expectedOutput && !system.argv.some((flag: string, index: number) =>
        flag === '--output-directory' && system.argv[index + 1] === expectedOutput,
      ))
    )
      return { status: 'incompatible' }
    return { status: 'ready', version: system.comfyui_version }
  } catch {
    return { status: 'incompatible' }
  } finally {
    reader.releaseLock()
  }
}

export async function checkWan(port: number, signal?: AbortSignal, expectedOutput?: string) {
  return (await probeWan(port, signal, expectedOutput)).status
}
