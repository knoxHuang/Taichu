import fs from 'node:fs'
import type { Side, Scene } from '../../../shared/gamepack.ts'
import type { StudioPack } from 'taichu/studio'
import { z } from 'zod'

const side = z.enum(['West', 'East'] satisfies Side[])
const speed = z.number().int().min(300).max(540)
const scene = z.strictObject({ title: z.literal('双弹板'), West: speed, East: speed })
const change = z.strictObject({ side, speed })
const goal = z.strictObject({ side, text: z.string().trim().min(1).max(120) })

export default {
  title: (p) => scene.parse(p).title,
  parse: (p) => scene.parse(p),
  plan({ method, args }, state) {
    if (method === 'save' && state.revision === 0) return { project: scene.parse(args) }
    const p: Scene = scene.parse(state.project)
    if (method === 'snapshotPads' || method === 'reportPads') {
      const name = method + '.json'
      const peaks = (launch: number) => {
        let y = 0,
          peak = 0
        for (let i = 0; i < 80; i++) {
          launch -= 16
          y = Math.max(0, y + launch / 60)
          peak = Math.max(peak, y)
        }
        return +peak.toFixed(2)
      }
      const result =
        method === 'snapshotPads'
          ? { format: 1, scene: p }
          : { format: 1, unit: 'px', peak: { West: peaks(p.West), East: peaks(p.East) } }
      return {
        task: {
          signature: JSON.stringify(result),
          label: name,
          target: 'Arena',
          provider: 'local',
          async run(io) {
            const path = io.dir + '/' + name
            fs.writeFileSync(path, JSON.stringify(result), { flag: 'wx' })
            io.recheck()
            return {
              media: await io.put(path, { kind: 'data', name, ext: 'json', origin: 'Arena' }),
            }
          },
        },
      }
    }
    if (method === 'adoptPad') {
      const a = z.strictObject({ job: z.string(), side }).parse(args)
      const j = state.jobs.find((v) => v.id === a.job && v.phase === 'ready')
      if (!j || j.method !== 'playtest' || j.base !== state.revision || j.target !== a.side)
        throw Error('CHANGED')
      const c = change.parse(j.output)
      if (c.side !== a.side) throw Error('CHANGED')
      return { project: { ...p, [a.side]: c.speed }, accepted: j.id }
    }
    if (method !== 'playtest') throw Error('ACTION_INPUT')
    const a = goal.parse(args)
    return {
      task: {
        target: a.side,
        label: '试玩',
        provider: 'local',
        signature: JSON.stringify([state.revision, a]),
        async run(io) {
          if (!io.consult) throw Error('NO_CONSULT')
          let output: z.infer<typeof change> | undefined
          io.progress(10, '等候建议')
          await io.consult(
            '仅为所选弹板提议一次用户指定的初速度，单位 px/s。调用 gamepack_try 后停止。不得保存。',
            JSON.stringify({ selected: a.side, before: p[a.side], goal: a.text }),
            (define) => [
              define(
                'gamepack_try',
                '计算当前实例的候选初速度',
                'compute',
                z.strictObject({ speed }),
                ({ speed }) => {
                  if (output) throw Error('DENIED')
                  output = { side: a.side, speed }
                  return { ...output, before: p[a.side] }
                },
              ),
            ],
          )
          io.recheck()
          if (!output) throw Error('NO_PROPOSAL')
          return { output }
        },
      },
    }
  },
  tools(read, define) {
    const current = () => scene.parse(read().project)
    return [
      define(
        'gamepack_pad',
        '读取双弹板实例的初速度，West 为左，East 为右，单位 px/s',
        'read',
        z.strictObject({ side }),
        ({ side }) => ({ side, speed: current()[side] }),
      ),
    ]
  },
} satisfies StudioPack
