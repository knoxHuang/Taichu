import type { StudioPack } from 'taichu/studio'

export const create: NonNullable<StudioPack['create']> = (brief) => {
  const matches = [
    ...brief.matchAll(/(?:音量(?:调到|设为|为|是)?\s*|^)(\d+)(?:\s*点)?[。！\s]*$/gm),
  ]
  if (matches.length !== 1 || Number(matches[0][1]) > 100)
    return { question: '这期播客的节目音量要设为多少点？请输入 0 到 100 的整数。' }
  const volume = Number(matches[0][1])
  return { project: { volume }, summary: '节目音量 ' + volume + ' 点。' }
}
