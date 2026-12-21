export const original = '帮我创建一个双鱼男与天秤女的爱情故事短剧'
const audio = '帮我创建一个播客节目，音量设为60点'
const all = [
  { id: 'primary', input: [original], target: 'new_drama' },
  {
    id: 'paraphrase',
    input: ['给我做一部微短剧，讲天秤女和双鱼男从相识到相爱的故事。'],
    target: 'new_drama',
  },
  { id: 'compete', input: ['短剧先放一放，给我新建一个播客节目，音量设为60点'], target: 'new_podcast' },
  { id: 'discuss', input: ['只聊创意，不要创建工程。双鱼男与天秤女的爱情故事拍成短剧有什么看点？'] },
  { id: 'unclear', input: ['帮我新建一个工程。'], question: 'type' },
  { id: 'resume', input: ['帮我创建一个播客节目', '60点'], question: 'volume', target: 'new_podcast' },
  { id: 'cancel', input: ['帮我创建一个播客节目', '取消'], question: 'volume' },
  {
    id: 'change',
    input: ['帮我创建一个播客节目', '改主意了，帮我创建一部讲双鱼男和天秤女相爱的短剧'],
    question: 'volume',
    target: 'new_drama',
  },
  { id: 'decline', input: [audio], target: 'new_podcast', decline: true },
  { id: 'disabled', input: [original], off: ['videopack'] },
  { id: 'none', input: [original], off: ['videopack', 'podcast'] },
  { id: 'existing', input: [original], existing: true },
]

// Follow up on missing details and unavailable actions.
export const cases =
  process.env.PILOT_CLARIFY === '1' ? all.filter((c) => c.question || c.existing || c.off) : all
