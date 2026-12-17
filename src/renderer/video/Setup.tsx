import { Boards } from './Preparation.tsx'
import { Plus, X } from 'lucide-react'
import { uid, voiceOptions, palettes } from '../../shared/video.ts'
import { Field, FileChoice, Text } from './Fields.tsx'
import { Thumb } from './Monitor.tsx'
import { type Studio } from './useStudio.ts'

export function Setup({ studio }: { studio: Studio }) {
  const { p, state, edit } = studio
  if (!p || !state) return null
  const related = (id: string) =>
    p.episodes.flatMap((e) =>
      e.shots
        .filter((s) => s.location === id || s.cast.includes(id) || s.speaker === id)
        .map((s) => e.name + ' / ' + s.title),
    )
  return (
    <div className="vp-form">
      <div className="vp-toolbar">
        <h2>角色与场景</h2>
        <div className="grow" />
        <button
          className="outline"
          onClick={() =>
            edit((d) =>
              d.cast.push({
                id: uid(),
                name: '角色 ' + (d.cast.length + 1),
                voice: voiceOptions[d.cast.length % 2]![0],
                look: '',
              }),
            )
          }
        >
          <Plus />
          角色
        </button>
        <button
          className="outline"
          onClick={() =>
            edit((d) =>
              d.locations.push({
                id: uid(),
                name: '场景 ' + (d.locations.length + 1),
                description: '',
              }),
            )
          }
        >
          <Plus />
          场景
        </button>
      </div>
      <Text
        title="统一风格"
        value={p.style}
        onChange={(value) =>
          edit((d) => {
            d.style = value
          })
        }
        placeholder="色彩、年代、光线和画面限制"
        rows={2}
      />
      {p.palette && (
        <p>
          已选绘本色调 · {palettes[p.palette]}{' '}
          <button
            onClick={() =>
              edit((doc) => {
                delete doc.palette
              })
            }
          >
            恢复原色
          </button>
        </p>
      )}
      <p>设定跨集共享。修改只会标记需要复核的镜头，不会覆盖已经采用的画面。</p>
      <div className="vp-gallery">
        {[...p.cast, ...p.locations].map((obj) => {
          const refs = related(obj.id)
          const role = 'look' in obj
          function update(change: Record<string, string | undefined>) {
            edit((doc) =>
              Object.assign([...doc.cast, ...doc.locations].find((c) => c.id === obj.id)!, change),
            )
          }
          return (
            <div className="vp-card" key={obj.id}>
              <div className="vp-toolbar">
                <b>{role ? '角色' : '场景'}</b>
                <div className="grow" />
                <button
                  disabled={!!refs.length}
                  title={refs.length ? '先移除相关镜头中的引用' : '删除设定'}
                  onClick={() =>
                    edit((d) => {
                      d.cast = d.cast.filter((c) => c.id !== obj.id)
                      d.locations = d.locations.filter((c) => c.id !== obj.id)
                    })
                  }
                >
                  <X />
                </button>
              </div>
              <div className="vp-pair">
                <div className="vp-reference">
                  <Thumb file={state.assets.find((a) => a.id === obj.reference)} studio={studio} />
                </div>
                <div>
                  <Text
                    title="名称"
                    value={obj.name}
                    max={100}
                    onChange={(name) => update({ name })}
                  />
                  {role && (
                    <Field title="声音">
                      <select
                        value={obj.voice}
                        onChange={(ev) => update({ voice: ev.target.value })}
                      >
                        {voiceOptions.map(([key, label]) => (
                          <option value={key} key={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                </div>
              </div>
              {role && (
                <Text
                  title="别名（用顿号分隔）"
                  max={300}
                  value={obj.aliases ?? ''}
                  onChange={(value) => update({ aliases: value || undefined })}
                />
              )}
              <Text
                title={role ? '外观、服装与表演' : '空间关系和道具'}
                rows={3}
                value={role ? obj.look : obj.description}
                onChange={(v) => update(role ? { look: v } : { description: v })}
              />
              <FileChoice
                files={state.assets}
                title="参考图"
                value={obj.reference}
                kind={['image']}
                change={(reference) => update({ reference })}
              />
              <Boards key={obj.id} st={studio} target={obj.id} kind={role ? 'cast' : 'location'} />
              <details>
                <summary>关联 {refs.length} 镜</summary>
                {refs.map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
              </details>
            </div>
          )
        })}
      </div>
    </div>
  )
}
