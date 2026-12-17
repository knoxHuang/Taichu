import {
  widgets,
  type Control,
  type Widget,
  type NumericProvider,
  type Provider,
} from './capabilities.ts'

export const units = ['level', 'rgb', 'index', 'percent', 'boolean', 'integer']
export { widgets, type Control, type Widget } from './capabilities.ts'
export type Tool = {
  action: string
  type: Widget | Widget[]
  value: number
  unit: string
  provider: string
  version: 1
}

export function validControl(c: Control, min: number, max: number) {
  const text = (s: unknown) => typeof s === 'string' && !!s.trim() && s.length <= 140
  const list = (a: unknown) => Array.isArray(a) && a.length > 0 && a.length <= 32 && a.every(text)
  return (
    !!c &&
    typeof c === 'object' &&
    [c.title, c.label, c.description].every(text) &&
    units.includes(c.unit) &&
    list(c.terms) &&
    (c.increase === undefined || list(c.increase)) &&
    (c.decrease === undefined || list(c.decrease)) &&
    list(c.widgets) &&
    validWidgets(c.widgets) &&
    Number.isInteger(min) &&
    Number.isInteger(max) &&
    min >= 0 &&
    max <= 0xffffff &&
    min < max &&
    Number.isInteger(c.initial) &&
    c.initial >= min &&
    c.initial <= max &&
    (c.options === undefined || list(c.options)) &&
    (!c.widgets.includes('select') || (list(c.options) && c.options!.length === max - min + 1)) &&
    (!c.widgets.includes('toggle') || max - min === 1) &&
    (!c.widgets.includes('color') || (min === 0 && max === 0xffffff))
  )
}

export function validWidgets(type: Widget | Widget[], allowed: readonly Widget[] = widgets) {
  const types = Array.isArray(type) ? type : [type]
  return (
    types.length > 0 &&
    new Set(types).size === types.length &&
    types.every((t) => allowed.includes(t))
  )
}

export function compatible(t: Tool, p: Provider) {
  return (
    p.kind === 'canvas' &&
    p.id === t.provider &&
    p.action === t.action &&
    p.version === t.version &&
    t.unit === p.control.unit &&
    validWidgets(t.type, p.control.widgets) &&
    Number.isInteger(t.value) &&
    t.value >= p.min &&
    t.value <= p.max
  )
}

export function valueLabel(p: NumericProvider, value: number) {
  const c = p.control
  if (c.widgets.includes('color')) return '#' + value.toString(16).padStart(6, '0').toUpperCase()
  return c.options?.[value - p.min] ?? String(value)
}
