// Run against a fresh synthetic workspace. Pi and Core are real. Model replies are controlled.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { request } from '../../dist/shared/client.js'
import { episode, handoff, project, shot } from '../../dist/shared/video.js'
import { control } from './control.mjs'

const root = mkdtempSync('/tmp/vp-shot-handoff-')
const dir = join(root, 'project')
console.log('Evidence directory', root)
const example = project('隔离片场')
example.episodes.push(episode(2))
example.episodes[0].shots = [{ ...shot(1), title: '前集保密标记' }]
const active = example.episodes[1]
active.shots = [
  { ...shot(1), title: '邻镜保密标记' },
  { ...shot(2), title: '灯影', action: '推开窗户' },
]
const focus = active.shots[1].id
const delegate = {
  episode: active.id,
  focus,
  page: '导演台',
  mode: 'plan',
  text: '只把当前镜头的时长设为 3 秒。只拟方案，等我核对。',
}
const remoteText = '如何让一个四秒的镜头更紧凑？'
const observations = []
let scenario = 'refusal'
const model = createServer(async (req, res) => {
  try {
    assert.equal(req.url, '/v1/chat/completions')
    let body = ''
    for await (const chunk of req) body += chunk
    const { messages, tools = [] } = JSON.parse(body)
    const replies = messages.filter((message) => message.role === 'tool').map((message) => ({
      id: message.tool_call_id,
      value: JSON.parse(message.content),
    }))
    observations.push({ scenario, tools: tools.map((tool) => tool.function.name), messages, replies })
    writeFileSync(join(root, 'model-requests.json'), JSON.stringify(observations, null, 2))
    const sse = (delta, finish_reason = null) => res.write('data: ' + JSON.stringify({
      object: 'chat.completion.chunk', id: 'controlled', model: 'default_model',
      choices: [{ index: 0, delta, finish_reason }],
    }) + '\n\n')
    const call = (id, name, args) => {
      sse({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
      sse({}, 'tool_calls')
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    sse({ role: 'assistant' })
    if (scenario === 'remote') sse({ content: '可以缩短停顿，并核对动作是否完整。' }, 'stop')
    else if (!replies.length) call(scenario + '_read', 'inspect_cut', {})
    else if (replies.length === 1) {
      call(scenario + '_edit', 'edit_shot', {
        shot: scenario === 'refusal' ? 1 : 2,
        field: 'seconds',
        value: scenario === 'after_manual' ? '3.2' : '3',
      })
    } else if (scenario === 'refusal' && replies.length === 2) {
      call('refusal_explain', 'discuss', { message: '第 1 镜不在所选范围内。' })
    } else sse({ content: '请核对本轮结果。' }, 'stop')
    res.end('data: [DONE]\n\n')
  } catch (error) {
    console.error(error)
    res.destroy()
  }
}).listen(0, '127.0.0.1')
await once(model, 'listening')
process.env.TAICHU_PI_DIR ??= join(homedir(), '.taichu/local-ai/pi')
process.env.TAICHU_PI_PORT = String(model.address().port)
process.env.TAICHU_PI_MODEL_ID = 'default_model'
process.env.TAICHU_PI_MODEL_NAME = 'Controlled Pi'
process.env.TAICHU_VIDEO_TRACE = join(root, 'trace.jsonl')
for (const key of ['TAICHU_AGENT', 'TAICHU_REMOTE', 'TAICHU_RELAY_TOKEN', 'TAICHU_COMFY_PORT', 'TAICHU_MCP_CONFIG']) {
  delete process.env[key]
}
const receipt = (id, outcome) => {
  const found = observations.flatMap((row) => row.replies).find((entry) => entry.id === id)
  assert.equal(found?.value.outcome, outcome, id)
  return found.value.result
}
try {
  let finalProject
  await control(dir, async ({ read, call, task, s }) => {
    assert.equal(s.nativeTools, true)
    await call('save', example)
    const before = await read()
    assert.equal(before.services.model, 'Controlled Pi')
    assert.equal(before.services.generation, '')
    const names = (await request(dir, { op: 'listTools', workspaceId: s.workspaceId, epoch: s.epoch }))
      .operations.map((op) => op.name)
    assert.deepEqual(names, ['workspace_status', 'video_summary', 'video_check', 'video_episodes'])
    const rejected = await task('produce', { ...delegate, text: '请把第 1 镜改为三秒。' })
    assert.equal(rejected.output.phase, 'question')
    assert.equal(rejected.output.candidate, undefined)
    assert.equal(rejected.output.calls.find((item) => item.callId === 'refusal_edit')?.outcome, 'refused')
    assert.match(receipt('refusal_edit', 'refused').error, /未读|范围/)
    assert.deepEqual((await read()).project, before.project)

    scenario = 'handoff'
    const job = await task('produce', delegate)
    assert.equal(job.output.phase, 'proposal')
    assert.equal(job.base, before.revision)
    assert.equal(job.recipe.request.focus, focus)
    assert.equal(job.output.calls.find((item) => item.callId === 'handoff_read')?.outcome, 'read')
    assert.equal(job.output.calls.find((item) => item.callId === 'handoff_edit')?.outcome, 'proposed')
    receipt('handoff_edit', 'proposed')
    const selected = receipt('handoff_read', 'read').工程
    assert.equal(selected.本集ID, active.id)
    assert.deepEqual(selected.镜头, [[2, '灯影', false, 100, 200, '', 0, 100, false, focus]])
    assert.doesNotMatch(JSON.stringify(selected), /前集保密标记|邻镜保密标记/)
    const expected = structuredClone(before.project)
    expected.episodes[1].shots[1].frames = 75
    assert.deepEqual(job.output.candidate, expected)
    assert.equal((await read()).revision, before.revision)
    assert.deepEqual((await read()).project, before.project)
    await assert.rejects(call('adopt', { job: job.id }), /候选不可采用/)

    const draft = handoff(before.project, job, (await read()).jobs)
    assert.deepEqual(draft, expected)
    assert.deepEqual((await read()).project, before.project)
    // The creator takes over and adjusts the candidate before explicitly saving.
    draft.episodes[1].shots[1].frames = 82
    await call('save', draft)
    assert.deepEqual((await read()).project, draft)
    await assert.rejects(call('produce', { job: job.id, mode: 'draft' }), /变化|过期/)

    scenario = 'after_manual'
    const next = await task('produce', { ...delegate, text: '根据手工保存版，把当前镜头时长微调到 3.2 秒。只拟方案。' })
    assert.equal(receipt('after_manual_read', 'read').工程.镜头[0][7], 82)
    assert.equal(next.output.candidate.episodes[1].shots[1].frames, 80)
    assert.deepEqual((await read()).project, draft)
    assert.deepEqual((await read()).assets, before.assets)
    assert.deepEqual((await read()).jobs.map((row) => row.method), ['produce', 'produce', 'produce'])
    finalProject = draft
  })
  assert(observations.filter((row) => row.scenario !== 'remote').every((row) =>
    ['inspect_cut', 'edit_shot', 'discuss'].every((tool) => row.tools.includes(tool)) &&
    row.tools.every((tool) => !/video_|adopt|delete|deliver|export/.test(tool)),
  ))
  console.log('PASS scoped Pi tools, refusal receipt, one-shot proposal, manual save, stale resume and second-round readback')

  scenario = 'remote'
  process.env.TAICHU_REMOTE = '1'
  await control(dir, async ({ read, call, s }) => {
    assert.equal(s.agent.remote, true)
    assert.equal(s.nativeTools, undefined)
    const before = await read()
    assert.equal(before.services.model, '')
    const count = observations.length
    const trace = () => readFileSync(process.env.TAICHU_VIDEO_TRACE, 'utf8').trim().split('\n').map(JSON.parse)
    const native = trace()
    for (const { replies } of observations) {
      for (const { id, value } of replies) {
        assert(native.some((item) => item.phase === 'verified' && item.callId === id &&
          item.name === value.tool && item.outcome === value.outcome))
      }
    }
    await assert.rejects(call('produce', delegate), /本机直连模型/)
    const chat = {
      op: 'chat', id: randomUUID(), thread: randomUUID(), parent: null,
      workspaceId: s.workspaceId, epoch: s.epoch, modelGeneration: s.modelGeneration,
      text: remoteText, files: [],
    }
    await assert.rejects(request(dir, { ...chat, picks: ['/tools'] }), /TOOL_MODE/)
    assert.equal(observations.length, count)
    const reply = await request(dir, { ...chat, id: randomUUID() })
    assert.match(reply.snapshot.turns.at(-1).reply, /缩短停顿/)
    assert.equal(observations.length, count + 1)
    const sent = observations.at(-1)
    assert.deepEqual(sent.tools, [])
    assert(sent.messages.some((message) => message.role === 'user' && JSON.stringify(message.content).includes(remoteText)))
    assert.doesNotMatch(JSON.stringify(sent.messages), /灯影|推开窗户|隔离片场|前集保密标记|邻镜保密标记/)
    assert.deepEqual((await read()).project, finalProject)
    assert.deepEqual((await read()).jobs, before.jobs)
    assert.deepEqual(trace(), native)
  })
  console.log('PASS remote-marked Core text flow, no project context, no native or project tool dispatch')
} finally {
  model.closeAllConnections()
  await new Promise((resolve) => model.close(resolve))
}
