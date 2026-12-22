import fs from 'node:fs'
import { resolve } from 'node:path'
import { selection, studioRead, studioCall, studioConflict } from './shared/studioClient.ts'
import { validStudioProjectId } from './shared/studio.ts'
import { authorized } from './shared/actions.ts'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { open, request, subscribe } from './shared/client.ts'
import { codeOf, errors, fail } from './shared/protocol.ts'
import type { Snapshot } from './shared/protocol.ts'

const print = (v: unknown) => console.log(JSON.stringify(v))
// A command failure is one machine-readable record, even if the reply was lost.
function failure(error: unknown, context: object = {}) {
  const code = codeOf(error)
  console.error(JSON.stringify({ error: code, message: errors[code], ...context }))
  process.exitCode = 1
}
async function main() {
  let args
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        file: { type: 'string' },
        id: { type: 'string' },
        project: { type: 'string' },
        revision: { type: 'string' },
      },
    })
  } catch {
    fail('INVALID_INPUT')
  }
  const {
    positionals: [op, path, text = '', input = ''],
    values,
  } = args
  if (!op || op === 'help') {
    console.log(
      'taichu init|open|watch|capture <目录>\ntaichu studio <目录> <包名> <操作 JSON 或 -> [--project UUID] [--file 文件] [--revision 版本] [--id 命令编号]\ntaichu tools <目录>\ntaichu call <目录> <工具> <JSON>\ntaichu run <目录> <动作> <JSON> [--revision 版本] [--id 命令编号]\ntaichu result <目录> <产物编号>\ntaichu save <目录> <项目偏好> [--revision 版本] [--id 命令编号]',
    )
    return
  }
  const arity: Record<string, number> = {
    init: 2,
    open: 2,
    watch: 2,
    capture: 2,
    tools: 2,
    result: 3,
    save: 3,
    run: 4,
    call: 4,
    studio: 4,
  }
  if (
    !path ||
    !Object.hasOwn(arity, op) ||
    args.positionals.length !== arity[op] ||
    (!['save', 'run', 'studio'].includes(op) && Object.keys(values).length) ||
    (values.file !== undefined && op !== 'studio') ||
    (values.project !== undefined && (op !== 'studio' || !validStudioProjectId(values.project))) ||
    (values.id !== undefined && values.revision === undefined) ||
    (values.revision !== undefined && !/^\d+$/.test(values.revision))
  )
    fail('INVALID_INPUT')
  const s = await open(path, op === 'init', { summary: !['init', 'open'].includes(op) })
  if (op === 'studio') {
    const scope = selection(s, text, 0, values.project)
    let call
    try {
      call = JSON.parse(input === '-' ? fs.readFileSync(0, 'utf8') : input)
    } catch {
      fail('ACTION_INPUT')
    }
    if (
      !call ||
      typeof call.method !== 'string' ||
      Object.keys(call).some((k) => !['args', 'method'].includes(k))
    )
      fail('INVALID_INPUT')
    const state = await studioRead(path, scope)
    if (call.method === 'state') {
      print(state)
      return
    }
    scope.base = Number(values.revision ?? state.revision)
    const command = values.id ?? randomUUID()
    try {
      const reply = await studioCall(
        s,
        scope,
        { ...call, command },
        values.file ? resolve(values.file) : undefined,
      )
      if (reply.error)
        return failure(Error('ACTION_INPUT'), { command, base: scope.base, message: reply.error })
      print({ command, base: scope.base, ...reply })
    } catch (e) {
      failure(e, {
        command,
        base: scope.base,
        ...(codeOf(e) === 'CONFLICT' ? { message: studioConflict } : {}),
      })
    }
  } else if (op === 'tools' || op === 'call') {
    const { workspaceId, epoch, revision } = s
    if (op === 'tools') {
      const { operations } = await request(
        path,
        { op: 'listTools', workspaceId, epoch },
        { summary: true },
      )
      if (!operations) fail('PROTOCOL')
      print(operations)
    } else {
      let args
      try {
        args = JSON.parse(input)
      } catch {
        fail('ACTION_INPUT')
      }
      const { toolResult } = await request(
        path,
        {
          op: 'callTool',
          workspaceId,
          epoch,
          revision,
          name: text,
          args,
          id: randomUUID(),
        },
        { summary: true },
      )
      if (!toolResult) fail('PROTOCOL')
      print(JSON.parse(toolResult))
    }
  } else if (op === 'result') {
    const { body } = await request(
      path,
      { op: 'readResult', workspaceId: s.workspaceId, id: text },
      { summary: true },
    )
    print({ id: text, body })
  } else if (op === 'run') {
    const p = s.extensions?.find((p) => p.kind === 'record' && p.action === text && p.ready)
    if (!p) fail('DISABLED')
    const command = values.id ?? randomUUID()
    const revision = Number(values.revision ?? s.revision)
    try {
      const { artifact, replayed } = await authorized(path, {
        workspaceId: s.workspaceId,
        generation: p.generation,
        target: s.workspaceId,
        action: p.action,
        input,
        command,
        revision,
      })
      print({ artifact, replayed })
    } catch (error) {
      failure(error, { command, revision })
    }
  } else if (op === 'save') {
    const id = values.id ?? randomUUID()
    const base = Number(values.revision ?? s.revision)
    try {
      print(await request(path, { op, workspaceId: s.workspaceId, id, base, goal: { text } }))
    } catch (e) {
      failure(e, { id, base })
    }
  } else if (op === 'capture') await request(path, { op })
  else if (op === 'watch') {
    let last: Snapshot | undefined
    const follow = async () => {
      try {
        const current = await open(path, false, { summary: true })
        if (current.workspaceId !== s.workspaceId) fail('CHANGED')
        await subscribe(path, {
          change(next) {
            if (next.workspaceId !== s.workspaceId) {
              console.error('CHANGED')
              process.exit(1)
            }
            if (last && last.epoch === next.epoch && (next.sequence ?? 0) <= (last.sequence ?? 0))
              return
            const since = last?.revision ?? next.revision
            print({ snapshot: next, added: next.history.slice(since) })
            last = next
          },
          closed() {
            setTimeout(follow, 300)
          },
        })
      } catch (e) {
        if (codeOf(e) === 'OFFLINE') setTimeout(follow, 300)
        else {
          console.error(codeOf(e))
          process.exitCode = 1
        }
      }
    }
    await follow()
  } else print(s)
}
main().catch(failure)
