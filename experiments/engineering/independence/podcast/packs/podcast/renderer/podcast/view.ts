import { Podcast } from 'lucide-react'
import type { StudioView } from 'taichu/studio'
import Editor from './Editor.tsx'

export default {
  label: '播客',
  name: '播客',
  Icon: Podcast,
  Editor,
  title: project => project ? '节目音量' : undefined,
} satisfies StudioView
