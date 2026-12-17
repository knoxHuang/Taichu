import { project, episode, shot } from '../../../src/shared/video.ts'
export const names = ['留灯', '一滴']
export const titles = ['末班车', '雨过天晴']
export const threads = ['雨声从哪一幕开始？', '车站的灯光与构图', '结尾的对白']
export function data(index) {
  const draft = project(titles[index])
  draft.idea = '一个雨夜，一名旅客在站台等最后一班车。'
  draft.episodes.push(episode(2))
  const scenes = [
    ['雨落站台', '远景', '固定', '雨水落在站台边缘，积水映出站牌的光。', '', 100],
    ['远处的灯', '全景', '慢推', '路灯依次亮起，铁轨尽头开始泛白。', '车来了。', 80],
    [
      '末班车进站',
      '中景',
      '缓慢推进',
      '列车穿过雨幕，车灯扫过湿漉漉的站台。她收起伞，向前一步。',
      '这一班，还来得及吗？',
      125,
    ],
    ['站台尽头', '近景', '侧移', '她望向前方，扶住背包。', '', 90],
    ['留一盏灯', '特写', '固定', '站务员把灯放在窗边。', '等你很久了。', 115],
    ['车门打开', '中景', '固定', '车门缓缓打开。', '', 65],
    ['车窗倒影', '近景', '跟拍', '她回头看了一眼。', '', 100],
    ['晚风', '全景', '固定', '雨水落在玻璃上。', '下一站，就是家。', 125],
    ['告别', '中景', '跟拍', '黄灯闪烁，车门关闭。', '', 80],
    ['缓缓驶离', '远景', '拉远', '车尾灯渐渐消失。', '', 90],
    ['空站台', '全景', '固定', '空荡的候车长椅。', '', 70],
    ['天将明', '远景', '摇镜', '天色转亮。', '明天见。', 115],
  ]
  draft.episodes.forEach((ep, k) => {
    ep.script = '雨夜，车站。列车破开雾气，她在灯下等候。'
    ep.shots = scenes.map(([title, framing, movement, action, line, frames], i) => ({
      ...shot(i + 1),
      title: k ? title : '序章 · ' + title,
      framing,
      movement,
      action,
      line,
      frames: i === 0 && k === 0 ? 17 : frames,
    }))
  })
  return draft
}
export function turns(index) {
  return (index ? ['雨后的街景'] : threads)
    .map((text, i) => ({
      id: 'turn-' + i,
      thread: 'thread-' + i,
      text,
      reply: [
        '从第二集第三镜开始。让雨声先于车灯出现，再渐渐引入列车的声音。',
        '保留站台的冷色，用橙色车灯勾出轮廓。',
        '留出一秒停顿，再说「明天见」。',
      ][i],
      files: [],
    }))
    .reverse()
}
