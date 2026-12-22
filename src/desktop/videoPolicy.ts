import { duration, roughDraftIssue, seconds, type Project } from '../shared/video.ts'
import type { StudioPolicy } from './studioPolicy.ts'
import { fail } from '../shared/protocol.ts'

const videoPolicy: StudioPolicy = {
  media: true,
  conversation(method, input) {
    const args = input as Record<string, unknown> | undefined
    if (method === 'direct' && (args?.chat === 'desk' || args?.chat === 'assistant')) return 'text'
    if (
      method === 'direct' &&
      args?.scope === 'shot' &&
      typeof args.focus === 'string' &&
      ['line', 'delivery', 'movement', 'action'].includes(String(args.field))
    )
      return 'candidate'
    if (method === 'approve' && args?.automatic === true) return 'automatic'
    if (['produce', 'direct', 'approve', 'adopt', 'write'].includes(method)) return 'project'
  },
  confirm: {
    produce(input, latest, profiles) {
      const project = latest.project as Project | undefined
      const args = input as Record<string, unknown>
      const parent = latest.jobs.find((j) => j.id === args.job && j.method === 'produce')
      const scopeArgs = parent?.recipe?.request ?? args
      if (scopeArgs.existingDraft === true) {
        const episode = project?.episodes.find((e) => e.id === scopeArgs.episode)
        if (!episode) return { error: '分镜已变化，请重新打开工程。' }
        if (parent && args.mode !== 'draft') return { error: '这项委托只支持续做草片。' }
        const picture = scopeArgs.picture === 'wan' || scopeArgs.picture === 'assets'
          ? scopeArgs.picture : undefined
        const issue = roughDraftIssue(episode, picture)
        if (issue) return { error: issue }
        if (picture) {
          const wan = picture === 'wan'
          if (wan && !latest.services?.generation)
            return { error: '本机 Wan 2.2 当前未就绪，请检查生成服务。' }
          const count = episode.shots.length === 3 ? '三' : String(episode.shots.length)
          return {
            message: wan ? '使用本机 Wan 2.2 制作有声草片？' : '制作有声占位分镜？',
            detail:
              `${project?.name} · ${episode.name} · ${episode.shots.length} 镜 · ${seconds(duration(episode))} 秒\n` +
              (wan
                ? `允许向本机离线 ComfyUI 提交最多${count}镜的画面描述和已选参考帧。每镜短边 448、20 步、最多 121 个源帧。服务会保留副本。`
                : '使用本机 FFmpeg 渲染已绑定素材和分镜占位卡。') +
              '沿用已绑定录音，用 macOS 系统语音试读其余台词。保留镜长，录音超出镜长时暂停。服务费 ¥0，结果为待审草片。',
            approve: '制作草片',
          }
        }
        return {
          message: '制作本机有声草片？',
          detail: `${project?.name} · ${episode.name} · ${episode.shots.length} 镜\n` +
            '用现有分镜制作绘本静帧和系统旁白。未指定成片时长时，草片可按实测旁白延长镜头。原工程保持原样。',
          approve: '制作草片',
        }
      }
      const work = Array.isArray(scopeArgs.work) ? scopeArgs.work : []
      const episode = project?.episodes.find((e) => e.id === scopeArgs.episode)
      const focusIndex = typeof scopeArgs.focus === 'string'
        ? (episode?.shots.findIndex((shot) => shot.id === scopeArgs.focus) ?? -1)
        : -1
      const rebind = typeof args.repropose === 'string'
      const planOnly = rebind || args.mode === 'plan'
      const ids = [
        scopeArgs.custom,
        scopeArgs.art,
        scopeArgs.review === 'local' ? undefined : scopeArgs.review,
      ].filter((x): x is string => typeof x === 'string')
      const names = profiles.filter((x) => ids.includes(x.id))
      if (names.length !== ids.length) return { error: '模型配置已发生变化。请重新选择。' }
      const auto = args.mode === 'auto'
      const details = rebind
        ? '在最新工程重新核对旧候选，仅生成改名提议。不调用模型，不会采用。'
        : planOnly
          ? '仅将文字交给本机直连模型，保留待审提案。'
          : '允许读取本工程素材、制作试音、配乐和' +
            (auto ? '草片与候选成片' : '草片') +
            '。' +
            (scopeArgs.picture === 'wan' && auto
              ? '允许向本机离线 ComfyUI 提交最多 ' +
                String(scopeArgs.limit ?? 4) +
                ' 镜描述和参考帧，服务会保留副本。448 短边，20 步。' +
                (Array.isArray(scopeArgs.boards)
                  ? '逐镜首帧 ' +
                    scopeArgs.boards
                      .map((id) => latest.assets.find((a) => a.id === id)?.name ?? '无效')
                      .join('、')
                  : '')
              : ids.length
                ? '服务清单 ' +
                  names.map((n) => n.name + ' · ' + n.model + ' · ' + n.base).join('、')
                : '不向视频服务发送素材。')
      return {
        message: rebind
          ? '在最新稿重新提议镜名？'
          : planOnly
            ? '委托本机导演拟定方案？'
            : '批准本次本机制作？',
        detail:
          (project?.name ? project.name + ' · ' : '') +
          (focusIndex >= 0 ? `${episode?.name} · 第 ${focusIndex + 1} 镜\n` : '') +
          String(scopeArgs.text ?? '').slice(0, 350) +
          (scopeArgs.titleOnly ? '\n仅允许修改镜名。' : '') +
          (scopeArgs.referenceEpisode
            ? '\n允许本机补读前集关联人物、落点、道具和原文短引 · ' +
              String(scopeArgs.referenceEpisode)
            : '') +
          (work.length
            ? '\n本次补制（采用前保留原版）\n' +
              work
                .slice(0, 8)
                .map((item) => {
                  const ep = project?.episodes.find((e) => e.id === scopeArgs.episode)
                  const i = ep?.shots.findIndex((s) => s.id === item?.shot) ?? -1
                  return (
                    (ep?.name ?? '') +
                    ' · 第 ' +
                    (i + 1) +
                    ' 镜 · ' +
                    [item?.picture && '画面', item?.voice && '配音'].filter(Boolean).join('、')
                  )
                })
                .join('\n')
            : '') +
          '\n\n' +
          details +
          (scopeArgs.foley === true && !planOnly ? ' 允许生成独立环境声与拟音。' : '') +
          (scopeArgs.review === 'local' && auto ? ' 允许本机模型抽帧、转写音轨和核对画面。' : '') +
          (scopeArgs.storyReview === true ? ' 核对本集原文、情节与分镜，使用本机文字模型。' : '') +
          (scopeArgs.extended === true && auto
            ? ' 额外允许在同一镜额度内修正导入静音片头黑帧、单镜对白与背景比例或双人绘本挥手归属。复审未通过保留初版。'
            : '') +
          (scopeArgs.rework === true && auto
            ? ' 允许额外返工一镜并复审，包括替换画面或去掉提前重复的结尾旁白与字幕。'
            : '') +
          (ids.length ? ' 非本机外发须逐次确认。' : ' 仅本机。') +
          ' 服务费上限 ¥0。不会采用、另存或发布。请确认素材使用权。',
        approve: planOnly ? '生成提案' : '批准本次范围',
        services: planOnly ? undefined : ids,
        // Only a fresh local request without additional grants can be pre-approved.
        automatic:
          !parent &&
          !rebind &&
          !ids.length &&
          !scopeArgs.referenceEpisode &&
          !scopeArgs.source &&
          !scopeArgs.work &&
          !scopeArgs.boards &&
          !scopeArgs.note &&
          !scopeArgs.review &&
          !scopeArgs.storyReview &&
          !scopeArgs.foley &&
          !scopeArgs.rework &&
          !scopeArgs.extended &&
          (!scopeArgs.picture || scopeArgs.picture === 'local') &&
          (!scopeArgs.voice || scopeArgs.voice === 'system')
            ? planOnly
              ? 'preview'
              : 'local'
            : undefined,
      }
    },
    generate(input, latest) {
      const batch = Array.isArray(input) ? input : [input]
      if (!batch.length || batch.length > 8) fail('INVALID_INPUT')
      const project = latest.project as Project | undefined
      const targets = batch.map((item) => {
        const episode = project?.episodes.find((e) => e.id === item?.episode)
        const index = episode?.shots.findIndex((s) => s.id === item?.shot) ?? -1
        if (!episode || index < 0) fail('CHANGED')
        return episode.name + ' · 第 ' + (index + 1) + ' 镜'
      })
      return {
        batch,
        message: '提交 ' + batch.length + ' 镜到本机生成服务？',
        detail:
          project?.name +
          ' · ' +
          targets.join('、') +
          '\n' +
          '本批次只发送提示词和所选参考帧到本机 ComfyUI。服务费 ¥0，使用本机算力。服务会保留输入和结果。请确认你有权使用这些素材。',
        approve: '提交到本机',
      }
    },
  },
}

export default videoPolicy
