// Inject only into a disposable, compiled Host 5. Fail rather than benchmark a stale patch.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'vite'

export async function variant(home: string, arm: string) {
  assert(arm === 'prompt' || arm === 'guard')
  const dist = join(fs.realpathSync(home), 'dist')
  fs.cpSync('dist', dist, { recursive: true, errorOnExist: true, force: false })
  fs.copyFileSync('package.json', join(home, 'package.json'))
  fs.symlinkSync(resolve('node_modules'), join(home, 'node_modules'))
  function inject(file: string, needle: string, code: string) {
    const path = join(dist, file)
    const source = fs.readFileSync(path, 'utf8')
    assert.equal(source.split(needle).length, 2, needle)
    fs.writeFileSync(
      path,
      source.replace(needle, () => code),
    )
  }
  // A new selection (including changing away and back) cannot resume a previous question.
  const chat = 'renderer/chat/useChat.js'
  inject(
    chat,
    'const current = useRef(inputKey);',
    `
    const bindingId = useMemo(() => crypto.randomUUID(),
      [inputKey, studio.binding, approval?.version, s?.modelGeneration])
    const current = useRef(inputKey);`,
  )
  inject(
    chat,
    'editor: editor?.state,',
    'editor: bound ? { ...bound.state, bindingId } : editor?.state,',
  )
  await build({
    root: join(dist, 'renderer'),
    base: './',
    configFile: false,
    logLevel: 'error',
    build: { outDir: join(dist, 'ui'), emptyOutDir: true },
  })

  const turn = 'core/agent/turn.js'
  fs.copyFileSync(
    new URL('./intent-policy.mjs', import.meta.url),
    join(dist, 'core/agent/policy.mjs'),
  )
  inject(
    turn,
    'export async function agentTurn(',
    `
    import { policy } from './policy.mjs'
    export async function agentTurn(`,
  )
  inject(
    turn,
    'const context = [...guidance];',
    `
    const experiment = policy('${arm}', x, s)
    const context = [...guidance, ...experiment.context];`,
  )
  inject(turn, "'当前用户消息', x.text", "'当前用户消息', experiment.message ?? x.text")
  const system = fs.readFileSync(join(dist, turn), 'utf8').match(/system: ('[^'\n]+'),/)
  assert(system)
  inject(turn, system[0], 'system: experiment.prompt ?? ' + system[1] + ',')
  inject(
    turn,
    'currentCall = callId;',
    `
    if (experiment.block(op, args)) {
      operationTrace.publish({ callId, name, phase: 'clarify' })
      return JSON.stringify({tool:name, error:'CLARIFY'})
    }
    currentCall = callId;`,
  )
  inject(
    turn,
    'if (failure) {',
    `
    if (!failure && !verified) {
      const question = experiment.finish(answer)
      if (question) return question
    }
    if (failure) {`,
  )
  return dist
}
