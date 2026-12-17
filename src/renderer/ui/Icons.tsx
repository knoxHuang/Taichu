import { Cloud, Server, Cpu } from 'lucide-react'
import type { ModelEntry } from '../../shared/models.ts'
export function Mark() {
  return (
    <svg className="mark" aria-hidden="true" viewBox="0 0 42 42" fill="currentColor">
      <path d="M1 37 17.5 5H27L12 37ZM17 37 29 13 41 37H27l-3-7-3.5 7Z" />
    </svg>
  )
}

export function ModelIcon({ item }: { item: ModelEntry }) {
  const Icon = item.remote ? Cloud : item.custom ? Server : Cpu
  return <Icon aria-hidden="true" />
}

export function Spark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="var(--accent)" aria-hidden="true">
      <path d="M9 4Q10 13 18 13Q10 14 9 23Q8 14 0 13Q8 13 9 4M19 0Q20 5 24 5Q20 6 19 11Q18 6 14 5Q18 5 19 0" />
    </svg>
  )
}
