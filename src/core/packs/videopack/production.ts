import { safeguard, repairByEvidence, verifiedRepair } from './repair.ts'
import { auditStory, plotReport, plotSummary } from './storyAudit.ts'
import { schedule, planRow } from './schedule.ts'
import {
  auditRecord,
  observations,
  observeCut,
  diagnose,
  chooseRepair,
  localVision,
  visionModel,
} from './review.ts'
import { customMedia, inspectSamples, findings } from './connector.ts'
import { z } from 'zod'
import type { StudioIO, StudioPack, StudioTask, StudioPlan } from '../../pack.ts'
import type { StudioInput, StudioJob, StudioState } from '../../../shared/studio.ts'
import { activeJob } from '../../../shared/studio.ts'
import {
  roleNames,
  checkCut,
  frameThreads,
  deliveryRender,
  approvedSample,
  canDrawWithoutModel,
  shotCriteria,
  duration,
  fps,
  bindMedia,
  generationInputs,
  roughDraftIssue,
  timeline,
  wanFrames,
  voiceOptions,
  uid,
  type Project,
  type Episode,
} from '../../../shared/video.ts'
import { fault, hash, id, asset, parse, parseProject, schema, selected } from './model.ts'
import {
  requirements,
  checkBatch,
  inputs,
  decide,
  brief,
  requestSchema,
  target,
  selection,
  type Decision,
  type Brief,
} from './decisions.ts'
import { adapt, assemble, structured } from './adapt.ts'
import { renderTask, workRepair } from './render.ts'
import { permittedChanges } from './acceptance.ts'
import { staging, stageFor, proposeScene, applyBlocking } from './performance.ts'
import { soundtrack, illustrate, inspectFilm, soundEffects } from './studioMedia.ts'

const record = z.strictObject({
  message: z.string(),
  queue: z.array(planRow).max(520).optional(),
  plots: z.array(plotReport).max(4).optional(),
  decisions: z.array(z.string()),
  noteProof: id.optional(),
  noteDecision: id.optional(),
  calls: z
    .array(
      z.strictObject({
        callId: z.string().min(1).max(256),
        name: z.string().max(64),
        outcome: z.enum(['read', 'refused', 'proposed', 'accepted', 'unconfirmed']),
      }),
    )
    .max(16)
    .optional(),
  trace: z.array(z.strictObject({ action: z.string(), facts: z.string() })),
  phase: z.enum(['proposal', 'working', 'review', 'question', 'blocked']),
  plan: requestSchema.optional(),
  candidate: schema.optional(),
  episode: id.optional(),
  preview: asset.optional(),
  final: asset.optional(),
  sidecar: asset.optional(),
  report: z.array(z.string()).optional(),
  audits: z.array(auditRecord).max(8).optional(),
  vision: visionModel.optional(),
  previous: asset.optional(),
  safeguard: safeguard.optional(),
  rejected: asset.optional(),
  passed: z.boolean().optional(),
  runs: z.array(id),
  targets: z.array(id),
  steps: z.record(z.string(), id),
  digest: asset.optional(),
  repairs: z.array(id).optional(),
  repairScene: staging.optional(),
  timing: z.boolean(),
  rough: z.boolean(),
  visual: z.boolean(),
  sourceHash: asset,
})
type Run = Omit<z.infer<typeof record>, 'candidate'> & { candidate?: Project }
export const validProduction = (data: unknown) => record.safeParse(data).success
type Planner = StudioPack['plan']
const choose = z.strictObject({ job: id })
const feedback = choose.extend({ reason: z.string().trim().max(300).optional() })
const resume = choose.extend({ mode: z.enum(['draft', 'auto']) })
const roughFromSaved = z.strictObject({
  episode: id,
  existingDraft: z.literal(true),
  picture: z.enum(['wan', 'assets']).optional(),
})
function source(state: StudioState, job: string) {
  const parent = state.jobs.find((x) => x.id === job && x.method === 'produce')
  if (!parent || parent.stop === 'cancel' || state.revision !== parent.base || activeJob(parent))
    fault('制作目标已变化或尚未完成。')
  if (state.jobs.some((j) => j.method === 'dismiss' && j.target === job))
    fault('已拒绝的版本不能恢复。')
  return parent
}
function edit(
  p: Project,
  e: Episode,
  q: Brief,
  d: Decision,
  run: Run,
  state: StudioState,
  batch = false,
) {
  if (d.op === 'batch') {
    checkBatch(e, q, d.edits)
    for (const item of d.edits) edit(p, e, q, { ...item, op: 'edit' }, run, state, true)
    return
  }
  if (d.op === 'work') {
    for (const w of d.items) {
      const s = e.shots.find((s) => s.id === w.shot)!
      if (w.picture) {
        // Only an explicit local blocking change may inherit a selected performance.
        delete s.media
        delete s.take
        if (q.picture === 'local' && !approvedSample(p, s.id, s.reference, state.jobs)) {
          delete s.reference
          if (s.note) delete s.note.referenceVersion
        }
      }
      if (w.voice) {
        delete s.voice
        delete s.recording
      }
      run.decisions.push(
        s.title +
          ' · ' +
          [w.picture && '重制画面', w.voice && '重配对白'].filter(Boolean).join('、'),
      )
    }
    return
  }
  if (d.op === 'binding') {
    const s = target(e, q, d.shot, batch),
      file = inputs(state)[d.source - 1]
    if (
      !file ||
      (d.use === 'reference' && file.kind !== 'image') ||
      (d.use === 'voice' && file.kind !== 'audio') ||
      (d.use === 'picture' && !['video', 'image'].includes(file.kind))
    )
      fault('所选素材与用途不匹配。')
    if (d.use === 'reference') s.reference = file.id
    else Object.assign(s, bindMedia(file, s))
    run.decisions.push(
      '第 ' +
        d.shot +
        ' 镜 · ' +
        { picture: '画面', voice: '对白录音', reference: '参考图' }[d.use] +
        ' → ' +
        file.name,
    )
    return
  }
  if (d.op === 'script' || d.op === 'setting') {
    if (q.focus || q.from !== undefined) fault('剧本和设定修改需要先清除镜头选区。')
    if (d.op === 'script') {
      const before = d.field === 'episode' ? e.name : d.field === 'script' ? e.script : p[d.field]
      if (d.original && before.split(d.original).length !== 2)
        fault('原句没有唯一匹配，正文未修改。')
      if (d.field === 'script' && before.length > 1150 && !d.original)
        fault('正文超出本次读取范围，请指明需要替换的原句。')
      const value =
        d.field === 'name' || d.field === 'episode'
          ? d.value.replace(/^《([^《》]+)》$/u, '$1')
          : d.value
      const after = d.original ? before.replace(d.original, () => value) : value
      if (d.field === 'episode') e.name = after
      else if (d.field === 'script') e.script = after
      else p[d.field] = after
      run.decisions.push(
        { episode: '集名', name: '剧名', script: '本集正文', idea: '梗概' }[d.field] +
          ' · 「' +
          (d.original || before) +
          '」→「' +
          value +
          '」',
        '保留原文、镜头与声音。',
      )
      return
    }
    let before = '',
      label = '',
      related: string[] = []
    if (d.field === 'style') {
      label = '统一风格'
      before = p.style
      p.style = d.value
      related = p.episodes.flatMap((ep) => ep.shots.map((s) => ep.name + ' / ' + s.title))
    } else {
      if (!d.name) fault('请指明角色或场景名称。')
      const name = d.name
      const objects = d.field === 'location' ? p.locations : p.cast
      const matches = objects.filter((c) =>
        'look' in c ? roleNames(c).includes(name) : c.name === name,
      )
      if (matches.length > 1 || (d.add && matches.length)) fault('同名设定冲突，请先核对名称。')
      let item = matches[0]
      if (!item) {
        if (!d.add || d.field === 'voice') fault('找不到指定设定，未新建。')
        if (d.field === 'location') {
          item = { id: uid(), name, description: '' }
          p.locations.push(item)
        } else {
          item = { id: uid(), name, look: '', voice: voiceOptions[p.cast.length % 2][0] }
          p.cast.push(item)
        }
      }
      if ('description' in item) {
        before = item.description
        item.description = d.value
        label = '场景'
      } else if (d.field === 'voice') {
        const choice = voiceOptions.find(([key, text]) => key === d.value || text === d.value)
        if (!choice) fault('当前工程不支持这个声音，请从角色声音列表中选择。')
        before = item.voice
        item.voice = choice[0]
        label = '声音'
      } else {
        before = item.look
        item.look = d.value
        label = '造型'
      }
      label = name + ' · ' + label
      related = p.episodes.flatMap((ep) =>
        ep.shots
          .filter((s) =>
            d.field === 'voice'
              ? s.speaker === item.id
              : s.location === item.id || s.cast.includes(item.id),
          )
          .map((s) => ep.name + ' / ' + s.title),
      )
    }
    run.decisions.push(
      label + ' · 「' + before + '」→「' + d.value + '」',
      '保留现有媒体，关联 ' +
        related.length +
        ' 镜待复核' +
        (related.length ? ' · ' + related.slice(0, 12).join('、') : ''),
    )
    return
  }
  if (d.op === 'output') {
    if (q.focus || q.from !== undefined) fault('成片参数影响全剧，请先清除选区。')
    const { op, ...settings } = d
    if (!Object.keys(settings).length) fault('需要指定成片参数。')
    run.decisions.push(
      '全剧输出 · ' +
        [
          d.grade && { original: '原色', cool: '冷蓝', warm: '暖调' }[d.grade],
          d.resolution && '短边 ' + d.resolution + ' px',
          d.aspect,
          d.fit && (d.fit === 'cover' ? '铺满' : '完整画面'),
        ]
          .filter(Boolean)
          .join(' · '),
    )
    Object.assign(p, settings)
  } else if (d.op === 'captions') {
    if (q.focus || q.from !== undefined) fault('字幕样式影响全片，请先选择整集。')
    Object.assign(p.captions, { size: d.size, bottom: d.bottom, color: d.color, enabled: true })
    run.decisions.push('全剧字幕 · ' + d.size + ' px，距底部 ' + d.bottom + '%')
  } else if (d.op === 'mix' || d.op === 'edit' || d.op === 'retake') {
    const s = target(e, q, d.shot, batch),
      label = '第 ' + d.shot + ' 镜 · '
    if (d.op === 'mix') {
      if (d.role === 'voice' || d.role === 'original') {
        const key = d.role === 'voice' ? 'voiceGain' : 'originalGain'
        if (d.role === 'voice' && !s.voice) fault('该镜头没有录音。')
        const before = s[key]
        s[key] = Math.round((before * d.percent) / 100)
        run.decisions.push(
          label + (key === 'voiceGain' ? '对白' : '原声') + ' ' + before + '% → ' + s[key] + '%',
        )
      } else {
        const tracks = e.sounds.filter((a) => a.role === d.role)
        if (!tracks.length) fault('缺少对应独立音轨，不能从混合音频中单独调整。')
        let n = 0
        for (const a of tracks) {
          const row = timeline(e)[d.shot - 1]
          const start = (timeline(e).find((x) => x.shot.id === a.anchor)?.start ?? 0) + a.offset
          if (start >= row.end || start + a.frames <= row.start) continue
          const previous = a.levels?.find((l) => l.shot === s.id)?.percent ?? 100
          const percent = Math.round((previous * d.percent) / 100)
          a.levels = [...(a.levels ?? []).filter((l) => l.shot !== s.id), { shot: s.id, percent }]
          run.decisions.push(
            label +
              (d.role === 'music' ? '配乐' : '音效') +
              ' ' +
              previous +
              '% → ' +
              percent +
              '% · 保留其他段落和声轨',
          )
          n++
        }
        if (!n) fault('该镜头与目标音轨没有交集。')
      }
    } else if (d.op === 'edit') {
      if (d.field === 'seconds' || d.field === 'delay' || d.field === 'trim') {
        const key = d.field === 'seconds' ? 'frames' : d.field
        const frames = Math.round(Number(d.value) * fps)
        if (!Number.isSafeInteger(frames) || frames < 0) fault('时间值无效。')
        run.decisions.push(
          label +
            (key === 'frames' ? '时长' : key === 'trim' ? '入点' : '对白延迟') +
            ' ' +
            s[key] +
            ' → ' +
            frames +
            ' 帧',
        )
        s[key] = frames
      } else {
        run.decisions.push(
          label +
            {
              title: '镜名',
              framing: '景别',
              start: '开场',
              end: '落点',
              line: '对白',
              caption: '字幕',
              movement: '运镜',
              delivery: '表演提示',
              action: '动作',
            }[d.field] +
            '「' +
            (s[d.field] ?? '') +
            '」→「' +
            d.value +
            '」',
        )
        s[d.field] = d.value
        if (d.field === 'line' || d.field === 'delivery') {
          delete s.voice
          delete s.recording
        }
      }
    } else {
      s.prompt = d.notes || s.prompt
      delete s.take
      delete s.media
      if (q.picture === 'local') {
        delete s.reference
        if (s.note) delete s.note.referenceVersion
      }
      run.decisions.push(label + '生成新画面，保留原版候选')
    }
  }
}
async function timing(
  io: StudioIO,
  p: Project,
  e: Episode,
  r: Run,
  allowExtend: boolean,
  narration?: 'fit' | 'fixed',
) {
  const rows = timeline(e),
    assets = io.read!().assets
  const facts = rows.flatMap(({ shot: s, index, start, end }) => {
    const len = assets.find((a) => a.id === s.voice)?.frames
    return len
      ? [{ shot: index + 1, start: start + s.delay, end: start + s.delay + len, cut: end }]
      : []
  })
  if (!facts.length) return
  const observed = JSON.stringify(facts)
  r.trace.push({ action: 'observed_audio', facts: observed })
  const conflict = facts.some((f, i) => f.end > (facts[i + 1]?.start ?? duration(e)))
  const margins = facts.map((f, i) => ({
    shot: f.shot,
    toCut: f.cut - f.end,
    toNextOrEnd: (facts[i + 1]?.start ?? duration(e)) - f.end,
  }))
  // Duration is an authorization boundary. The editor checks the proposed cut independently.
  const allowed = ['keep', 'cross', 'stop', ...(allowExtend ? ['extend'] : [])]
  r.digest = hash(schema.parse(p))
  io.checkpoint!(r)
  const overrun = facts.some((x) => x.end > x.cut)
  const choice = narration === 'fixed'
    ? {
        decision: overrun ? 'stop' : 'keep',
        reason: overrun ? '旁白超过该镜时长。' : '实测旁白均在对应镜头内。',
      }
    : narration === 'fit' && allowExtend
      ? {
          decision: overrun ? 'extend' : 'keep',
          reason: '按每镜实测旁白长度保留完整录音。',
        }
      : await structured(
        io,
        z.strictObject({
          decision: z.enum(['keep', 'extend', 'cross', 'stop']).refine((v) => allowed.includes(v)),
          reason: z.string().max(300),
        }),
        [
          '根据真实试音决定剪辑，25帧每秒。只返回 JSON，decision 为可选动作之一，reason 简述数字依据。',
          'toCut 是录音结束到镜尾的空余帧，toNextOrEnd 是到下句或片尾的空余帧。正数表示还有时间。不得截断录音。',
          'toCut 全部非负选 keep 原样。toCut 负但 toNextOrEnd 非负可 cross 跨镜。',
          allowExtend
            ? 'toNextOrEnd 负时可 extend 延长镜头，无法解决时才 stop。'
            : '时长固定。任何 toNextOrEnd 负数表示已发生冲突，必须 stop 等待用户决定。',
          '只输出一个对象，两个字符串字段为 decision 和 reason。',
          '可选动作=' + JSON.stringify(allowed) + '，余量=' + JSON.stringify(margins) +
            '，实测=' + observed,
        ].join('\n'),
      )
  r.trace.push({ action: 'timing', facts: JSON.stringify(choice) })
  r.decisions.push('配音实测 · ' + choice.reason)
  if (choice.decision === 'stop' || (conflict && choice.decision !== 'extend')) {
    r.phase = 'blocked'
    r.digest = hash(schema.parse(p))
    io.checkpoint!(r)
    fault('录音冲突，请改词或延长对应镜头。')
  }
  if (choice.decision === 'extend' && allowExtend) {
    for (const x of facts)
      if (x.end > x.cut) {
        const s = e.shots[x.shot - 1]
        s.frames += x.end - x.cut + 3
        r.decisions.push('延长第 ' + x.shot + ' 镜至 ' + s.frames + ' 帧，保留完整录音')
      }
  }
  const error = checkCut(p, e, assets, io.read!().jobs).find(
    (x) => x.level === 'error' && x.message !== '尚未采用画面。',
  )
  if (error) fault(error.message)
}
function requestTask(plan: Planner, state: StudioState, method: string, args: unknown) {
  const result = plan(
    { command: crypto.randomUUID(), method, args, epoch: '', base: state.revision },
    state,
  )
  if (!('task' in result)) fault('该操作不是制作任务。')
  return result.task
}
async function execute(io: StudioIO, q: Brief, r: Run, plan: Planner, link?: StudioInput['link']) {
  const p = r.candidate!,
    d = r.plan!,
    get = () => ({ ...io.read!(), project: p })
  const checkpoint = () => {
    r.digest = hash(schema.parse(p))
    io.checkpoint!(r)
  }
  const fixedRough = q.existingDraft && q.picture !== 'local'
  const step = async (key: string, method: string, task: StudioTask) => {
    const old = get().jobs.find(
      (j) =>
        j.id === r.steps[key] &&
        j.method === method &&
        j.signature === task.signature &&
        j.phase === 'ready',
    )
    const reuse = async (job: StudioJob) => {
      if (job.media) await io.source(job.media)
      if (job.sidecar) await io.source(job.sidecar)
      io.recheck()
      return job
    }
    if (old) return reuse(old)
    const prior = get().jobs.find(
      (j) =>
        j.parent &&
        r.runs.includes(j.parent) &&
        j.signature === task.signature &&
        j.method === method,
    )
    if (prior?.phase === 'unknown' || (prior?.external && prior.phase === 'cancelled')) {
      const recovered = get().jobs.find(
        (j) =>
          j.retryOf === prior.id &&
          j.phase === 'ready' &&
          ['recover', 'linkResult'].includes(j.method),
      )
      if (recovered) {
        r.steps[key] = recovered.id
        return reuse(recovered)
      }
      fault('存在结果未知的外部任务，请先按原号核对。')
    }
    const submitted = get().jobs
    if (fixedRough && !prior && (method === 'generate' || method === 'speech')) {
      const roughs = new Set(submitted.flatMap((j) =>
        j.method === 'produce' && j.target === q.episode &&
        j.recipe?.request?.existingDraft === true && j.recipe.request.picture === q.picture
          ? [j.id] : [],
      ))
      const matching = submitted.find((j) =>
        j.parent && roughs.has(j.parent) && j.method === method &&
        j.target === task.target && j.signature === task.signature &&
        j.recipe?.inputs === task.recipe?.inputs &&
        (j.phase === 'ready' || (j.external && j.phase === 'unknown')),
      )
      const reusable = matching?.phase === 'ready' ? matching : matching && submitted.find((j) =>
        j.retryOf === matching.id && j.method === 'recover' && j.phase === 'ready' &&
        j.target === task.target && j.recipe?.inputs === task.recipe?.inputs,
      )
      if (reusable?.media && get().assets.some((a) => a.id === reusable.media)) {
        const job = await reuse(reusable)
        r.steps[key] = job.id
        r.trace.push({ action: '复用 ' + method, facts: job.id })
        return job
      }
    }
    if (
      !prior &&
      submitted.some(
        (j) =>
          j.external &&
          j.method === method &&
          j.signature === task.signature &&
          j.target === task.target &&
          (j.phase === 'unknown' || j.phase === 'cancelled') &&
          !submitted.some(
            (other) =>
              other.method === 'recover' && other.retryOf === j.id && other.phase === 'ready',
          ),
      )
    )
      fault('相同外部请求的回执仍未知，已停止重复提交。请核对原任务。')
    const job = prior?.phase === 'ready' ? await reuse(prior) : await io.step!(method, task)
    r.steps[key] = job.id
    r.trace.push({
      action: method,
      facts: [job.id, job.phase, job.media?.slice(0, 12), job.label].join(' · '),
    })
    return job
  }
  const perform = (key: string, method: string, args: unknown) =>
    step(key, method, requestTask(plan, get(), method, args))
  const episodes = r.targets.map(
    (k) => p.episodes.find((ep) => ep.id === k) ?? fault('制作目标已失效。'),
  )
  const priorDone = new Set(
    r.queue?.filter((x) => x.status === '已完成' || x.status === '复用').map((x) => x.key),
  )
  const queue: NonNullable<Run['queue']> = (r.queue = [])
  const graph = schedule(io, queue, checkpoint)
  const sheet = (e: Episode) => e.name + ' · '
  const references = new Map<string, string>()
  async function picture(e: Episode, i: number, retry?: string) {
    const s = e.shots[i]
    const suffix = retry ? '-retry' : ''
    if (s.media && get().assets.some((a) => a.id === s.media && a.kind === 'video')) return
    if (q.picture === 'wan' && s.frames > 126)
      fault('Wan 单镜最多 121 个源帧。请把超过 5.04 秒的镜头拆开再制作。')
    const label = '第 ' + (i + 1) + '/' + e.shots.length + ' 镜 · ' + s.title
    io.progress(42 + Math.floor((i / e.shots.length) * 35), '制作画面 · ' + label)
    if (q.picture === 'wan') {
      const reference = s.reference ? 'shot' : 'none'
      const inputs = generationInputs(p, s, reference)
      // Keep the original request seed when resuming a pre-existing submission.
      const submitted = fixedRough && get().jobs.find((j) =>
        j.parent && r.runs.includes(j.parent) && j.method === 'generate' &&
        j.target === s.id && j.recipe?.inputs === inputs,
      )
      const originalSeed = submitted ? submitted.recipe?.request?.seed : undefined
      const seed = typeof originalSeed === 'number' ? originalSeed : parseInt(hash(
        fixedRough ? ['saved-rough', e.id, s.id, inputs] : [r.runs[0], s.id, suffix],
      ).slice(0, 8), 16)
      const task = requestTask(plan, get(), 'generate', {
        episode: e.id,
        shot: s.id,
        reference,
        seed,
        width: 448,
        steps: 20,
        length: wanFrames(s),
      })
      if (fixedRough) task.label = 'Wan · ' + label
      const j = await step('video-' + s.id + suffix, 'generate', task)
      const file = get().assets.find((a) => a.id === j.media && a.kind === 'video')
      if (!file) fault('未取得可用的 Wan 视频回执。')
      Object.assign(s, bindMedia(file, s, j))
      if (file.frames! < s.frames)
        r.decisions.push(s.title + ' · 视频短于目标，尾部保持末帧，请复核动作。')
    } else if (q.picture === 'custom' && q.custom) {
      const j = await step(
        'video-' + s.id + suffix,
        'remoteVideo',
        customMedia(p, s, 'video', q.custom, link),
      )
      Object.assign(s, bindMedia(get().assets.find((a) => a.id === j.media)!, s, j))
    } else if (q.picture === 'local') {
      const originalShot = (io.read!().project as Project).episodes
        .find((ep) => ep.id === e.id)
        ?.shots.find((item) => item.id === s.id)
      const sourceScene =
        d.op === 'work' &&
        s.blocking &&
        originalShot &&
        !approvedSample(p, s.id, s.reference, get().jobs)
          ? stageFor(originalShot, get().jobs)
          : undefined
      if (
        sourceScene &&
        (sourceScene.actors.length !== s.cast.length ||
          sourceScene.actors.some(
            (a) =>
              !s.cast.some((id) =>
                a.roleId ? a.roleId === id : p.cast.find((c) => c.id === id)?.name === a.name,
              ),
          ))
      )
        fault('原绘本与当前出镜名单不同，请核对后重新拍摄。')
      const correction = retry
        ? r.repairScene
        : sourceScene
          ? applyBlocking(p, s, sourceScene)
          : undefined
      if ((retry || d.op === 'work') && !s.reference) {
        const frame = await step(
          'ref-' + s.id + suffix,
          'illustrate',
          illustrate(p, e, s, false, correction),
        )
        s.reference = frame.media
        if (s.note) s.note.referenceVersion = frame.media
        checkpoint()
      }
      const j = await step(
        'video-' + s.id + suffix,
        'animate',
        illustrate(p, e, s, true, correction),
      )
      Object.assign(s, bindMedia(get().assets.find((a) => a.id === j.media)!, s, j))
    } else fault('没有匹配的画面，已保留草片。')

    checkpoint()
  }
  for (const e of episodes) {
    const voices: string[] = [],
      prepare: string[] = [],
      pictures: string[] = []
    const label = sheet(e)
    const done = (key: string) =>
      !!r.steps[key] && get().jobs.some((j) => j.id === r.steps[key] && j.phase === 'ready')
    for (const [i, s] of e.shots.entries()) {
      const wants =
        d.op === 'story' ||
        d.op === 'assemble' ||
        (d.op === 'batch' &&
          d.edits.some((x) => ['line', 'delivery'].includes(x.field) && x.shot === i + 1)) ||
        (d.op === 'work' && d.items.some((x) => x.shot === s.id && x.voice)) ||
        (d.op === 'edit' && ['line', 'delivery'].includes(d.field) && d.shot === i + 1)
      if (!s.line || !wants) continue
      const key = 'voice-' + s.id
      voices.push(
        graph.add(
          key,
          label + '试音 · ' + s.title,
          [],
          async () => {
            io.progress(18, '制作对白 · ' + s.title)
            const j = await perform(key, 'speech', { episode: e.id, shot: s.id })
            s.recording = j.id
            s.voice = j.media
          },
          { done: !!s.voice, independent: true, priority: 3 },
        ),
      )
    }
    const sync = 'sync-' + e.id
    const timed = !['work', 'mix', 'screen', 'captions', 'output', 'retake'].includes(d.op)
    if (timed) {
      graph.add(
        sync,
        label + '核对对白与剪点',
        voices,
        async () => {
          const text = q.existingDraft ? p.idea : q.text
          await timing(
            io, p, e, r,
            !fixedRough && d.op === 'story' && !requirements(text).seconds,
            fixedRough ? 'fixed' : q.existingDraft ? 'fit' : undefined,
          )
        },
        { done: r.timing || priorDone.has(sync), independent: true, priority: 2 },
      )
      prepare.push(sync)
    } else prepare.push(...voices)
    const waits = timed ? [sync] : []
    if (d.op === 'story' && d.score !== 'none') {
      const mood = d.score
      prepare.push(
        graph.add(
          'music-' + e.id,
          label + '配乐',
          waits,
          async () => {
            const audio = await step('music-' + e.id, 'score', soundtrack(e, mood))
            e.sounds.push({
              id: crypto.randomUUID(),
              asset: audio.media!,
              gain: 48,
              offset: 0,
              trim: 0,
              frames: duration(e),
              loop: false,
              fade: 4,
              role: 'music',
            })
          },
          { done: e.sounds.some((a) => a.role === 'music'), independent: true },
        ),
      )
    }
    if (d.op === 'story' && q.foley) {
      prepare.push(
        graph.add(
          'fx-' + e.id,
          label + '拟音',
          waits,
          async () => {
            const fx = await step('fx-' + e.id, 'foley', soundEffects(e))
            if (fx.media) {
              e.sounds.push({
                id: uid(),
                asset: fx.media,
                gain: 58,
                offset: 0,
                trim: 0,
                frames: duration(e),
                loop: false,
                fade: 3,
                role: 'fx',
              })
            }
            r.decisions.push(fx.detail || '拟音记录已保存。')
          },
          { done: e.sounds.some((a) => a.role === 'fx') || done('fx-' + e.id), independent: true },
        ),
      )
    }
    if (d.op === 'story' && (q.picture === 'local' || q.art)) {
      for (const s of e.shots) {
        const key = 'ref-' + s.id
        const bindings = [...s.cast, ...(s.location ? [s.location] : [])]
        const prior = bindings.flatMap((id) => references.get(id) ?? [])
        prepare.push(
          graph.add(
            key,
            label + '参考图 · ' + s.title,
            [...waits, ...prior],
            async () => {
              const frame = await step(
                key,
                'illustrate',
                q.art ? customMedia(p, s, 'image', q.art, link) : illustrate(p, e, s, false),
              )
              s.reference = s.media = frame.media
              if (s.note) s.note.referenceVersion = frame.media
            },
            {
              done: !!s.reference || (!!q.existingDraft && !!s.media),
              independent: !q.art,
              priority: s.cast.length > 1 ? 1 : 0,
            },
          ),
        )
        for (const id of bindings) references.set(id, key)
      }
    }
    if (fixedRough && q.picture === 'wan') {
      for (const [i, s] of e.shots.entries()) {
        const key = 'video-' + s.id
        prepare.push(graph.add(key, label + 'Wan 画面 · ' + s.title, waits, () => picture(e, i), {
          done: get().assets.some((a) => a.id === s.media && a.kind === 'video'),
        }))
      }
    }
    if (d.op !== 'work') {
      const rough = 'rough-' + e.id
      graph.add(
        rough,
        label + '有声草片',
        prepare,
        async () => {
          io.progress(33, fixedRough && q.picture === 'assets' ? '组装有声占位分镜' : '组装有声草片')
          const j = await perform('rough-' + e.id, 'render', {
            episode: e.id,
            draft: true,
            burn: p.captions.burn !== false,
            fit: p.fit ?? 'cover',
            review: true,
          })
          if (e.id === q.episode) r.preview = j.media
        },
        { done: r.rough || done(rough) },
      )
      pictures.push(rough)
    }
    if (q.mode === 'draft') continue
    const finalNeeds = [...prepare, ...pictures]
    for (const [i, s] of e.shots.entries()) {
      if (
        !(
          d.op === 'story' ||
          (d.op === 'work' && d.items.some((x) => x.picture && x.shot === s.id)) ||
          (d.op === 'retake' && d.shot === i + 1)
        )
      )
        continue
      const key = 'video-' + s.id
      const prior = pictures.slice()
      finalNeeds.push(
        graph.add(key, label + '画面 · ' + s.title, prior, () => picture(e, i), {
          done:
            (!!s.media && get().assets.some((a) => a.id === s.media && a.kind === 'video')) ||
            !!r.repairs?.includes(s.id),
          independent: q.picture === 'local',
          priority: s.cast.length > 1 ? 1 : 0,
        }),
      )
    }
    graph.add(
      'finish-' + e.id,
      label + (q.review ? '合成、审片与复核' : '合成与回读'),
      finalNeeds,
      async () => {
        for (let pass = 0; pass < 2; pass++) {
          const retry = r.repairs?.find((id) => e.shots.some((s) => s.id === id))
          const suffix = retry ? '-retry' : ''
          if (retry && !e.shots.find((s) => s.id === retry)?.media)
            await picture(
              e,
              e.shots.findIndex((s) => s.id === retry),
              retry,
            )
          parseProject(p, get().assets)
          if (d.op === 'work') {
            const outstanding = checkCut(p, e, get().assets, get().jobs).filter(
              (x) => x.level === 'error',
            )
            if (outstanding.length) {
              r.report = outstanding.map((x) => x.message)
              r.decisions.push('所选镜头已制作。整集仍有阻断项，可先采用这些镜头。')
              delete r.preview
              checkpoint()
              return { pending: outstanding.map((x) => x.message).join('、') }
            }
          }
          io.progress(86, '合成候选 · ' + e.name)
          const original =
            retry &&
            (r.repairScene || r.safeguard?.kind === 'trim') &&
            r.audits?.find((a) => a.episode === e.id && a.pass === 1)
          const row = original && timeline(e).find((row) => row.shot.id === retry)
          const patch =
            original && row
              ? { previous: original.media, ranges: [{ start: row.start, end: row.end }] }
              : d.op === 'work'
                ? workRepair(
                    io.read!(),
                    e.id,
                    new Set(d.items.filter((i) => i.picture).map((i) => i.shot)),
                  )
                : undefined
          const j = await step(
            'final-' + e.id + suffix,
            'render',
            renderTask(
              get(),
              p,
              e,
              {
                episode: e.id,
                draft: false,
                burn: p.captions.burn !== false,
                fit: p.fit ?? 'cover',
                review: true,
              },
              patch,
            ),
          )
          if (patch && j.detail && !r.decisions.includes(j.detail)) r.decisions.push(j.detail)
          if (e.id === q.episode) {
            r.final = j.media
            r.sidecar = j.sidecar
          }
          checkpoint()
          const issues = checkCut(p, e, get().assets, get().jobs)
          r.report = [
            ...(r.report ?? []),
            ...issues.map((x) => e.name + ' · ' + x.message),
            ...(await inspectFilm(io, j.media!, e)),
          ]
          if (q.review) {
            const local = q.review === 'local'
            const audits = []
            for (let offset = 0; offset < (local ? e.shots.length : 1); offset += 8) {
              const part = await step(
                'review-' + e.id + suffix + (offset ? '-' + offset : ''),
                'observe',
                local
                  ? observeCut(p, e, j.media!, r.vision, offset)
                  : inspectSamples(p, e, j.media!, q.review, link),
              )
              audits.push(part)
              checkpoint()
            }
            const audit = audits[0]
            const samples = local ? audits.flatMap((a) => parse(observations, a.output)) : undefined
            if (samples && samples.length !== e.shots.length) fault('审片记录未覆盖本集全部镜头。')
            const rows = timeline(e)
            const problems = samples
              ? diagnose(e, samples)
              : parse(findings, audit.output).findings.map((x) => ({
                  shot: rows.find((row) => row.end > x.frame)!.index + 1,
                  frame: x.frame,
                  kind: 'picture' as const,
                  detail: x.issue + ' · ' + x.evidence,
                }))
            r.audits ??= []
            const prior = r.audits.find((a) => a.episode === e.id)
            if (!r.audits.some((a) => a.job === audit.id)) {
              r.audits.push({
                episode: e.id,
                media: j.media!,
                job: audit.id,
                pass: retry ? 2 : 1,
                problems,
                samples,
              })
            }
            r.report.pop()
            r.report.push(
              e.name +
                ' · ' +
                (retry ? '返工复审' : '初审') +
                ' · ' +
                (samples
                  ? '本机模型逐镜抽帧并识别混音，覆盖全部 ' + samples.length + ' 镜。'
                  : '服务抽查前八镜首中尾和前30秒声音。') +
                '仍需人工审看。',
              ...problems.map((x) => '第 ' + x.shot + ' 镜 · 帧 ' + x.frame + ' · ' + x.detail),
            )
            if (retry && prior) {
              const guard = r.safeguard
              const latestAudit = r.audits.find((a) => a.job === audit.id)
              if (guard && latestAudit) {
                r.passed = verifiedRepair(guard, prior, latestAudit)
                if (!r.passed) {
                  r.rejected = j.media
                  Object.assign(e, guard.episode)
                  delete r.steps['final-' + e.id + '-retry']
                  if (q.episode === e.id) {
                    r.final = guard.media
                    r.sidecar = guard.sidecar
                    delete r.previous
                  }
                  r.decisions.push('复审未证实原问题解决或出现新问题。保留初版，尝试版只供查看。')
                } else r.decisions.push('复审已确认本次修改，仍需你决定是否采用。')
                r.trace.push({
                  action: 'verify_repair',
                  facts: JSON.stringify({
                    kind: guard.kind,
                    passed: r.passed,
                    original: guard.media,
                    attempt: j.media,
                  }),
                })
                delete r.safeguard
              }
              const index = e.shots.findIndex((s) => s.id === retry) + 1
              const remaining = problems.some((x) => x.shot === index)
              const first = prior.samples?.find((x) => x.shot === index)
              const latest = samples?.find((x) => x.shot === index)
              for (const check of first?.checks ?? []) {
                if (check.verdict !== '缺失') continue
                const now = latest?.checks?.find((x) => x.goal === check.goal)?.verdict
                const change =
                  '复核第 ' + index + ' 镜 · ' + check.goal + ' · 缺失 → ' + (now ?? '存疑')
                if (!r.decisions.includes(change)) r.decisions.push(change)
              }
              const same = prior.media === j.media
              r.decisions.push(
                same
                  ? '返工未改变媒体，停止重试。'
                  : remaining
                    ? '返工后仍有疑点，请核对两版。'
                    : '复审未再次报告该镜问题，请比较后决定。',
              )
            }
            if (
              q.rework &&
              (d.op === 'story' || d.op === 'screen') &&
              !r.repairs?.length &&
              !retry &&
              pass === 0
            ) {
              const first = r.audits.find((a) => a.job === audit.id)!
              const fix = repairByEvidence(p, e, first, q, get())
              if (fix) {
                const id = e.shots[fix.shot - 1].id
                r.safeguard = {
                  episode: structuredClone(e),
                  shot: id,
                  media: j.media!,
                  sidecar: j.sidecar,
                  kind: fix.kind,
                }
                r.repairs = [id]
                r.repairScene = fix.scene
                Object.assign(e, fix.replacement)
                r.decisions.push('第 ' + fix.shot + ' 镜 · ' + fix.reason)
                r.trace.push({
                  action: 'review_decision',
                  facts: JSON.stringify({ kind: fix.kind, shot: fix.shot, reason: fix.reason }),
                })
                if (q.episode === e.id) {
                  r.previous = j.media
                  delete r.final
                  delete r.sidecar
                }
                checkpoint()
                continue
              }
              const allowed = problems.filter((x) => {
                if (x.kind === 'mix' || x.kind === 'trim') return false
                const s = e.shots[x.shot - 1]
                if (
                  !s ||
                  s.locked ||
                  x.kind === 'verify' ||
                  ((s.blocking || s.cast.length > 1) && x.kind !== 'repeat')
                )
                  return false
                if (d.op === 'screen' && !selection(e, q).some((r) => r.shot.id === s.id))
                  return false
                if (x.kind === 'repeat') return true
                if (d.op === 'story') return true
                // Never replace imported footage or silently switch a generator on a review request.
                return get().jobs.some(
                  (j) =>
                    j.target === s.id &&
                    j.phase === 'ready' &&
                    j.media === s.media &&
                    ((q.picture === 'local' && j.method === 'animate') ||
                      (q.picture === 'wan' && j.method === 'generate' && s.frames <= 126)),
                )
              })
              if (allowed.length) {
                checkpoint()
                const stages =
                  local && q.picture === 'local' && !allowed.some((x) => x.kind === 'repeat')
                    ? allowed.flatMap((x) => {
                        const shot = e.shots[x.shot - 1]
                        const sample = samples?.find((item) => item.shot === x.shot)
                        const scene = stageFor(shot, get().jobs)
                        return sample && scene
                          ? [
                              {
                                shot: x.shot,
                                target: sample.criteria?.required ?? shot.action.slice(0, 350),
                                observed: sample.observed,
                                scene,
                              },
                            ]
                          : []
                      })
                    : []
                let problem: (typeof allowed)[number] | undefined
                if (stages.length) {
                  const { decision, patch } = await proposeScene(io, q.text, stages)
                  r.trace.push({ action: 'review_decision', facts: JSON.stringify(decision) })
                  r.decisions.push('导演判断 · ' + decision.reason)
                  if (patch) {
                    problem = allowed.find((x) => x.shot === decision.shot)
                    r.repairScene = patch.scene
                    r.decisions.push('第 ' + decision.shot + ' 镜 · ' + patch.change)
                  } else r.decisions.push('没有可执行的单项修正，保留原版，请人工复核。')
                } else {
                  // Never send an unconstrained correction back to a generator. A verified
                  // retry reuses only the shot's own goal, not free-form model instructions.
                  const eligible = allowed.filter((x) => {
                    if (x.kind === 'repeat') return true
                    if (q.picture !== 'wan' && q.picture !== 'custom') return false
                    const sample = samples?.find((item) => item.shot === x.shot)
                    const target = shotCriteria(p, e.shots[x.shot - 1]).required
                    return !!sample && permittedChanges(target, sample.observed).length === 1
                  })
                  if (!eligible.length) {
                    r.decisions.push('本次没有可验证的单项修正，保留候选，需人工复核。')
                    checkpoint()
                    break
                  }
                  const proposal = await chooseRepair(io, q.text, eligible)
                  r.trace.push({
                    action: 'review_decision',
                    facts: JSON.stringify(proposal.decision),
                  })
                  r.decisions.push('导演判断 · ' + proposal.decision.reason)
                  problem = proposal.problem
                }
                if (problem) {
                  const shot = e.shots[problem.shot - 1]
                  if (local)
                    r.safeguard = {
                      episode: structuredClone(e),
                      shot: shot.id,
                      media: j.media!,
                      sidecar: j.sidecar,
                      kind: problem.kind === 'repeat' ? 'repeat' : 'picture',
                    }
                  r.repairs = [shot.id]
                  if (problem.kind === 'repeat') {
                    shot.line = ''
                    shot.delay = 0
                    delete shot.speaker
                    delete shot.voice
                    delete shot.recording
                    delete shot.caption
                    delete shot.captionFrames
                    r.decisions.push(
                      '只去掉第 ' + problem.shot + ' 镜提前重复的对白与字幕。保留末句与全部画面。',
                    )
                  } else {
                    r.decisions.push('仅重拍第 ' + problem.shot + ' 镜，保留其他画面与声音。')
                    if (!r.repairScene) shot.prompt = shotCriteria(p, shot).required
                    delete shot.media
                    delete shot.take
                    if (q.picture === 'local') {
                      delete shot.reference
                      if (shot.note) delete shot.note.referenceVersion
                    }
                  }
                  if (q.episode === e.id) {
                    r.previous = j.media
                    delete r.final
                    delete r.sidecar
                  }
                  checkpoint()
                  continue
                }
              }
            }
          }
          checkpoint()
          break
        }
      },
    )
  }
  checkpoint()
  if (q.mode === 'plan') return
  await graph.run()
  r.timing = true
  r.rough = true
  if (q.mode === 'draft') return
  r.visual = true
}

// Rebind a directly requested title only. Reconstruct the old diff independently
// of the stored proposal and never install the stale project.
function reproposeTitle(
  state: StudioState,
  jobId: string,
  version?: (id: number) => unknown,
): StudioPlan {
  const parent = state.jobs.find((j) => j.method === 'produce' && j.id === jobId)
  if (
    !parent?.version ||
    !version ||
    parent.phase !== 'ready' ||
    parent.stop ||
    parent.adoptedVersion ||
    parent.base >= state.revision ||
    state.jobs.some((j) => j.method === 'dismiss' && j.target === jobId)
  )
    fault('只能重新提议未采用、未拒绝、已过期的单镜改名。')
  const old = parse(record, parent.output)
  const request = parse(brief, parent.recipe?.request)
  const d = old.plan
  const titles = [...request.text.matchAll(/[「“《"]([^」”》"]+)[」”》"]/gu)].map((x) => x[1])
  if (
    old.phase !== 'review' ||
    d?.op !== 'edit' ||
    d.field !== 'title' ||
    request.note ||
    (titles.length ? !titles.includes(d.value) : !request.text.includes(d.value)) ||
    (!request.titleOnly && !/镜名|标题|命名|改名/.test(request.text)) ||
    !old.candidate ||
    hash(old.candidate) !== old.digest ||
    request.episode !== parent.target
  )
    fault('只支持作者明确指定新镜名的单项候选。')
  const source = parseProject(version(parent.version), state.assets)
  if (hash(source) !== old.sourceHash) fault('原稿校验失败。')
  const original = source.episodes.find((x) => x.id === request.episode)
  if (!original) fault('原集已失效。')
  const before = target(original, request, d.shot)
  const { project, episode } = selected(state, request.episode)
  const current = target(episode, request, d.shot)
  if (before.id !== current.id) fault('原镜号对应的镜头已经变化。')
  if (current.title === d.value) fault('镜名已相同，无需重复。')
  if (current.title !== before.title) fault('镜名已被手动修改，请先比较。')
  before.title = d.value
  if (hash(source) !== old.digest) fault('候选含有镜名以外的改动。')
  const candidate = structuredClone(project)
  candidate.episodes.find((ep) => ep.id === episode.id)!.shots[d.shot - 1].title = d.value
  parseProject(candidate, state.assets)
  const q = brief.parse({
    episode: episode.id,
    focus: current.id,
    mode: 'plan',
    titleOnly: true,
    text: request.text,
  })
  const message =
    '重新提议第 ' + d.shot + ' 镜 · ' + current.title + ' → ' + d.value + '。仅修改镜名，待采用。'
  return {
    task: {
      target: episode.id,
      label: '重新提议镜名',
      provider: '本机',
      retryOf: jobId,
      signature: hash([jobId, state.revision, old.digest]),
      recipe: { brief: message, request: q },
      async run(io) {
        io.recheck()
        const output: Run = {
          message,
          phase: 'review',
          plan: d,
          episode: episode.id,
          targets: [episode.id],
          candidate,
          digest: hash(candidate),
          sourceHash: hash(project),
          decisions: [message],
          trace: [{ action: 'repropose', facts: jobId }],
          runs: [io.id],
          steps: {},
          timing: false,
          rough: false,
          visual: false,
        }
        return { output, detail: message }
      },
    },
  }
}

export function production(
  call: StudioInput,
  state: StudioState,
  plan: Planner,
  version?: (id: number) => unknown,
): ReturnType<Planner> {
  if (call.method === 'produce') {
    const input = z.strictObject({ repropose: id }).safeParse(call.args)
    if (input.success) return reproposeTitle(state, input.data.repropose, version)
  }
  if (call.method === 'dismiss' || call.method === 'adopt') {
    const decision = parse(feedback, call.args)
    const j = source(state, decision.job)
    if (call.method === 'dismiss')
      return {
        task: {
          target: j.id,
          provider: 'local',
          label: '保留原版',
          signature: hash(['dismiss', j.id, decision.reason]),
          recipe: { brief: decision.reason },
          run: async () => ({ detail: '已拒绝，原版不变。' }),
        },
      }
    const output = parse(record, j.output)
    const note = j.recipe?.request?.note
    if (note) {
      const { episode } = selected(state, j.target)
      const item = frameThreads(state, episode, deliveryRender(state, episode)).find(
        (x) => x.id === note,
      )
      if (
        !item ||
        item.closed ||
        item.frame === undefined ||
        (item.proof?.id ?? null) !== (output.noteProof ?? null) ||
        (item.decision?.id ?? null) !== (output.noteDecision ?? null)
      )
        fault('意见或复审记录已变化，请重新委托。')
    }
    if (
      j.phase !== 'ready' ||
      output.phase !== 'review' ||
      !output.candidate ||
      hash(schema.parse(output.candidate)) !== output.digest ||
      output.sourceHash !== hash(state.project)
    )
      fault('候选不可采用。')
    const saved = plan({ ...call, method: 'save', args: output.candidate }, state)
    if (!('project' in saved)) fault('无法提交候选。')
    return {
      ...saved,
      accepted: j.id,
      sources: [
        ...(saved.sources ?? []),
        ...[output.final, output.preview, output.sidecar].filter((x): x is string => !!x),
      ],
    }
  }
  const ref = resume.safeParse(call.args)
  const parent = ref.success ? source(state, ref.data.job) : undefined
  const handoff = roughFromSaved.safeParse(call.args)
  const q =
    parent && ref.success
      ? { ...parse(brief, parent.recipe?.request), mode: ref.data.mode }
      : handoff.success
        ? parse(brief, {
            ...handoff.data,
            mode: 'draft',
            text: handoff.data.picture === 'wan'
              ? '用已保存的分镜和本机 Wan 2.2 制作有声草片。'
              : handoff.data.picture === 'assets'
                ? '用已保存的分镜制作有声占位分镜。'
                : '用已保存的分镜制作本机有声草片。',
          })
        : parse(brief, call.args)
  if (q.existingDraft && (q.mode !== 'draft' || (!handoff.success && !parent)))
    fault('已保存分镜的这项委托只支持本机有声草片。')
  if (
    (q.picture === 'custom') !== !!q.custom ||
    (q.art && q.picture !== 'custom' && q.picture !== 'wan')
  )
    fault('请核对视频和参考图服务。')
  if (
    q.boards &&
    (q.picture !== 'wan' ||
      q.art ||
      q.boards.some(
        (id) =>
          !state.assets.some(
            (a) => a.id === id && a.kind === 'image' && !a.internal && a.origin === '本机导入',
          ),
      ))
  )
    fault('请重新选择已导入的逐镜首帧。')
  const { project: base, episode } = selected(state, q.episode)
  const fixedRough = q.existingDraft && q.picture !== 'local'
  if (q.existingDraft) {
    const issue = roughDraftIssue(episode, q.picture === 'wan' ? 'wan' : undefined)
    if (issue) fault(issue)
    if (q.picture === 'wan' && !state.services?.generation)
      fault('本机 Wan 2.2 当前未就绪，请检查生成服务。')
  }
  if (fixedRough && episode.shots.some((s) =>
    s.line && !s.voice && base.cast.some((c) => c.id === s.speaker && c.voice.startsWith('qwen:')),
  ))
    fault('本次草片仅使用系统语音。请先为对应台词选择系统声音或关联录音。')
  selection(episode, q)
  if (q.titleOnly && (q.work || q.boards || q.source || q.rework))
    fault('仅改镜名不能同时委托制作。')
  const item = q.note
    ? frameThreads(state, episode, deliveryRender(state, episode)).find((x) => x.id === q.note)
    : undefined
  if (q.note) {
    const focus = q.work?.length === 1 ? q.work[0].shot : q.focus
    if (
      !item ||
      item.closed ||
      item.frame === undefined ||
      !focus ||
      item.shot !== focus ||
      q.rework ||
      q.source ||
      q.boards ||
      q.from !== undefined ||
      !episode.shots.some((s) => s.id === focus && !s.locked)
    )
      fault('原意见已失效、镜头已锁定或不在本次范围。请重新定位。')
  }
  if (q.extended && (!q.rework || q.review !== 'local' || q.work))
    fault('扩展返工需在本机审片范围内另行批准。')
  if (q.work) {
    if (
      q.focus ||
      q.from !== undefined ||
      q.source ||
      q.boards ||
      q.art ||
      q.foley ||
      q.rework ||
      (q.review && q.review !== 'local') ||
      !['local', 'wan'].includes(q.picture) ||
      q.mode !== 'auto' ||
      q.work.length > q.limit ||
      new Set(q.work.map((x) => x.shot)).size !== q.work.length
    )
      fault('补制范围、制作方式或镜数无效，请重新选择。')
    for (const item of q.work) {
      const s = episode.shots.find((s) => s.id === item.shot)
      if (!s || s.locked || (!item.voice && !item.picture) || (item.voice && !s.line.trim()))
        fault('补制目标失效、已锁定或没有对应台词。')
      if (item.picture && q.picture === 'wan' && s.frames > 126)
        fault('Wan 片长不足，请先拆分长镜头。')
      if (item.picture && q.picture === 'local' && s.frames > 750)
        fault('绘本单镜最长30秒。请先拆分。')
    }
  }
  if (
    (q.picture === 'assets' || q.boards) &&
    state.jobs.some((j) => j.method === 'import' && activeJob(j))
  )
    fault('请等待本次素材全部导入后再委托。')
  const vision = q.review === 'local' ? localVision() : undefined
  if (q.review === 'local' && !vision) fault('本机视听审片配置不可用，请检查模型。')
  const explicit = fixedRough || q.work?.every(
    (item) =>
      !item.picture ||
      q.picture === 'wan' ||
      canDrawWithoutModel(base, episode.shots.find((s) => s.id === item.shot)!, state.jobs),
  )
  if (!state.services?.model && (!explicit || q.storyReview))
    fault('请先连接本机直连模型，或先为待制镜头选定本机样张。')
  if (state.jobs.some((j) => j.method === 'produce' && activeJob(j)))
    fault('已有制作任务，请先暂停或等待。')
  const prior = parent?.output ? parse(record, parent.output) : undefined
  if (vision && prior && (prior.vision ?? 'Qwen3-VL-4B-Instruct-4bit') !== vision)
    fault('本机审片模型已变化，请重新委托。')
  if (
    prior &&
    (prior.noteProof !== item?.proof?.id ||
      prior.noteDecision !== item?.decision?.id ||
      prior.phase === 'question' ||
      prior.sourceHash !== hash(base) ||
      prior.episode !== q.episode ||
      prior.visual)
  )
    fault('此版本不能续做。')
  return {
    task: {
      target: q.episode,
      provider: explicit ? '本机清单' : 'Pi',
      resource: 'local-accelerator',
      label: '导演 · ' + episode.name,
      signature: hash([state.revision, q, ...(vision ? [vision] : [])]),
      recipe: { brief: q.text, request: q },
      retryOf: parent?.id,
      async run(io) {
        const r: Run = prior ?? {
          message: '读取作品',
          trace: [],
          decisions: [],
          phase: 'working',
          episode: q.episode,
          targets: [q.episode],
          runs: [],
          steps: {},
          timing: false,
          rough: false,
          visual: false,
          sourceHash: hash(base),
          noteProof: item?.proof?.id,
          noteDecision: item?.decision?.id,
        }
        if (vision && localVision() !== vision) fault('本机审片模型已变化，请重新委托。')
        r.vision = vision
        r.runs.push(io.id)
        r.phase = 'working'
        io.progress(2, '导演正在读取剪辑与素材')
        const p = r.candidate ? parseProject(r.candidate, state.assets) : structuredClone(base)
        if (r.candidate) {
          if (hash(p) !== r.digest) fault('恢复点与草稿不一致。')
          r.candidate = p
        }
        const e = p.episodes.find((e) => e.id === q.episode)!
        const d: Decision = r.plan ?? (q.existingDraft
          ? {
              op: 'story',
              episodes: 1,
              shots: e.shots.length,
              style: fixedRough ? p.style.slice(0, 200) || '分镜草片' : p.style || '本机绘本',
              score: 'none',
              speech: true,
            }
          : q.work ? { op: 'work', items: q.work } : await decide(io, p, e, state, q, r))
        if (
          q.note &&
          !['answer', 'work', 'edit', 'batch', 'retake', 'mix', 'binding'].includes(d.op)
        )
          fault('逐帧意见仅允许修改已绑定的镜头。')
        r.plan = d
        if (d.op === 'answer') {
          r.message = d.message
          r.phase = 'question'
          return { output: r, detail: d.message }
        }
        if (!r.candidate) {
          if ((q.focus || q.from !== undefined) && ['story', 'assemble'].includes(d.op))
            fault('新建分镜需选择整集。')
          if (q.existingDraft) {
            if (fixedRough) {
              r.decisions.push(q.picture === 'wan'
                ? '使用已保存的分镜，以本机 Wan 2.2 视频和系统语音制作草片。'
                : '使用已保存的分镜，以占位分镜卡和系统语音制作草片。')
            } else {
              for (const s of e.shots) if (!s.line && !s.voice) s.line = s.action
              r.decisions.push('使用已保存的分镜制作草片，旁白和画面仅加入候选。')
            }
          } else if (d.op === 'story') {
            const episodes = await adapt(io, p, e, q, d)
            r.targets = episodes.map((ep) => ep.id)
            if (q.boards) {
              const frames = q.boards
              const shots = episodes.flatMap((ep) => ep.shots)
              if (shots.length !== frames.length) fault('首帧数量必须和分镜数量一致。')
              shots.forEach((s, i) => {
                s.reference = s.media = frames[i]
                if (s.note) s.note.referenceVersion = frames[i]
                r.decisions.push(
                  '第 ' +
                    (i + 1) +
                    ' 镜首帧 · ' +
                    state.assets.find((a) => a.id === frames[i])!.name,
                )
              })
            }
            r.decisions.push(
              episodes.length +
                ' 集 · ' +
                episodes.reduce((n, ep) => n + ep.shots.length, 0) +
                ' 镜 · ' +
                p.style,
            )
          } else if (d.op === 'assemble') {
            assemble(state, e, d, p, q)
            r.decisions.push(
              '按选定次序组装 ' +
                e.shots.length +
                ' 段，每段去掉片头 ' +
                d.trim +
                ' 帧，不重新生成。',
            )
          } else edit(p, e, q, d, r, state)
          if (!q.existingDraft && d.op !== 'screen' && d.op !== 'work' && hash(p) === hash(base))
            fault('建议与当前工程相同，没有可应用的修改。')
          parseProject(p, state.assets)
          r.candidate = p
          r.digest = hash(schema.parse(p))
        }
        if (q.storyReview && ['story', 'screen', 'script', 'batch', 'edit'].includes(d.op)) {
          r.plots ??= []
          for (const target of r.targets) {
            const ep = p.episodes.find((x) => x.id === target)!
            if (!ep.shots.length || r.plots.some((x) => x.episode === target)) continue
            if (!ep.beats?.length && !ep.script.trim() && !p.idea.trim()) continue
            const inspect = auditStory(p, ep)
            const done = io.read!().jobs.find(
              (x) =>
                x.method === 'storyAudit' &&
                x.parent &&
                r.runs.includes(x.parent) &&
                x.phase === 'ready' &&
                x.signature === inspect.signature,
            )
            const report = parse(
              plotReport,
              (done ?? (await io.step!('storyAudit', inspect))).output,
            )
            r.plots.push(report)
            r.decisions.push(plotSummary(report))
            io.checkpoint!(r)
          }
        }
        r.message = r.decisions[0] || '检查当前版本'
        io.checkpoint!(r)
        if (
          (d.op === 'binding' && d.use === 'reference') ||
          (d.op === 'batch' &&
            d.edits.some((x) =>
              ['action', 'movement', 'title', 'framing', 'start', 'end'].includes(x.field),
            )) ||
          d.op === 'script' ||
          d.op === 'setting' ||
          (d.op === 'edit' &&
            ['action', 'movement', 'title', 'framing', 'start', 'end'].includes(d.field))
        ) {
          r.phase = 'review'
          r.message = '文字候选待确认。现有镜头媒体未重新制作。'
          return { output: r, detail: r.message }
        }
        if (q.mode === 'plan') {
          await execute(io, q, r, plan, call.link)
          r.phase = 'proposal'
          return { output: r, detail: '提案待确认。原版未修改。' }
        }
        await execute(io, q, r, plan, call.link)
        io.recheck()
        r.phase = 'review'
        r.digest = hash(schema.parse(p))
        const latestAudits = r.audits?.filter(
          (a, i, list) => !list.slice(i + 1).some((b) => b.episode === a.episode),
        )
        const pending = latestAudits?.reduce(
          (n, a) =>
            n +
            (r.passed === false && a.pass === 2
              ? (r.audits?.find((x) => x.episode === a.episode && x.pass === 1)?.problems.length ??
                0)
              : a.problems.length),
          0,
        )
        const roughReady = fixedRough
          ? q.picture === 'wan'
            ? 'Wan 有声草片已就绪，待你审看。'
            : '有声占位分镜已就绪，待你审看。'
          : '草片就绪。可以采用当前编排或继续制作。'
        r.message = r.final
          ? pending
            ? '候选成片已解码，模型仍有 ' + pending + ' 项疑点，请先核对。'
            : '候选成片已解码，待你审看。'
          : d.op === 'work'
            ? '所选镜头待采用，整集未合成。'
            : roughReady
        if (r.passed === false) r.message = '未能证实返工有效，候选保留返工前版本，请人工复核。'
        return { output: r, detail: r.message, media: r.final ?? r.preview, sidecar: r.sidecar }
      },
    },
  }
}
