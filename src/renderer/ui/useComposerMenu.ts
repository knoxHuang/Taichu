import { useEffect, useRef } from 'react'
import { useOverlay } from './motion.ts'

export type Menu = 'choices' | 'models' | 'files' | 'context' | 'help'

export function useComposerMenu(busy: boolean) {
  const popup = useOverlay<Menu>()
  const { active: menu, show: setMenu } = popup
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const files = useRef<HTMLInputElement>(null)
  function run(action: () => void) {
    setMenu(null)
    action()
  }
  useEffect(() => {
    function outside(e: Event) {
      if (!menu) return
      const target = e.target as HTMLElement
      if (!root.current?.contains(target) || !target.closest('.popup,[aria-expanded]'))
        setMenu(null)
    }
    function keys(e: KeyboardEvent) {
      if (e.isComposing || document.querySelector('dialog[open]')) return
      if (
        menu &&
        menu !== 'choices' &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        root.current?.querySelector('.popup')?.contains(e.target as Node)
      ) {
        e.preventDefault()
        const options = Array.from(
          root.current.querySelectorAll<HTMLButtonElement>('.popup button:enabled'),
        )
        const i = options.indexOf(e.target as HTMLButtonElement)
        const next = e.key === 'ArrowDown' ? i + 1 : i < 0 ? options.length - 1 : i - 1
        options[(next + options.length) % options.length]?.focus()
      }
      if (e.key === 'Escape' && menu) {
        e.preventDefault()
        setMenu(null)
        field.current?.focus()
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'u' && !busy && files.current) {
        e.preventDefault()
        setMenu(null)
        files.current?.click()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    window.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('keydown', keys)
    }
  }, [menu, busy, setMenu])
  return { root, field, files, popup, run }
}
