import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type {
  StudioCreationNext,
  StudioCreationProgress,
  ChatRequest,
  EditorBridge,
  RecordIntent,
  Snapshot,
  UsageListener,
} from '../../shared/protocol.ts'
import type { StudioProvider, StudioState } from '../../shared/studio.ts'
import { fail } from '../../shared/protocol.ts'
import { plainMessage } from '../../shared/chatContext.ts'
import { askPi, type SteeringPort } from '../agent/pi/rpc.ts'
import { askModel } from '../agent/text.ts'
import { operation } from '../defineOperation.ts'
import { operationTrace, scopedTools } from '../toolCatalog.ts'
import { chatSystem } from '../chatPrompt.ts'
import type { StudioCreation } from '../pack.ts'

type Candidate = {
  provider: StudioProvider
  projectId?: string
  name: string
  description: string
  reason?: string
  confirmBrief?: true
  prepare(
    text: string,
    previous: string | undefined,
    signal: AbortSignal,
  ): Promise<StudioCreation>
}
export type DiscoveryHost = {
  catalog(snapshot: Snapshot): Candidate[]
  save(intent: RecordIntent, check: () => void, projectId?: string): Promise<StudioState | undefined>
}

// Selection never supplies the brief. Some models copy the user's text into source.
const source = z.strictObject({ source: z.string().max(4000).optional() })
const policy = [
  '你是创作工作台。只在用户明确要求实际动手时调用合适的工具一次。',
  '工具只根据本轮用户原文处理，调用可传 {} 或 {"source":"user"}。',
  '操作类型明确时调用该动作，由它检查和追问缺项。类型不明时只澄清目标。',
  '讨论、否定或没有合适操作时用文字回答。收到回执后停止调用。不能把创意或等待确认说成已保存。',
].join('\n')

const proposalPrefix = 'TAICHU_ACTION '
const selection = z.strictObject({ action: z.string().max(100) })

function proposalStream(append: (text: string) => void) {
  let prefix = ''
  let ordinary = false
  return {
    get ordinary() { return ordinary },
    append(delta: string) {
      if (ordinary) return append(delta)
      prefix += delta
      if (proposalPrefix.startsWith(prefix.trimStart())) return
      if (prefix.trimStart().startsWith(proposalPrefix)) {
        // A proposal becomes visible only through the host's confirmation or result.
        prefix = proposalPrefix
        return
      }
      ordinary = true
      append(prefix)
    },
  }
}

type Question = { parent: string; scope: string; text: string; owner?: string; expires: number }
type Decision = {
  reply: string
  createdStudio?: Pick<StudioProvider, 'id' | 'generation'> & { projectId?: string }
  studioNext?: StudioCreationNext
  question?: Question
}

export function studioDiscovery(host: DiscoveryHost | undefined, snapshot: () => Snapshot) {
  const questions = new Map<string, Question>()
  function remember(thread: string, question: Question) {
    for (const [id, old] of questions) if (old.expires < Date.now()) questions.delete(id)
    if (questions.size >= 64) questions.delete(questions.keys().next().value!)
    questions.set(thread, question)
  }
  function scope(s: Snapshot, x: ChatRequest) {
    return JSON.stringify([
      s.workspaceId,
      s.epoch,
      s.modelGeneration,
      s.revision,
      s.catalogRevision,
      s.library?.version,
      x.approvalVersion,
      x.approval,
      s.studios?.map((p) => [p.id, p.generation, p.ready, p.saved, p.projects]),
    ])
  }
  async function run(
    s: Snapshot,
    x: ChatRequest,
    message: string,
    view: EditorBridge,
    signal: AbortSignal,
    onUsage: UsageListener,
    onText: (text: string) => void,
    steer?: SteeringPort,
    onCreationProgress?: (progress: StudioCreationProgress) => void,
  ): Promise<Decision | { unavailable: string } | undefined> {
    const pending = questions.get(x.thread)
    questions.delete(x.thread)
    if (
      !host ||
      !x.discover ||
      !x.approvalVersion ||
      x.approval === 'chat' ||
      !plainMessage(x) ||
      x.editor ||
      x.canvases?.length ||
      s.library?.hidden.includes('home')
    )
      return

    const key = scope(s, x)
    const prior =
      pending?.parent === x.parent && pending.scope === key && pending.expires >= Date.now()
        ? pending
        : undefined
    const text = x.text
    if (prior && /^(取消|算了|不用了|停止)[。！!]*$/u.test(text.trim()))
      return { reply: '已取消新建请求。' }
    const all = host.catalog(s)
    if (!all.length) return
    const available = all.filter((c) => !c.reason)
    const reasons = all
      .filter((c) => c.reason)
      .map((c) => c.provider.title + '（' + c.reason + '）')
    const unavailable = reasons.length ? '当前无法新建：' + reasons.join('、') + '。' : ''
    if (!available.length && s.nativeTools) return { unavailable }

    function check() {
      if (signal.aborted) fail('CANCELLED')
      if (scope(snapshot(), x) !== key) fail('CHANGED')
    }
    const question = (reply: string, owner?: string): Decision => ({
      reply,
      question: { parent: x.id, scope: key, text, owner, expires: Date.now() + 300000 },
    })
    let result: Decision | undefined
    let callId: string | undefined
    let actionError: unknown
    const actions = available.map(({ provider, projectId, name, description, confirmBrief, prepare }) =>
      operation(name, description, 'external', source, async () => {
        const followUp = prior && (!prior.owner || prior.owner === provider.id) ? prior : undefined
        if (confirmBrief) {
          const answer = await view({
            phase: 'creationBrief',
            target: x.workspaceId,
            title: provider.title,
            text,
            previous: followUp?.text,
          }, signal)
          check()
          if (!('approved' in answer) || answer.approved !== true) {
            result = {
              reply: '未确认需求，已取消新建请求。',
              question: 'editBrief' in answer && followUp ? { ...followUp, parent: x.id } : undefined,
            }
            return { status: 'declined' }
          }
          onCreationProgress?.('preparing')
        }
        const prepared = await prepare(text, followUp?.text, signal)
        check()
        if ('question' in prepared) {
          if (!prepared.question.trim() || prepared.question.length > 500) fail('BAD_OUTPUT')
          result = question(prepared.question, provider.id)
          return { question: prepared.question }
        }
        if (!prepared.summary.trim() || prepared.summary.length > 2400) fail('BAD_OUTPUT')
        const command = randomUUID()
        const intent: RecordIntent = {
          command,
          generation: provider.generation,
          workspaceId: s.workspaceId,
          target: s.workspaceId,
          action: provider.action,
          revision: s.revision,
          input: JSON.stringify({
            command,
            method: 'save',
            base: 0,
            projectId,
            epoch: s.epoch,
            args: prepared.project,
          }),
        }
        const trace = (phase: string) => operationTrace.publish({ command, callId, name, phase })
        trace('proposed')
        const answer = await view(
          {
            phase: 'create',
            target: x.workspaceId,
            summary: provider.title + '\n' + prepared.summary,
            confirmedBrief: confirmBrief,
          },
          signal,
        )
        if (signal.aborted) fail('CANCELLED')
        if (!('approved' in answer) || answer.approved !== true) {
          trace('declined')
          result = {
            reply: '未确认保存，工程未创建。',
            question: 'editBrief' in answer && followUp ? { ...followUp, parent: x.id } : undefined,
          }
          return { status: 'declined' }
        }
        check()
        trace('confirmed')
        if (confirmBrief) onCreationProgress?.('saving')
        const saved = await host.save(intent, check, projectId)
        if (saved?.revision !== 1 || !isDeepStrictEqual(saved.project, prepared.project))
          fail('BAD_OUTPUT')
        trace('saved')
        result = {
          reply: '已创建并保存' + provider.title + '工程。\n\n' + prepared.summary,
          createdStudio: { id: provider.id, generation: provider.generation, projectId },
          studioNext: prepared.next && { ...prepared.next, base: saved.revision },
        }
        return { status: 'saved', revision: saved.revision, summary: prepared.summary }
      }),
    )
    if (available.length > 1)
      actions.push(
        operation(
          'ask_goal',
          '用户要求新建但作品类型不明确时，询问作品类型。',
          'read',
          source,
          () => {
            result = question(
              '你想创建哪种工程？当前可新建' +
                available.map((c) => c.provider.title).join('、') +
                '。',
            )
            return { question: result.reply }
          },
        ),
      )
    if (unavailable)
      actions.push(
        operation(
          'explain_unavailable',
          '仅在用户要求以下不可用的动作时说明原因。' + unavailable,
          'read',
          source,
          () => {
            result = { reply: unavailable + '本轮未修改工程。可以继续讨论创意。' }
            return { status: 'unavailable', reason: unavailable }
          },
        ),
      )
    const tools = scopedTools(actions, signal, () => {
      if (!result?.createdStudio) check()
    })
    const prompt = prior
      ? message + '\n\n待补充的新建要求（以当前用户消息为准）：' + JSON.stringify(prior.text)
      : message
    if (!s.nativeTools) {
      const stream = proposalStream(onText)
      const port: SteeringPort = {}
      let redirected = false
      if (steer) {
        steer.submit = (message, begin, append) => {
          if (!stream.ordinary || !port.submit) return false
          redirected = port.submit(message, begin, proposalStream(append).append)
          return redirected
        }
      }
      const raw = await askModel(prompt, signal, {
        kind: 'chat',
        system: [
          chatSystem(s.agent!),
          '下列是当前工作区已审核的创作入口。根据用户最新要求判断是否需要提案，入口由内容和目的决定，任何语言、引号或句式都可以。',
          '当用户明确要求产出符合入口说明的内容，或回答待处理的创建追问时，可选择入口提出待确认的方案。只聊天、咨询、评价例句或明确不建工程时，直接按平常方式回答。',
          '选择入口时只输出 ' + proposalPrefix + '{"action":"入口名"}，JSON 对象内可以有空白。不得补参数或宣称已执行。其余情况直接回复正文。',
          ...actions.map(({ spec }) => spec.name + '：' + spec.description),
        ].join('\n'),
        onText: stream.append,
        onUsage,
        steer: port,
      }).finally(() => { if (steer) delete steer.submit })
      if (!raw.trimStart().startsWith(proposalPrefix)) return { reply: raw }
      if (redirected) return { reply: '请在下一条消息单独提交新建要求，以便核对。' }
      check()
      let action: string
      try {
        action = selection.parse(JSON.parse(raw.trimStart().slice(proposalPrefix.length))).action
      } catch {
        return { reply: '未能核对新建提案。本轮未保存工程。可从左侧打开对应能力手工创建。' }
      }
      if (!actions.some(({ spec }) => spec.name === action))
        return { reply: '当前没有匹配的新建入口。可从左侧打开对应能力手工创建。' }
      callId = randomUUID()
      try {
        await tools.invoke(callId, action, {})
      } catch (error) {
        const detail = error instanceof Error ? error.message : ''
        if (detail.startsWith('STUDIO:') && !result?.createdStudio)
          return { reply: detail.slice(7, 380) + ' 本轮未保存工程。' }
        throw error
      }
      return result
    }
    let answer: string
    try {
      answer = await askPi(prompt, signal, {
        kind: 'tools',
        system: policy + (unavailable ? '\n' + unavailable : ''),
        onUsage,
        excludeToolTime: (name) => available.some((item) => item.name === name && !!item.confirmBrief),
        tools: {
          specs: tools.specs,
          async invoke(id, name, args) {
            if (callId) return JSON.stringify({ status: 'turn_already_handled' })
            callId = id
            try {
              return await tools.invoke(id, name, args)
            } catch (error) {
              actionError = error
              throw error
            }
          },
        },
      })
    } catch (error) {
      // A completed review result remains authoritative even if the final model request fails.
      if (result) return result
      const detail = actionError instanceof Error ? actionError.message : ''
      if (detail.startsWith('STUDIO:'))
        return { reply: detail.slice(7, 380) + ' 本轮未保存工程。' }
      throw actionError ?? error
    }
    if (!result?.createdStudio) check()
    return result ?? { reply: answer }
  }
  return { run, remember, forget: (thread: string) => questions.delete(thread) }
}
