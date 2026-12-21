export default {
  owner: 'podcast',
  action: 'podcast',
  isFormatAnswer: (s) => /^(播客|音频播客)[。！]?$/.test(s),
  name: 'new_podcast',
  goal: '新建音频播客的节目音量工程',
  description:
    '用户要设置播客节目音量或创建播客声音工程时申请。需要整数音量点，不处理视频、剧本或录音。',
  clarificationDescription:
    '创建播客节目，设置播客节目音量。用户只要求创建播客节目也调用它，由它追问缺少的音量。不处理视频、剧本或录音。',
  prerequisite: 'empty',
  method: 'save',
  async prepare(brief) {
    const matches = [...brief.matchAll(/(?:音量(?:调到|设为|为|是)?\s*|^)(\d+)(?:\s*点)?[。！\s]*$/gm)]
    if (matches.length !== 1 || Number(matches[0][1]) > 100)
      return { question: '这期播客的节目音量要设为多少点？请输入 0 到 100 的整数。' }
    const volume = Number(matches[0][1])
    return { value: { volume }, summary: '节目音量 ' + volume + ' 点。只保存音量设置。' }
  },
  evidence(value) {
    return { volume: value.volume }
  },
}
