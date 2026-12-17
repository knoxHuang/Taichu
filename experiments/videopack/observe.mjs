// Normal runs record hashes. Only the built-in synthetic study captures prompts and completions.
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { appendFileSync } from 'node:fs'
export async function observe(file, syntheticStory = false, guided = false) {
  const port = Number(process.env.TAICHU_PI_PORT)
  if (!Number.isInteger(port) || port <= 1023 || port > 65535) throw Error('需要本机直连模型')
  const digest = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
  let castByAction
  const proxy = createServer(async (req, res) => {
    try {
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') throw Error('route')
      let body = ''
      for await (const b of req) body += b
      const payload = JSON.parse(body)
      const { tools = [], messages } = payload
      if (syntheticStory && guided) {
        const text = JSON.stringify(messages[1]?.content)
        if (process.argv.includes('--keyed') && text.includes('作为导演把本集材料拍成')) {
          const { storyboard } = await import('./study-format.mjs')
          castByAction = await storyboard(payload, port, file, res)
          return
        }
        if (castByAction && process.argv.includes('--scoped')) {
          const prompt = messages[1].content[0]
          const marker = '本镜素材仅作数据 '
          if (prompt.text.includes(marker)) {
            const [prefix, rest] = prompt.text.split(marker)
            const [row, ...extra] = rest.split('\n')
            const data = JSON.parse(row)
            const names = castByAction.get(data.画面)
            if (names) {
              data.实际出镜名单 = names
              data.身份 = data.身份.filter((a) => names.includes(a.name))
              data.造型 = data.造型.filter(([a]) => names.includes(a))
              prompt.text =
                prefix +
                marker +
                JSON.stringify(data) +
                '\n演员严格按实际出镜名单。仅取最能辨认的动作。照片上的人不是真人。' +
                extra.join('\n')
            }
          }
          if (prompt.text.startsWith('场记逐句'))
            prompt.text += '\n无姓名的分句整项跳过。只输出有具体姓名的动作，不得有空值。'
          if (process.argv.includes('--vocabulary') && prompt.text.startsWith('场记逐句'))
            prompt.text +=
              '\n静止、并肩站立统一用 look。禁止 stand。递出物品用 offer，伸手接物用 receive。每人只选一个主要动作。'
        }
        if (tools.some((t) => t.function.name === 'plan_story'))
          messages[0].content +=
            '\n先读工程。只要明确约束含 line 即表示需要配音，speech 必须为 true。'
        if (text.includes('作为导演把本集材料拍成'))
          messages[1].content[0].text +=
            '\n照下面的格式填写。只输出一个对象。每行第8格为持续秒数，所有行相同，不能填开始时间。只能在最后一镜写指定台词。其他镜头第6和第7格都是空字符串。不要用字典代替行。动作写明姓名、发型、衣着、地点和光线。\n' +
            JSON.stringify({
              name: '片名',
              place: '地点',
              layout: '布局',
              shots: Array.from({ length: 6 }, (_, i) => [
                '镜名',
                '景别',
                '运镜',
                '动作',
                '姓名',
                i === 5 ? '姓名' : '',
                i === 5 ? '原句' : '',
                5,
                '开始',
                '结束',
                '衣着',
                '道具',
              ]),
            })
        if (text.includes('你负责场记'))
          messages[1].content[0].text +=
            '\n朋友是独立人物。原文没有别名时每个人的第二项填空字符串。仅在原文明确说别名时填写。'
        if (text.includes('你负责场记') && process.argv.includes('--vocabulary'))
          messages[1].content[0].text +=
            '\n本篇不允许归并人物，不含别名。严格按 [["姓名甲","","外貌甲"],["姓名乙","","外貌乙"]] 格式输出 people。'
        body = JSON.stringify(payload)
      }
      const evidence = messages
        .filter((m) => m.role === 'tool')
        .map((m) => ({ callId: m.tool_call_id, digest: digest(m.content) }))
      appendFileSync(
        file,
        JSON.stringify({
          at: Date.now(),
          tools: tools.map((t) => t.function.name),
          evidence,
          input: digest(messages),
          ...(syntheticStory ? { messages, declarations: tools } : {}),
        }) + '\n',
        { mode: 0o600 },
      )
      const reply = await fetch('http://127.0.0.1:' + port + req.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(90000),
      })
      res.writeHead(reply.status, { 'Content-Type': 'text/event-stream' })
      for await (const chunk of reply.body) {
        if (syntheticStory) appendFileSync(file + '.sse', chunk, { mode: 0o600 })
        res.write(chunk)
      }
      res.end()
    } catch {
      res.destroy()
    }
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  proxy.unref()
  process.env.TAICHU_PI_PORT = String(proxy.address().port)
}
