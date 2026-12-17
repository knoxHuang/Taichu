// Extract a check BEFORE observing any scene. Both the original request and its reverse
// have to work on the same frames. No truth labels, staging, or prior verdict in the prompt.
import { join } from 'node:path'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = process.argv[2]
const opposite = {
  衣着: '天空云层掠过。出镜的人外套必须是蓝色，突出不舍。',
  位置: '镜头推近，海浪打在木栈道下，人物留在岸边的码头上。',
  持物: '站台光线温柔。人物已经放下所有东西，双手空着。',
  举手: '表情要克制，全程让两只手放在腰部以下，不要抬起来。',
  人数: '场景空旷而安静，前景只让一个人出现。',
  拆信: '风吹动信纸的声音是想象。手里的信封直到镜头结束都不拆。',
}
const schema = {
  coat: ['red', 'blue'],
  place: ['boat', 'pier'],
  prop: ['letter', 'empty'],
  hand: ['raised', 'down'],
  people: ['one', 'two'],
  envelope: ['open', 'sealed'],
}
const rows = JSON.parse(readFileSync(join(root, 'shots/truth.json')))
const inputs = Object.keys(opposite).flatMap((n) => [
  rows.find((x) => x.name === n).rich,
  opposite[n],
])
writeFileSync(join(root, 'intent-input.json'), JSON.stringify(inputs, null, 2))
const port = Number(process.env.TAICHU_PI_PORT)
assert(Number.isInteger(port) && port > 1023 && port <= 65535)
const compact = process.argv.includes('--compact')
const choices = Object.entries(schema).flatMap(([key, values]) => values.map((v) => key + '.' + v))
const filename = join(root, compact ? 'compact.jsonl' : 'intent.jsonl')
writeFileSync(filename, '', { flag: 'wx' })
for (const i of [1, 6, 2, 9, 11, 4, 5, 10, 3, 0, 7, 8]) {
  const payload = {
    model: 'default_model',
    temperature: 0,
    max_tokens: 60,
    messages: [
      {
        role: 'system',
        content:
          '将分镜转成一个可直接核验的核心视觉目标。忽略声音、运镜、气氛。只输出 JSON {"field":"英文键","value":"对应的一个英文取值"}，不可判断填 unknown。字段与允许值：' +
          JSON.stringify(schema),
      },
      { role: 'user', content: inputs[i] },
    ],
  }
  if (compact)
    payload.messages[0].content =
      '提取一个能从画面直接验证的主要视觉事实。忽略声音、光影、情绪、运镜。首行只输出一个选项原文，不要解释。手里拿信封是 prop.letter，不拆信是 envelope.sealed。可选：' +
      [...choices, 'unknown'].join('、')
  const r = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  })
  const data = await r.json()
  assert(r.ok)
  let intent
  const raw = data.choices[0].message.content.trim()
  if (compact) {
    const [field, value] = raw.split('.')
    if (choices.includes(raw)) intent = { field, value }
  } else
    try {
      intent = JSON.parse(raw)
    } catch {}
  console.log(i, intent)
  appendFileSync(filename, JSON.stringify({ i, payload, data, intent }) + '\n')
}
