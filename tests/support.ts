import { bundleActions } from '../scripts/bundle-actions.ts'
import fs from 'node:fs'
import { spawn, execFile } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import type { TestContext } from 'node:test'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { configured, runtime } from '../src/shared/piRuntime.ts'

export const controlledModels = process.env.TAICHU_VERIFY_NATIVE_MLX === '0'
export function piTestConfigured() {
  if (!controlledModels) return configured()
  // Check the real Pi installation before each test provides its own endpoint.
  return !!runtime({ name: 'test', modelId: 'default_model', port: 1024 })
}

export const testWindow = process.env.TAICHU_TEST_WINDOW === 'visible' ? 'visible' : 'hidden'

export function fixture(t: TestContext) {
  const home = fs.mkdtempSync('/tmp/taichu-test-')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    TAICHU_NODE: process.execPath,
    TAICHU_TEST_WINDOW: testWindow,
  }
  const dir = join(home, 'workspace')
  const file = join(dir, 'workspace.taichu.json')
  const services = new Set<ReturnType<typeof spawn>>()
  const core = (folder = dir, fault = '', entry = 'src/core/main.ts') => {
    const flags = fault ? ['--import', './tests/interrupt.mjs'] : []
    const child = spawn(
      process.execPath,
      [
        ...flags,
        entry,
        folder,
        ...(!fs.existsSync(join(folder, 'workspace.taichu.json')) ? ['--init'] : []),
      ],
      { env: { ...env, FAULT: fault } },
    )
    services.add(child)
    const exit = once(child, 'exit').then(([code, signal]) => {
      services.delete(child)
      return { code, signal }
    })
    const lines = createInterface({ input: child.stdout })
    const ready = once(lines, 'line').then(([line]) => JSON.parse(line))
    let stderr = ''
    child.stderr.on('data', (s) => (stderr += s))
    return { child, exit, ready, stderr: () => stderr }
  }
  t.after(async () => {
    for (const child of services) {
      child.kill()
      await once(child, 'exit')
    }
    fs.rmSync(home, { recursive: true, force: true })
  })
  async function cli(...args: string[]) {
    const result = await promisify(execFile)(process.execPath, ['src/cli.ts', ...args], {
      env,
      timeout: 10000,
    })
    return JSON.parse(result.stdout)
  }
  async function rejects(code: string, ...args: string[]) {
    await assert.rejects(cli(...args), (e: any) => !!e.stderr?.includes('"error":"' + code + '"'))
  }
  return {
    home,
    dir,
    file,
    env,
    core,
    cli,
    rejects,
    manifest: () => JSON.parse(fs.readFileSync(file, 'utf8')),
  }
}

// Only these packages can be found by this copy of Core. Keep the original tree immutable.
export function isolatedHost(f: { home: string; source?: string }) {
  const root = f.source ?? process.cwd()
  for (const dir of ['src/core', 'src/shared'])
    fs.cpSync(join(root, dir), join(f.home, dir), {
      recursive: true,
      filter: (source) =>
        source !== join(root, 'src/core/packs') && source !== join(root, 'src/core/bundled.ts'),
    })
  if (!fs.existsSync(join(f.home, 'node_modules')))
    fs.symlinkSync(join(process.cwd(), 'node_modules'), join(f.home, 'node_modules'))
  bundleActions(f.home, [])
  return { root: join(f.home, 'src/core/packs'), entry: join(f.home, 'src/core/main.ts') }
}

// Test declarations exist only in private copies of Core.
export function controlSpec(id = 'control', requires: string[] = []) {
  return {
    id,
    api: 1,
    version: 1,
    kind: 'canvas',
    action: id,
    requires,
    permission: 'preview',
    input: 'integer',
    output: 'value',
    min: 1,
    max: 4,
    control: {
      label: '数值',
      title: '参数面板',
      description: '编辑整数参数',
      terms: ['数值'],
      unit: 'integer',
      widgets: ['slider', 'number'],
      initial: 1,
    },
  }
}
export function controlHost(f: ReturnType<typeof fixture>, specs = [controlSpec()]) {
  const host = isolatedHost(f)
  for (const spec of specs) {
    const folder = join(host.root, spec.id)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(join(folder, 'manifest.json'), JSON.stringify(spec))
  }
  bundleActions(
    f.home,
    specs.map((s) => s.id),
  )
  return host
}
export function actionHost(f: { home: string; source?: string }, ...names: string[]) {
  const host = isolatedHost(f)
  for (const id of names) {
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw Error('Invalid fixture')
    const folder = join(host.root, id)
    fs.mkdirSync(folder, { recursive: true })
    fs.copyFileSync('tests/fixtures/record.ts', join(folder, 'index.ts'))
    fs.writeFileSync(
      join(folder, 'manifest.json'),
      JSON.stringify({
        id,
        api: 1,
        version: 1,
        kind: 'record',
        action: id,
        title: '测试任务 ' + id,
        description: '核对输入与回执',
        requires: [],
        permission: 'publish-result',
        input: 'json',
        output: 'text',
        example: { id: 'b', count: 1 },
      }),
    )
  }
  bundleActions(f.home, names)
  return host
}
