// Published only in the development kit. Exercise the real CLI and Core with a private HOME.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import type { StudioJob, StudioState, StudioResponse } from '../src/shared/studio.ts'
import type { Code, OperationSpec } from '../src/shared/protocol.ts'
import type { StudioReview, ToolContract } from '../src/core/publicTools.ts'
import type { Bundle } from '../src/core/pack.ts'

type ErrorReceipt = { error: Code; message: string; command?: string; base?: number }

export class StudioError extends Error {
  readonly code: Code
  readonly detail: string
  readonly command?: string
  readonly base?: number

  constructor(receipt: ErrorReceipt) {
    super(JSON.stringify(receipt))
    this.code = receipt.error
    this.detail = receipt.message
    this.command = receipt.command
    this.base = receipt.base
  }
}

function compareTools(review: StudioReview, actual: ToolContract[]) {
  const keys = (items: ToolContract[]) =>
    items.map((t) => t.name + '@' + t.version + '/' + t.effect).sort()
  assert.deepEqual(keys(actual), keys(review.tools), review.id + ': tool contract mismatch')
}

export async function testHost() {
  const home = fs.mkdtempSync('/tmp/taichu-studio-')
  const dir = join(home, 'workspace')
  const env = { HOME: home, PATH: process.env.PATH, TAICHU_PI_DIR: 'disabled' }
  const child = spawn(process.execPath, ['dist/core/main.js', dir, '--init'], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exit = once(child, 'exit')
  const close = async () => {
    child.kill()
    await exit
    fs.rmSync(home, { recursive: true, force: true })
  }
  async function cli(op: string, ...args: string[]) {
    try {
      const answer = await promisify(execFile)(
        process.execPath,
        ['dist/cli.js', op, dir, ...args],
        {
          env,
          timeout: 10000,
        },
      )
      return JSON.parse(answer.stdout)
    } catch (cause) {
      // A process crash or timeout is not a CLI business receipt.
      if (!(cause instanceof Error) || !('stderr' in cause) || typeof cause.stderr !== 'string')
        throw cause
      let receipt
      try {
        receipt = JSON.parse(cause.stderr)
      } catch {
        throw cause
      }
      if (
        typeof receipt?.error !== 'string' ||
        typeof receipt.message !== 'string' ||
        (receipt.command !== undefined && typeof receipt.command !== 'string') ||
        (receipt.base !== undefined && !Number.isSafeInteger(receipt.base))
      )
        throw cause
      throw new StudioError(receipt)
    }
  }
  const read = (id: string): Promise<StudioState> => cli('studio', id, '{"method":"state"}')
  const call = async (
    id: string,
    method: string,
    args?: unknown,
    ...flags: string[]
  ): Promise<StudioResponse & { command: string; base: number }> =>
    cli('studio', id, JSON.stringify({ method, args }), ...flags)
  async function checkTools(id: string) {
    const reviews: StudioReview[] = JSON.parse(fs.readFileSync('studios.json', 'utf8'))
    const review = reviews.find((r) => r.id === id)
    assert(review, 'Unknown Studio: ' + id)
    assert((await read(id)).project !== undefined, id + ': save the test project first')
    const catalog: OperationSpec[] = await cli('tools')
    const actual = catalog.filter((t) => t.name.startsWith(review.action + '_'))
    const issues: string[] = (await cli('open')).diagnostics
    assert.deepEqual(
      issues.filter((s) => s.startsWith(id + ':')),
      [],
    )
    compareTools(review, actual)
    return actual
  }
  async function job(id: string, key: string): Promise<StudioJob> {
    for (let i = 0; i < 120; i++) {
      const row = (await read(id)).jobs.find((r) => r.id === key)
      if (!row) throw Error('Missing task ' + key)
      if (!['running', 'queued', 'checking'].includes(row.phase)) return row
      await wait(50)
    }
    throw Error('Timed out: ' + key)
  }
  try {
    await once(child.stdout, 'data', { signal: AbortSignal.timeout(8000) })
    const initial = await cli('open')
    assert.deepEqual(initial.diagnostics, [])
    for (const s of initial.studios ?? []) {
      assert(s.ready, s.id)
      assert.equal((await read(s.id)).revision, 0)
    }
    return { home, dir, cli, read, call, job, checkTools, close }
  } catch (error) {
    await close()
    throw error
  }
}
if (import.meta.main) {
  const host = await testHost()
  try {
    const actual = (await host.cli('open')).studios?.map((s: { id: string }) => s.id) ?? []
    const reviews: StudioReview[] = JSON.parse(fs.readFileSync('studios.json', 'utf8'))
    assert.deepEqual(actual.sort(), reviews.map((s) => s.id).sort())
    const core = join(process.cwd(), 'dist/core')
    const { bundled }: { bundled: Bundle[] } = await import(join(core, 'bundled.js'))
    const { operation } = await import(join(core, 'defineOperation.js'))
    for (const review of reviews) {
      const { id } = review
      // Probe the compiled, statically approved entry. Never dispatch a tool outside Core.
      const pack = await bundled.find((b) => b.id === id)?.studio?.()
      assert(pack, id)
      if (review.create) assert.equal(typeof pack.create, 'function', id + ': create review')
      const sample = join('src/core/packs', id, 'check.json')
      if (!fs.existsSync(sample) || review.data === 'read') {
        if (process.argv.includes('--saved'))
          throw Error(id + ': saved checks require check.json and write access')
        const empty = await host.read(id)
        compareTools(
          review,
          pack.tools(() => empty, operation).map((t) => t.spec),
        )
        console.log(
          id,
          'declarations only; saved-project checks require check.json and write access',
        )
        continue
      }
      const { project, queries } = JSON.parse(fs.readFileSync(sample, 'utf8'))
      await host.call(id, 'save', project, '--revision', '0')
      const before = await host.read(id)
      compareTools(
        review,
        pack.tools(() => structuredClone(before), operation).map((t) => t.spec),
      )
      const tools = await host.checkTools(id)
      assert.deepEqual(
        Object.keys(queries).sort(),
        tools.map((t) => t.name).sort(),
        id + ': query examples',
      )
      for (const t of tools) {
        const receipt = await host.cli('call', t.name, JSON.stringify(queries[t.name]))
        assert.equal(receipt.tool, t.name)
        assert.equal(receipt.version, t.version)
        assert.equal(receipt.effect, t.effect)
        assert(Object.hasOwn(receipt, 'result') && !receipt.error, t.name)
        assert(receipt.outcome === undefined || receipt.outcome === 'read', t.name)
      }
      assert.deepEqual(await host.read(id), before)
      console.log(
        id,
        'saved project verified',
        tools.map((t) => t.name),
      )
    }
    console.log('Core and CLI ready', actual)
  } finally {
    await host.close()
  }
}
