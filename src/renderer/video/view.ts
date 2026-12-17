import { lazy } from 'react'
import { Clapperboard } from 'lucide-react'
import type { StudioView } from '../ui/StudioSlot.tsx'

const view: StudioView = {
  label: '短剧',
  name: 'VideoPack',
  Icon: Clapperboard,
  Editor: lazy(async () => ({ default: (await import('./VideoStudio.tsx')).VideoStudio })),
  title(project) {
    if (!project || typeof project !== 'object') return
    const name = 'name' in project && typeof project.name === 'string' && project.name.trim()
    return name || '短剧工程'
  },
}
export default view
