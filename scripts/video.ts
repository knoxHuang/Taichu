import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { launchWan } from '../src/desktop/wanRuntime.ts'

const [workspace, extra] = process.argv.slice(2)
if (extra || (workspace?.startsWith('-') && workspace !== '--server'))
  throw Error('用法 npm run video -- [工作区目录或 --server]')
const lifecycle = new AbortController()
let service: Awaited<ReturnType<typeof launchWan>> | undefined
const stop = () => {
  lifecycle.abort()
  void service?.stop()
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
try {
  service = await launchWan({ signal: lifecycle.signal })
  lifecycle.signal.throwIfAborted()
  const port = String(service.port)
  console.log('TAICHU_COMFY_PORT=' + port)
  console.log('本次首帧与生成结果保存在 ' + service.directory)
  if (workspace === '--server') {
    await service.closed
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
    // Allow accepted jobs and the current studio batch to finish on window close.
    let idle = 0
    while (idle < 3 && !lifecycle.signal.aborted) {
      const paused = await Promise.race([service.queueBusy(), service.closed.then(() => null)])
      if (paused === null) break
      idle = paused === false ? idle + 1 : 0
      await wait(2000)
    }
  }
} catch (error) {
  if (!lifecycle.signal.aborted) throw error
} finally {
  await service?.stop()
  process.off('SIGTERM', stop)
  process.off('SIGINT', stop)
}
