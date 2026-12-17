import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'

// Each composer is keyed by its conversation. Freeze only text while browsing,
// so an incoming reply cannot move the cursor to a different message.
export function useInputHistory(
  value: string,
  write: (text: string) => void,
  newestFirst: () => string[],
) {
  const cursor = useRef<{ entries: string[]; index: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const current = cursor.current
    if (current && value !== current.entries[current.index]) cursor.current = undefined
  }, [value])

  return (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget
    if (
      (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      field.readOnly ||
      field.disabled
    )
      return

    if (field.selectionStart !== field.value.length || field.selectionEnd !== field.value.length) {
      cursor.current = undefined
      return
    }
    let current = cursor.current
    if (!current) {
      if (field.value || event.key !== 'ArrowUp') return
      const entries = newestFirst().filter((text) => text.trim() && text.length <= field.maxLength)
      if (!entries.length) return
      current = { entries, index: -1 }
      cursor.current = current
    }
    event.preventDefault()
    const next = current.index + (event.key === 'ArrowUp' ? 1 : -1)
    if (next >= current.entries.length) return
    current.index = next
    if (next < 0) cursor.current = undefined
    write(current.entries[next] ?? '')
  }
}
