import type { NumericProvider } from '../../shared/protocol.ts'
import type { Widget } from '../../shared/controls.ts'
export function Control({
  p,
  type = p.control.widgets[0],
  value,
  change,
  disabled = false,
  label = p.control.label,
}: {
  p: NumericProvider
  type?: Widget | Widget[]
  value: number
  change: (n: number) => void
  disabled?: boolean
  label?: string
}) {
  if (Array.isArray(type))
    return (
      <>
        {type.map((w) => (
          <Control
            key={w}
            p={p}
            type={w}
            disabled={disabled}
            label={label}
            value={value}
            change={change}
          />
        ))}
      </>
    )
  const attrs = { 'aria-label': label, disabled }
  if (type === 'select')
    return (
      <select {...attrs} value={value} onChange={(e) => change(Number(e.target.value))}>
        {p.control.options!.map((v, i) => (
          <option key={i} value={p.min + i}>
            {v}
          </option>
        ))}
      </select>
    )
  if (type === 'toggle')
    return (
      <input
        {...attrs}
        type="checkbox"
        checked={value === p.max}
        onChange={(e) => change(e.target.checked ? p.max : p.min)}
      />
    )
  if (type === 'color')
    return (
      <input
        {...attrs}
        type="color"
        value={'#' + value.toString(16).padStart(6, '0')}
        onChange={(e) => change(parseInt(e.target.value.slice(1), 16))}
      />
    )
  return (
    <input
      {...attrs}
      type={type === 'slider' ? 'range' : 'number'}
      style={{ '--fill': ((value - p.min) * 100) / (p.max - p.min) + '%' } as React.CSSProperties}
      min={p.min}
      max={p.max}
      value={value}
      onChange={(e) => {
        const n = e.target.valueAsNumber
        if (Number.isInteger(n) && n >= p.min && n <= p.max) change(n)
      }}
    />
  )
}
