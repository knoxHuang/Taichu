import { inputLimit } from '../shared/capabilities.ts'
import { publicationSessions } from './publications.ts'
import { authorized } from '../shared/actions.ts'
import { mountView, request } from '../shared/client.ts'
import {
  fail,
  viewKey,
  codeOf,
  errors,
  type Snapshot,
  type ExtensionRequest,
} from '../shared/protocol.ts'
import type { DesktopAction, Desktop } from './bridge.ts'

export function extensionBridge(emit: () => void) {
  const mounts = new Map<string, { instance: string; close: () => void; mountKey?: string }>()
  function releaseView() {
    for (const view of mounts.values()) view.close()
    mounts.clear()
  }
  const sessions = publicationSessions(emit)
  async function dispatch(
    snapshot: Snapshot,
    data: DesktopAction,
    current: () => Snapshot | undefined,
    temporary: boolean,
    confirmResult: (title: string, input: string) => Promise<boolean>,
  ): ReturnType<Desktop['extension']> {
    if (data?.workspaceId !== snapshot.workspaceId) return { error: errors.DENIED }
    const { directory, workspaceId } = snapshot
    const send = (message: ExtensionRequest) =>
      request(directory, message, { cached: snapshot, summary: true })
    const { op } = data
    const provider =
      'generation' in data
        ? snapshot.extensions?.find((p) => p.generation === data.generation)
        : undefined
    const { publish, reconcile, checkCancel } = sessions.bind(
      snapshot,
      provider,
      current,
      confirmResult,
    )
    try {
      if (op === 'refreshSkills') {
        await send({ op, workspaceId })
        return {}
      }
      if (op === 'viewAck') {
        const { command, generation, target, value, edit, outcome, reading } = data
        const mount = mounts.get(viewKey(generation, target))
        if (
          typeof reading !== 'string' ||
          !outcome ||
          edit === undefined ||
          !mount?.mountKey ||
          mount.instance !== target ||
          !snapshot.revocations?.some(
            (r) =>
              r.command === command &&
              r.generation === generation &&
              r.target === target &&
              !r.verified,
          )
        )
          fail('DENIED')
        await send({
          op,
          workspaceId,
          command,
          generation,
          target,
          value,
          edit,
          outcome,
          reading,
          mountKey: mount.mountKey,
        })
        return {}
      }
      if (op === 'undone') {
        if (!data.sourceCommand) fail('DENIED')
        const { command, generation, target, revision, value } = data
        await send({
          op,
          workspaceId,
          sourceCommand: data.sourceCommand,
          command,
          generation,
          target,
          revision,
          value,
        })
        return {}
      }
      if (op === 'resolve') return await reconcile(data.command)
      if (op === 'readResult') {
        const { body } = await send({ op, workspaceId, id: data.target })
        if (!current()) fail('CHANGED')
        return { body }
      }
      if (op === 'suggest' || (op === 'run' && 'input' in data)) {
        const { action, command, generation, target, revision, input } = data
        const p = provider
        if (
          temporary ||
          !p?.ready ||
          p.kind !== 'record' ||
          p.action !== action ||
          target !== workspaceId ||
          typeof input !== 'string' ||
          revision !== snapshot.revision
        )
          fail('DENIED')
        if (input.length > inputLimit) fail('INPUT_LIMIT')
        const intent = { action, command, generation, workspaceId, revision, target, input }
        if (op === 'suggest') {
          const { suggestion } = await send({ op, intent, goal: data.goal })
          if (!current()) fail('CHANGED')
          return { suggestion }
        }
        return await publish(intent)
      }
      if (
        op === 'propose' ||
        op === 'feedback' ||
        op === 'revise' ||
        op === 'remember' ||
        op === 'forget' ||
        op === 'dismiss'
      ) {
        const { command } = data
        const r = await send(
          op === 'propose'
            ? {
                op,
                workspaceId,
                command,
                target: data.target,
                generation: data.generation,
                revision: data.revision,
                text: data.text,
                current: data.value,
                edit: data.edit,
              }
            : op === 'revise' || op === 'feedback'
              ? { op, workspaceId, command, value: data.value }
              : { op, workspaceId, command },
        )
        if (!current()) fail('CHANGED')
        return { tool: r.tool, explanation: r.explanation }
      }
      if (op === 'mount') {
        const mountId = viewKey(data.generation, data.target)
        const mounted = await mountView(
          directory,
          workspaceId,
          data.generation,
          data.target,
          () => {
            if (mounts.get(mountId)?.instance === data.target) mounts.delete(mountId)
          },
        )
        if (!current()?.extensions?.some((p) => p.generation === data.generation)) {
          mounted.close()
          fail('CHANGED')
        }
        mounts.get(mountId)?.close()
        mounts.set(mountId, {
          instance: data.target,
          close: mounted.close,
          mountKey: mounted.mountKey,
        })
      } else if (op === 'unmount') {
        const mountId = viewKey(data.generation, data.target)
        const view = mounts.get(mountId)
        if (view?.instance === data.target) {
          mounts.delete(mountId)
          view.close()
        }
      } else if (op === 'enable' || op === 'disable') {
        await send({
          op: 'toggle',
          workspaceId,
          generation: data.generation,
          enable: op === 'enable',
        })
      } else if (op === 'cancel') {
        checkCancel(data.command, data.generation)
        await send({
          op,
          workspaceId,
          generation: data.generation,
          command: data.command,
        })
      } else if (op === 'run' || op === 'confirm' || op === 'reuse') {
        if ('input' in data || provider?.kind !== 'canvas') fail('DENIED')
        const { op: _, ...intent } = data
        const result = await authorized(
          directory,
          intent,
          op === 'run' ? 'authorize' : op,
          snapshot,
        )
        if (!current()) fail('CHANGED')
        if (
          result.draw &&
          !current()?.extensions?.some((p) => p.ready && p.generation === data.generation)
        )
          fail('DISABLED')
        return { artifact: result.artifact, draw: result.draw }
      } else fail('DENIED')
      return {}
    } catch (e) {
      return { error: errors[codeOf(e)] }
    }
  }
  return { release: releaseView, dispatch, publications: sessions.publications }
}
