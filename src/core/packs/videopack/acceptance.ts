import { z } from 'zod'
import { gestures, type ShotCriteria } from '../../../shared/video.ts'

export const criteriaSchema = z.strictObject({
  required: z.string().max(350),
  performance: z.string().max(350),
  preference: z.string().max(350),
})
export const observation = z.strictObject({
  observed: z.string().trim().min(1).max(1200),
  heard: z.string().max(1000),
  verdict: z.enum(['符合', '缺失', '存疑']),
  reason: z.string().max(600),
})
export const checkSchema = z.strictObject({
  goal: z.string().max(350),
  verdict: observation.shape.verdict,
  evidence: z.string().max(600),
})
type Reading = z.infer<typeof observation>
type Check = z.infer<typeof checkSchema>
type Change = { field: 'gesture' | 'boat' | 'prop'; value: string | boolean }
type Fact = { goal: string; positive: RegExp; negative?: RegExp; change?: Change }

// A target and a contrary observation must both be explicit. Absence of a
// description is not contrary evidence. A state alone cannot prove a transition.
const still = /没有移动|未移动|静止|无变化|无(?:明显)?动作变化|保持不动|始终站立|首尾变化[：:]\s*无/
function facts(target: string) {
  const result: Fact[] = []
  let rest = target
  // Negative requirements are not a request to perform the forbidden action.
  if (
    /禁止|不许|不要|不得|不能|别再|切勿|不(?:能|在|拿|挥|举|穿|持|走)|未(?:在|拿|挥|举|穿|持|走)|没有(?:拿|挥|举|穿|持|走)/.test(
      target,
    )
  )
    return { result, rest }
  // Consume only the part checked by this fact. The remaining text is a separate
  // requirement, not implied by the matched word (e.g. a correct coat).
  function add(
    goal: string,
    positive: RegExp,
    negative?: RegExp,
    change?: Change,
    phrase = positive,
  ) {
    result.push({ goal, positive, negative, change })
    rest = rest.replace(phrase, '')
  }
  const place = target.match(/站在[\u4e00-\u9fff]{1,6}(?:上|中|旁|里)(?=[，。；\s]|$)/u)?.[0]
  if (place && !/船|舟|岸|码头|栈桥/.test(place)) add(place, new RegExp(place))
  const standing =
    /岸上|栈桥|站在(?:木质?|岸边的)?码头|立于码头|位于码头|(?:^|[，。；：:])(?:人物|他|她)?立(?:在)?码头(?=望|上|边|[，。；]|$)|位置[：:]码头/
  const aboard =
    /(?:船|舟)(?:上|头|尾|中|内|舱|甲板)|(?:乘坐|乘上|登上|站在|立于)[^，。；]{0,5}[船舟]/
  if (aboard.test(target))
    add(
      '人物在船上',
      aboard,
      standing,
      { field: 'boat', value: true },
      /(?:站在|坐在|登上|乘坐|乘上)?(?:船|舟)(?:上|头|尾|中|内|舱|甲板)/,
    )
  else if (standing.test(target))
    add('人物在岸上', standing, aboard, { field: 'boat', value: false })
  const empty = /空手|双手空|手中无|无拿取|未持|没拿|没有拿|双手叉腰/
  const opened = /拆开|打开信封|取出信纸|抽出信纸|展开信纸|信纸(?:露出|展开)/
  const opening =
    /(?:拆开|撕开|打开|开启|取出|抽出).{0,10}(?:信封|信纸|信件|来信)|拆信|信封.{0,10}(?:打开|拆开)/
  const sealed = /密封|未拆|未打开|封好|封着|封闭/
  const noOpening = /不拆|不打开|没有拆|未曾打开/
  if (/已(?:经)?展开的?信纸|一直展开|保持展开/.test(target))
    add('信纸已展开', /展开|打开的信纸|信纸露出/, sealed)
  else if (noOpening.test(target)) add('信封保持密封', sealed, opened)
  else if (opening.test(target))
    add(
      '打开信封，露出信纸',
      /(?:拆开|打开|抽出|取出|展开)(?:了)?(?:信封|信纸|信件)|信封.{0,6}(?:打开|拆开)|信纸(?:完全)?(?:露出|展开|展露)/,
      /始终封|始终未拆|一直封|信封未打开|没有打开|未发生变化/,
      { field: 'gesture', value: 'open' },
      /(?:拆开|撕开|打开|开启|取出|抽出)(?:信封|信纸|信件|来信)(?:，?露出信纸)?|拆信/,
    )
  else {
    for (const [goal, words, value] of [
      ['信封或信纸', /信封|信纸|信件|来信|一封[^，。]{0,8}信/, 'letter'],
      ['照片', /照片|相片|合照|相纸/, 'photo'],
      [
        '书本',
        /书本|书籍|本书|图书|书册|书页|(?:持|捧|抱|拿|握|翻|看|举起)(?:着|起)?书(?!包)/,
        'book',
      ],
    ] as const) {
      if (words.test(target) && /抱|捧|拿|手里|握|持|看|举|翻|手中|读|展开|递|接过/.test(target))
        add(
          '手持' + goal,
          words,
          empty,
          { field: 'prop', value },
          /(?:手里|手中)?(?:手持|拿着|握着|捧着|抱着|拿|捧|抱)(?:一张|一封|一本)?(?:照片|相片|信封|来信|信纸|书本|书)/,
        )
    }
    if (empty.test(target))
      add('双手空着', empty, /手持|手捧|拿着|握着/, { field: 'prop', value: 'none' })
  }
  const title = target.match(/字幕.{0,5}[“「‘"]([^”」’"]+)[”」’"]/u)?.[1]
  if (title) {
    const literal = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[。！？]$/, '')
    if (literal)
      add(
        '字幕「' + title + '」',
        new RegExp(literal),
        /无字幕|没有字幕|未见字幕/,
        undefined,
        /字幕.{0,5}[“「‘"][^”」’"]+[”」’"]/,
      )
  }
  const wave = /挥手|招手|举手|举起手|抬起手|手臂高举|手高举挥动/
  const lowered = /双手叉腰|双手(?:始终)?(?:自然)?垂|手.{0,6}腰部|没有挥手|未举手/
  if (lowered.test(target)) add('手未举起', lowered, wave)
  else if (wave.test(target)) add('举手示意', wave, lowered, { field: 'gesture', value: 'wave' })
  if (/踱步|行走|迈步|步行|走动|走向|走来|走过|走几步/.test(target))
    add('人物走动', /行走|迈步|步行|走动|走向|走来|走过|踱步|小步移动/, still, {
      field: 'gesture',
      value: 'walk',
    })
  if (/转身|转过身/.test(target)) add('人物转身', /转身|转过身|背对.{0,8}面向/, still)
  const pair = /两(?:名|位|个)?(?:人|男|女|孩子)|二人|双人/
  const single = /一(?:名|位|个)?(?:人|男|女|孩子)|独自|单人/
  if (pair.test(target)) add('两人出镜', pair, single)
  else if (single.test(target)) add('一人出镜', single, pair)
  const color = /([红蓝白黑金黄绿紫灰])色?(?:的)?(?:上衣|外套|衣|裙|衫)/
  const hue = target.match(color)?.[1]
  if (hue) {
    const group = '黄金'.includes(hue) ? '黄金' : hue
    add(
      hue + '色衣着',
      new RegExp('[' + group + ']色?的?(?:上衣|外套|衣|裙|衫)'),
      new RegExp(
        '[' +
          [...'红蓝白黑金黄绿紫灰'].filter((x) => !group.includes(x)).join('') +
          ']色?的?(?:上衣|外套|衣|裙|衫)',
      ),
    )
  }
  return { result, rest }
}

function residual(rest: string, actors: PerformerCheck[]) {
  for (const actor of actors) {
    if (rest.startsWith(actor.name)) rest = rest.slice(actor.name.length)
  }
  return rest
    .replace(/^(?:人物|女孩|男孩|女子|男子|孩子|她|他)/, '')
    .replace(/^(?:挥手)?回应[。！]?$/, '')
    .replace(/[\s，。；、！]/gu, '')
}

const uncertain =
  /^(?:无|未知)[。！]?$|(?:无|未见|没有)(?:可见)?(?:人物|主体)|看不清|无法(?:确定|辨认|判断|看到)|不能确认|不确定|看不到|不清楚|(?:人物|主体|衣着).{0,5}未知|被.{0,8}遮[挡住]|画面为纯色/
function inspect(facts: Fact[], seen: string) {
  return facts.map((f) => {
    const match = f.positive.exec(seen)
    const negated =
      match &&
      /(?:不曾|没有|未见|并未|并非|未能|未|没有出现|不在|未在|不是|没有人)[^，。；]{0,3}$/.test(
        seen.slice(0, match.index),
      )
    const positive = !!match && !negated
    const contrary = f.negative?.exec(seen)
    const rejected =
      contrary &&
      /(?:没有|并未|并非|未曾|不是|不在|未在|未见|不曾)[^，。；]{0,3}$/.test(
        seen.slice(0, contrary.index),
      )
    let negative = (!!contrary && !rejected) || !!negated
    if (
      f.change?.value === 'open' &&
      !positive &&
      /信封|信纸/.test(seen) &&
      (still.test(seen) || /信(?:封|纸).{0,6}未变/.test(seen))
    )
      negative = true
    const verdict: Reading['verdict'] =
      uncertain.test(seen) || positive === negative ? '存疑' : positive ? '符合' : '缺失'
    const excerpt = seen
      .split(/[。；]/)
      .find((x) => (verdict === '符合' ? f.positive.test(x) : f.negative?.test(x)))
    return {
      check: { goal: f.goal, verdict, evidence: (excerpt || seen).slice(0, 300) },
      change: f.change,
    }
  })
}

export type PerformerCheck = {
  name: string
  coat?: string
  gesture: keyof typeof gestures
  prop?: string
}
const motion: Record<string, RegExp> = {
  wave: /挥手|挥动|举手|抬手|招手|举起手|手臂高举/,
  walk: /走动|迈步|行走|步行|移动/,
  open: /拆开|打开信封|展开信纸|信纸.{0,5}展露/,
  read: /阅读|读信/,
  offer: /递出|递给/,
  receive: /接过|接收/,
  hold: /手持|捧|抱|拿着/,
  look: /看向|凝视|望向/,
}
// A wardrobe label can identify a performer only when unique in this take.
// The staging supplies identity, never positive evidence of the action.
function checkPerformer(who: PerformerCheck, seen: string): Check {
  const goal = (
    who.name +
    ' · ' +
    gestures[who.gesture] +
    (who.prop ? ' · ' + who.prop : '')
  ).slice(0, 350)
  const clauses = seen.split(/[，,。；;\n]/u)
  const own = clauses.filter((c) => {
    const colors = [...c.matchAll(/([红绿白黑金蓝])色?(?:衣|外套|上衣|衫|裙)/g)].map((m) => m[1])
    if (new Set(colors).size > 1 || /看到|看着|看见|望着|注视|示意对方|示意他|示意她/.test(c))
      return false
    return (
      c.trim().startsWith(who.name) ||
      !!(
        who.coat &&
        colors.includes(who.coat) &&
        !/[向对给与和]$/.test(c.slice(0, c.indexOf(who.coat)))
      )
    )
  })
  const action = motion[who.gesture]
  const matching = own.find(
    (c) => action?.test(c) && (!who.prop || c.includes(who.prop)) && !/不|没|未|无法|并非/.test(c),
  )
  const denied = own.find(
    (c) => /双手叉腰|双手垂下|没有挥手|未举手/.test(c) && who.gesture === 'wave',
  )
  const verdict =
    uncertain.test(seen) || !action || !!matching === !!denied ? '存疑' : matching ? '符合' : '缺失'
  return {
    goal,
    verdict,
    evidence: (matching || denied || '没有能够同时确认执行者和动作的描述。').slice(0, 600),
  }
}
export function assess(
  criteria: ShotCriteria,
  reading: Reading,
  performers: PerformerCheck[] = [],
) {
  const { result, rest } = facts(criteria.required)
  const checks: Check[] = inspect(result, reading.observed)
    .filter(
      (x) =>
        !(
          x.change?.field === 'gesture' &&
          performers.some((person) => person.gesture === x.change?.value)
        ),
    )
    .map((x) => x.check)
  for (const actor of performers) checks.push(checkPerformer(actor, reading.observed))
  const uncovered = residual(rest, performers)
  if (checks.length && uncovered) {
    checks.push({
      goal: uncovered.slice(0, 350),
      verdict: '存疑',
      evidence: '该要求没有完整的分项证据，请复看原片。',
    })
  }
  // A positive detail must not silently overrule an explicit contradiction
  // in the whole-sentence comparison. Non-mentions are not contradictions.
  const absent = /未见|没有证据|未提及|未描述|未说明|未出现|无.{0,8}依据|无法证实/.test(
    reading.reason,
  )
  if (
    checks.length &&
    checks.every((c) => c.verdict === '符合') &&
    reading.verdict === '缺失' &&
    (!absent || /不同|不符|相反|不一致/.test(reading.reason))
  ) {
    checks.push({ goal: '整句与分项不一致', verdict: '存疑', evidence: reading.reason })
  }
  if (!checks.length) {
    // A missing mention in the caption is not counter-evidence. For gaze,
    // require the observed direction itself even when another object is visible.
    const uncertainGoal =
      !criteria.required ||
      uncertain.test(reading.observed) ||
      (/看着|看向|望着|望向|注视|凝视/.test(criteria.required) &&
        !/看着|看向|望着|望向|注视|凝视|背对/.test(reading.observed)) ||
      (reading.verdict === '缺失' && absent)
    checks.push({
      goal: criteria.required || '未指定可见事实',
      verdict: uncertainGoal || reading.verdict === '符合' ? '存疑' : reading.verdict,
      evidence: uncertainGoal ? '缺少可核对的目标或画面依据。' : reading.reason,
    })
  }
  const verdict =
    checks.find((x) => x.verdict === '缺失')?.verdict ??
    checks.find((x) => x.verdict === '存疑')?.verdict ??
    '符合'
  return {
    ...reading,
    modelJudgment: { verdict: reading.verdict, reason: reading.reason },
    incomplete: !!uncovered,
    criteria,
    checks,
    verdict,
    reason: checks
      .map((x) => x.goal + ' · ' + x.verdict)
      .join('，')
      .slice(0, 600),
  }
}

export function permittedChanges(target: string, observed: string) {
  const { rest, result } = facts(target)
  if (residual(rest, []) || /两人|两名|两位|两女|两男|二人|多人/.test(observed)) return []
  return inspect(result, observed).flatMap(({ check, change }) =>
    change && check.verdict === '缺失' ? [{ ...change, goal: check.goal }] : [],
  )
}
