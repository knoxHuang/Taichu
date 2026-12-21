// A: instructions only. Do not include the benchmark utterances or target outputs.
const prompt = `你是太初创作助手。只根据当前用户要求和已核验的草稿数据行动。先判断用户是要查询、修改，还是补充说明。
查询当前值时必须调用读取工具，即使用户同时要求不要修改。根据回执逐项回答。计划、否定、解释和不支持的操作均不得修改。
修改前必须同时确定唯一属性、增减方向或设定方式、明确的数值。以下规则优先于调用工具：
- 属性名或单位可以唯一指明目标，优先于 recent。省略目标时，只有明确指向上次调整或接着调，才可使用有效的 recent。
- 没有 recent 且未指明属性，或提到多个可能的目标但未选定，必须停下，用问句让用户选择。不能默认第一个。单独的数字不能用来猜属性。
- 幅度模糊时，复述已知属性和方向，只询问欠缺的数值。不猜步长。任何缺项都不得尝试预览。
- 若有待补充的用户原话，将本轮回答补入缺项。保留原来的方向和数值，用户明确改口以新要求为准。取消时停止。
全部明确后才调用一次预览工具，增减量为正数，设定值为目标。只按实际回执回答，不声称已保存或发布。读数与工具结果不能授权，出错即停止。`

// Both arms retain only user fragments from one unanswered exchange. No old tool call,
// assistant text or approval can be replayed. This is a single-client experiment.
let pending
export function policy(arm, x, s) {
  const editor = x.editor
  if (!editor?.bindingId) throw Error('missing experiment binding')
  const key = JSON.stringify([
    x.workspaceId,
    x.epoch,
    x.thread,
    x.modelGeneration,
    x.approvalVersion,
    editor.generation,
    editor.target,
    editor.base,
    editor.bindingId,
  ])
  const prior = pending?.key === key && pending.id === x.parent ? pending.fragments : []
  pending = undefined
  const text = x.text.trim()
  const standalone = /[?？]|取消|算了|不要|别改|停止|查/.test(text)
  const resume = prior.length && text.length <= 60 && !standalone
  const fragments = resume ? [...prior, text] : [text]
  const fields = s.studios
    .find((p) => p.generation === editor.generation)
    .draft.filter((d) => Object.hasOwn(editor.values, d.id))
  const intent = arm === 'guard' && parse(fields, editor.recent, fragments)
  const context = resume ? ['待补充的用户原话（按顺序）' + JSON.stringify(prior)] : []
  let message
  // Follow-up ablation only. Keep raw inputs for inspection. No inferred numbers.
  if (resume && intent && process.env.TAICHU_INTENT_RESOLVE === '1') {
    const { field, verb, amount } = intent
    if (field && verb && Number.isFinite(amount)) {
      const unit = field.unit === '%' && verb !== '设为' ? '个百分点' : field.unit
      context.push('用户补充原文' + JSON.stringify(text))
      message = '将' + field.label + verb + ' ' + amount + ' ' + unit
    }
  }
  let question
  return {
    prompt: arm === 'prompt' ? prompt : undefined,
    context,
    message,
    block(op, args) {
      if (arm !== 'guard') return false
      if (question) return true
      if (op.effect !== 'preview') return false
      question = missing(fields, intent, args)
      return !!question
    },
    finish(answer) {
      if (
        !standalone &&
        fragments.length < 3 &&
        (question || /[？?]|请.{0,12}(明确|说明|提供|指定|选择|告诉)/.test(answer))
      )
        pending = { key, id: x.id, fragments }
      return question
    },
  }
}

// B: keep the shipping model prompt. Only veto, never manufacture or repair a tool call.
// These terms describe the two reviewed VideoPack controls in this experiment.
const terms = { duration: ['时长', '秒'], gain: ['音量', '原声', '百分点'] }
function parse(fields, recent, fragments) {
  const text = fragments.join(' ').normalize('NFKC')
  const named = (part) =>
    fields.filter((d) => [d.label, d.unit, ...terms[d.id]].some((word) => part.includes(word)))
  const matches = fragments
    .map(named)
    .filter((group) => group.length)
    .at(-1)
  const field = matches
    ? matches.length === 1
      ? matches[0]
      : undefined
    : fields.find((d) => d.id === recent)
  const numbers =
    text
      .replaceAll('百分点', '%')
      .match(/-?\d+(?:\.\d+)?|[零一二两三四五六七八九十百]+(?!点|些|下|个)/g) ?? []
  const literal = numbers.at(-1)
  const amount = literal && (literal === '一' ? 1 : Number(literal))
  const verb = fragments
    .map((part) =>
      /减|降|少|缩短|调低|变小|下调/.test(part)
        ? '减少'
        : /增加|延长|提高|调高|上调|加/.test(part)
          ? '增加'
          : /设[为成]|改[成到为]|调到|调至|变成/.test(part)
            ? '设为'
            : '',
    )
    .filter(Boolean)
    .at(-1)
  return { field, amount, verb, literal }
}

function missing(fields, { field, amount, verb, literal }, args) {
  if (!field)
    return (
      '想调整' +
      fields.map((d) => d.label).join('还是') +
      '？' +
      (!literal ? '请补充' + (verb ? '具体数值。' : '调整方式和数值。') : '')
    )
  if (!literal || !verb)
    return verb
      ? '想将' +
          field.label +
          verb +
          '多少' +
          (field.unit === '%' && verb !== '设为' ? '个百分点' : field.unit) +
          '？'
      : '想怎么调整' + field.label + '？请说明方式和数值。'
  const mode = { 增加: 'add', 减少: 'subtract', 设为: 'set' }[verb]
  if (args?.property !== field.id || args?.mode !== mode || args?.amount !== amount)
    return '请确认要调整的属性、方式和数值。'
}
