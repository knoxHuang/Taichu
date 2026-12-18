import type { Composition } from '../../shared/composition.ts'
export type Draft = {
  step: 'start' | 'configure' | 'confirm'
  ai: boolean
  text: string
  plans: Record<string, Composition>
  selected: string
  todo?: string
  enable: boolean
}
export const emptyDraft = (): Draft => ({
  step: 'start',
  ai: true,
  text: '',
  plans: {},
  selected: '',
  enable: true,
})
