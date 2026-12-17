import type { KeyboardEventHandler, ReactNode } from 'react'
import { seconds, fps } from '../../shared/video.ts'
import type { StudioAsset } from '../../shared/studio.ts'
import type { Studio } from './useStudio.ts'

export function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="vp-field">
      <span>{title}</span>
      {children}
    </label>
  )
}
export function Text({
  title,
  value,
  onChange,
  placeholder,
  rows,
  max = 2000,
  onKeyDown,
}: {
  title: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  rows?: number
  max?: number
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>
}) {
  const props = {
    'aria-label': title,
    value,
    placeholder,
    maxLength: max,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  }
  return (
    <Field title={title}>
      {rows ? <textarea {...props} rows={rows} onKeyDown={onKeyDown} /> : <input {...props} />}
    </Field>
  )
}
export function Frames({
  title,
  value,
  change,
  min = 0,
  max = 15000,
}: {
  title: string
  value: number
  change: (v: number) => void
  min?: number
  max?: number
}) {
  return (
    <Field title={title + ' · 秒'}>
      <input
        type="number"
        min={seconds(min)}
        max={seconds(max)}
        step={1 / fps}
        value={seconds(value)}
        onChange={(ev) => {
          const n = ev.target.valueAsNumber
          if (Number.isFinite(n)) change(Math.max(min, Math.min(max, Math.round(n * fps))))
        }}
      />
    </Field>
  )
}
export function Dial({
  title,
  value,
  set,
  min = 0,
  max = 200,
  unit = '%',
}: {
  title: string
  value: number
  set: (v: number) => void
  min?: number
  max?: number
  unit?: string
}) {
  return (
    <label className="vp-dial">
      <span>{title}</span>
      <input
        aria-label={title}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(ev) => set(+ev.target.value)}
      />
      <output>
        {value}
        {unit}
      </output>
    </label>
  )
}
export function FileChoice({
  title,
  files,
  kind,
  value,
  change,
  empty = '未选择',
}: {
  title: string
  files: StudioAsset[]
  kind: StudioAsset['kind'][]
  value?: string
  change: (id?: string) => void
  empty?: string
}) {
  return (
    <Field title={title}>
      <select value={value ?? ''} onChange={(ev) => change(ev.target.value || undefined)}>
        <option value="">{empty}</option>
        {files
          .filter((a) => !a.internal && kind.includes(a.kind))
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.id.slice(0, 5)}
            </option>
          ))}
      </select>
    </Field>
  )
}
export function Audition({ studio, id }: { studio: Studio; id: string }) {
  const a = studio.state?.assets.find((a) => a.id === id)
  return a ? <audio className="vp-audition" controls src={studio.url(a.proxy ?? a.id)} /> : null
}
