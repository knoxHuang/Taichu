// Only for the built-in original six-shot fixture. Convert keyed proposals to the
// existing wire format. The Core still parses them and owns every studio action.
import { appendFileSync } from 'node:fs'
import { z } from 'zod'
const text = z.string().min(1)
const sheet = z.strictObject({
  name: text,
  place: text,
  layout: text,
  speaker: text,
  shots: z
    .array(
      z.strictObject({
        title: text,
        camera: text,
        action: text,
        cast: text,
        look: text,
        prop: text,
      }),
    )
    .length(6),
})
export async function storyboard(payload, port, file, res) {
  const original = payload.messages[1].content[0].text
  const constraints = JSON.parse(original.split('明确约束 ')[1].split('\n')[0])
  const request = original.split('\n要求 ')[1].split('\n')[0]
  if (constraints.seconds !== 5 || constraints.shots !== 6 || !constraints.line)
    throw Error('fixture mismatch')
  const plan = {
    model: payload.model,
    temperature: 0,
    max_tokens: 1600,
    messages: [
      { role: 'system', content: '根据简报设计剪纸动画分镜。只返回严格 JSON。' },
      {
        role: 'user',
        content:
          request +
          '\n谁在结尾说话写在 speaker。只安排六个不同画面，最后一镜才说指定台词。每镜只有一个动作。尊重剧情因果，区分同一场景中不同人的动作。逐镜写明姓名、光线、衣服和发型。cast 列本镜实际可见人物，名字用顿号分隔。道具没有填无。按此格式输出六镜：' +
          JSON.stringify({
            name: '剧名',
            place: '地点',
            layout: '环境',
            speaker: '姓名',
            shots: [
              {
                title: '镜名',
                camera: '景别',
                action: '时间及谁做什么',
                cast: '姓名',
                look: '本镜每人衣着和发型',
                prop: '道具',
              },
            ],
          }),
      },
    ],
  }
  const r = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(plan),
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
  })
  const raw = (await r.json()).choices[0].message.content
  appendFileSync(file + '.format', JSON.stringify({ original, plan, raw }) + '\n', { mode: 0o600 })
  let content, cast
  try {
    const { name, place, layout, shots, speaker } = sheet.parse(JSON.parse(raw))
    if (process.argv.includes('--resolve-pair')) {
      for (const s of shots) {
        if (s.cast.split('、').length === 2) s.action = s.action.replaceAll('两人', s.cast)
      }
    }
    cast = new Map(shots.map((s) => [s.action, s.cast.split('、')]))
    content = JSON.stringify({
      name,
      place,
      layout,
      shots: shots.map((s, i) => [
        s.title,
        s.camera,
        '固定',
        s.action,
        s.cast,
        i === 5 ? speaker : '',
        i === 5 ? constraints.line : '',
        constraints.seconds,
        '',
        '',
        s.look,
        s.prop,
      ]),
    })
  } catch {
    content = raw
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const [delta, reason] of [
    [{ role: 'assistant', content }, null],
    [{}, 'stop'],
  ])
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'study-' + r.status,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: plan.model,
          choices: [{ index: 0, delta, finish_reason: reason }],
        }) +
        '\n\n',
    )
  res.end('data: [DONE]\n\n')
  return cast
}
