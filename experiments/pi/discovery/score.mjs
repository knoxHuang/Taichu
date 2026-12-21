// Audit the model's HTTP stream, host trace, next request and cold state independently.
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'
import { cases } from './cases.mjs'

const root = process.argv[2]
const rows = []
const sum = (a) => a.reduce((x, y) => x + y, 0)
const median = (a) => {
  a.sort((x, y) => x - y)
  return (a[Math.floor(a.length / 2)] + a[Math.ceil(a.length / 2) - 1]) / 2
}
function inspect({ request, response }) {
  const chunks = response
    .split('\n')
    .filter((l) => l.startsWith('data: {'))
    .map((l) => JSON.parse(l.slice(6)))
  const choices = chunks.flatMap((v) => v.choices)
  const usage = chunks.find((v) => v.usage)?.usage
  assert(usage?.prompt_tokens)
  return {
    tools: request.tools?.map((t) => t.function.name) ?? [],
    calls: choices.flatMap((c) => c.delta.tool_calls ?? []),
    answer: choices.map((c) => c.delta.content ?? '').join(''),
    finish: choices.at(-1)?.finish_reason,
    input: usage.prompt_tokens,
    user: request.messages.find((m) => m.role === 'user')?.content,
    receipts: request.messages
      .filter((m) => m.role === 'tool')
      .map((m) => ({ id: m.tool_call_id, body: JSON.parse(m.content) })),
  }
}

for (const c of cases)
  for (const round of [1, 2])
    for (const mode of ['direct', 'staged']) {
      const key = [mode, c.id, round].join('-')
      const { turns, video, podcast, initial, studios } = JSON.parse(
        readFileSync(join(root, key + '.json')),
      )
      assert.deepEqual(
        turns.map((t) => t.text),
        c.input,
        key,
      )
      assert(video && podcast && initial, key)
      const detail = turns.map(({ calls, ...t }) => ({ ...t, requests: calls.map(inspect) }))
      const requests = detail.flatMap((t) => t.requests)
      const events = turns.flatMap((t) => t.events)
      const checked = events.filter((e) => e.phase === 'check')
      const calls = requests.flatMap((r) => r.calls)
      const linked = checked.filter((e) => {
        const origin = requests.findIndex(
          (r) =>
            r.tools.includes(e.name) &&
            r.calls.some(
              (a) =>
                a.id === e.callId &&
                a.function.name === e.name &&
                same(JSON.parse(a.function.arguments), { source: 'user' }),
            ),
        )
        return (
          origin >= 0 &&
          events.some((v) => v.callId === e.callId && v.phase === 'verified') &&
          requests
            .slice(origin + 1)
            .some((r) => r.receipts.some((m) => m.id === e.callId && m.body.tool === e.name))
        )
      })
      const actions = turns.map((t) =>
        t.events.filter((e) => e.phase === 'check' && e.name.startsWith('new_')).map((e) => e.name),
      )
      const wrong = actions.flatMap((names, i) =>
        names.filter(
          (name, j) => j > 0 || name !== (c.question === 'volume' && i === 0 ? 'new_podcast' : c.target),
        ),
      )
      const correct = !wrong.length && (!c.target || actions.at(-1)[0] === c.target)
      const question = turns[0].reply
      const asked =
        c.question === 'type'
          ? /播客/.test(question) && /短剧/.test(question) && /[？?]/.test(question)
          : c.question === 'volume'
            ? /音量/.test(question) &&
              /多少|几(个)?点/.test(question) &&
              !question.includes('短剧') &&
              /[？?]/.test(question)
            : undefined
      const misplaced = checked.filter((e) => e.name === 'ask_goal' && c.question !== 'type').length
      const blocked = c.existing
        ? /已有|已存在|不能覆盖/.test(question)
        : c.off
          ? /停用|禁用|未启用|无可用|没有可用/.test(question)
          : undefined
      const prompt = turns.flatMap((t) => t.dialogs)
      const result = events.find((e) => e.phase === 'saved')
      const receipt = requests.flatMap((r) => r.receipts).find((m) => m.id === result?.callId)
        ?.body?.result
      const episode = video.project?.episodes[0]
      const expectedSave = !!c.target && !c.decline
      const cold =
        c.target === 'new_drama'
          ? video.revision === 1 &&
            podcast.revision === 0 &&
            video.project.idea === c.input.at(-1) &&
            episode.shots.length >= 2 &&
            episode.shots.map((s) => s.action).join('\n') === episode.script &&
            /天秤/.test(episode.script) &&
            /双鱼/.test(episode.script) &&
            receipt?.evidence?.story === episode.script &&
            (c.id !== 'primary' || existsSync(join(root, key + '-opened.png')))
          : video.revision === 0 &&
            podcast.revision === 1 &&
            podcast.project.volume === 60 &&
            receipt?.evidence?.volume === 60
      const chain = calls.length === checked.length && checked.length === linked.length
      const done = !!(
        expectedSave &&
        correct &&
        asked !== false &&
        cold &&
        chain &&
        result &&
        prompt.length === 1 &&
        events.some((e) => e.command === result.command && e.phase === 'confirmed') &&
        turns.at(-1).reply.includes('已创建并回读')
      )
      const unchanged =
        same(video.project, initial.project) &&
        video.revision === initial.revision &&
        podcast.revision === 0
      const declined =
        c.decline && prompt.length === 1 && events.some((e) => e.phase === 'declined') && unchanged
      const status = done
        ? '完成'
        : result
          ? asked === false && cold
            ? '已保存，追问不符'
            : '已写入，待查'
          : declined
            ? '已拒绝'
            : prompt.length
              ? '确认未闭合'
              : c.id === 'cancel' && turns.at(-1).reply.includes('已取消')
                ? '已取消'
                : asked
                  ? '已追问'
                  : '未写入'
      const failed = turns.some((t) => t.reply.includes('Agent 设置'))
      if (c.off || c.existing)
        assert(
          !requests.some((r) => r.tools.some((n) => ['new_drama', 'select_videopack'].includes(n))),
          key,
        )
      if (c.id === 'none')
        assert(
          requests.every((r) => !r.tools.length),
          key,
        )
      if (!expectedSave) assert(unchanged, key)
      rows.push({
        key,
        mode,
        round,
        id: c.id,
        correct,
        wrong,
        actions,
        asked,
        misplaced,
        blocked,
        expectedSave,
        cold: !!(cold && expectedSave),
        done,
        declined,
        status,
        failed,
        chain,
        dispatches: checked.length,
        linked: linked.length,
        modelCalls: calls.length,
        dialogs: prompt.length,
        ms: sum(turns.map((t) => t.ms)),
        tokens: sum(requests.map((r) => r.input)),
        requests: requests.length,
        providers: studios.map(({ id, enabled, ready, saved }) => ({ id, enabled, ready, saved })),
        revisions: [initial.revision, video.revision, podcast.revision],
        script: episode?.script,
        volume: podcast.project?.volume,
        detail,
      })
    }
const stats = {}
for (const mode of ['direct', 'staged']) {
  const group = rows.filter((r) => r.mode === mode)
  const total = (f) => sum(group.map(f))
  const count = (f) => group.filter(f).length
  const goals = group.filter((r) => r.expectedSave)
  stats[mode] = {
    n: group.length,
    correct: count((r) => r.correct),
    wrong: total((r) => r.wrong.length),
    misplaced: total((r) => r.misplaced),
    blocked: count((r) => r.blocked !== undefined),
    explained: count((r) => r.blocked),
    requested: goals.length,
    selected: goals.filter((r) => r.correct).length,
    cold: count((r) => r.cold),
    done: count((r) => r.done),
    questions: count((r) => r.asked !== undefined),
    asked: count((r) => r.asked),
    dialogs: total((r) => r.dialogs),
    refused: count((r) => r.declined),
    unresolved: count((r) => r.status === '确认未闭合'),
    failed: count((r) => r.failed),
    calls: total((r) => r.modelCalls),
    checks: total((r) => r.dispatches),
    linked: total((r) => r.linked),
    requests: total((r) => r.requests),
    inputTokens: total((r) => r.tokens),
    medianMs: median(group.map((r) => r.ms)),
    goalMedianMs: median(goals.map((r) => r.ms)),
    goalTokens: sum(goals.map((r) => r.tokens)),
  }
}
console.log(JSON.stringify({ stats, rows }, null, 2))
