import type { StudioView } from 'taichu/studio'
import { Gamepad2 } from 'lucide-react'
import { lazy } from 'react'
const view: StudioView = {
  label: '弹板',
  name: 'GamePack',
  Icon: Gamepad2,
  Editor: lazy(async () => ({ default: (await import('./GameStudio.tsx')).GameStudio })),
  title: (p) => (p as { title?: string } | undefined)?.title,
}
export default view
