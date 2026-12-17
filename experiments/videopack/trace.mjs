// Run only inside the isolated Core used by agent.mjs. Retain argument names and types, never the script or credentials.
import { channel } from 'node:diagnostics_channel'
import { appendFileSync } from 'node:fs'
channel('taichu.operation').subscribe((row) =>
  appendFileSync(process.env.TAICHU_VIDEO_TRACE, JSON.stringify(row) + '\n', { mode: 0o600 }),
)

import { ChildProcess } from 'node:child_process'
const launch = ChildProcess.prototype.spawn
ChildProcess.prototype.spawn = function (options) {
  const result = launch.call(this, options)
  if (options.file !== '/usr/bin/sandbox-exec' || !options.args.includes('rpc')) return result
  let buffer = ''
  this.stdout.on('data', (chunk) => {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      const row = JSON.parse(line)
      if (row.type === 'message_update') continue
      const { type, method, toolCallId, toolName, isError, aborted, placeholder } = row
      const m = row.message
      const record = {
        type,
        method,
        toolCallId,
        toolName,
        fields:
          row.args &&
          Object.entries(row.args).map(([k, v]) => [
            k,
            typeof v,
            typeof v === 'string' ? v.length : undefined,
          ]),
        errorCode: row.isError
          ? row.result?.content?.[0]?.text?.split('\n')[0].slice(0, 94)
          : undefined,
        isError,
        aborted,
        placeholder,
        role: m?.role,
        call: m?.toolCallId,
        stop: m?.stopReason,
        failed: !!m?.errorMessage,
        content: m?.content?.map?.((p) => [p.type, p.id, p.name, p.text?.length]),
      }
      appendFileSync(process.env.TAICHU_VIDEO_TRACE + '.rpc', JSON.stringify(record) + '\n', {
        mode: 0o600,
      })
    }
  })
  return result
}
