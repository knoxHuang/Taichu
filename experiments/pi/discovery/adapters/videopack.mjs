import { project, shot } from '../../../shared/video.js'
import { askPi } from '../pi/rpc.js'

export default {
  owner: 'videopack',
  action: 'video',
  isFormatAnswer: (s) => /^(微?短剧|做成短剧)[。！]?$/.test(s),
  name: 'new_drama',
  goal: '新建短剧制作工程，保存故事梗概和分镜',
  description:
    '用户明确要创建短剧或微短剧时申请新建。需要题材或故事设想。排除音频节目和只问建议。默认竖屏，未制作成片。',
  prerequisite: 'empty',
  method: 'save',
  async prepare(brief, signal) {
    // Reject a bare format choice. A title and aspect are optional in the manual editor.
    const idea = brief.replace(
      /请|我要|帮我|想|建一个|新建|创建|做|个|一部|短剧|微短剧|工程|项目|吧|[\s，。]/g,
      '',
    )
    if (idea.length < 2) return { question: '这部短剧想讲什么故事？给我一句设想就行。' }
    const draft = await askPi(brief, signal, {
      kind: 'chat',
      onText() {},
      system:
        '根据用户创意写一部原创微短剧的文字分镜。第一行只写剧名。后面用三行叙述开始、冲突和结局，每行不超过60字。保留用户指定的人物和关系，第一幕明确写出人物设定。只写正文，不要格式标记。',
    })
    const [name, ...scenes] = draft
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean)
    if (!name || name.length > 100 || scenes.length < 2 || scenes.some((v) => v.length > 800))
      throw Error('分镜格式不合格')
    const value = project(name.replace(/^剧名[：:] */, ''))
    value.aspect = '9:16'
    value.idea = brief
    value.episodes[0].script = scenes.join('\n')
    value.episodes[0].shots = scenes.map((action, i) => ({ ...shot(i + 1), action }))
    return {
      value,
      summary: '《' + value.name + '》 · 9:16 · ' + scenes.length + ' 镜\n' + value.episodes[0].script,
    }
  },
  evidence(value) {
    return {
      title: value.name,
      story: value.episodes[0].script,
      shots: value.episodes[0].shots.length,
    }
  },
}
