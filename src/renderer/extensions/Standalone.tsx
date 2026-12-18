// Separate build for the editable project, with no desktop bridge or model access.
import { createRoot } from 'react-dom/client'
import { validComposition } from '../../shared/composition.ts'
import { PackEditor } from './PackEditor.tsx'
import '../ui/tokens.css'
import '../ui/base.css'
import '../ui/composer.css'
import '../ui/menus.css'
import './composition.css'

const root = createRoot(document.getElementById('project')!)
let revision = 0
function render(raw: string) {
  try {
    const pack: unknown = JSON.parse(raw)
    if (validComposition(pack)) {
      root.render(<PackEditor key={++revision} pack={pack} preview back={() => render(raw)} />)
      return
    }
  } catch {}
  root.render(<p role="alert">无法读取此组合声明。</p>)
}
const input = document.querySelector('input')!
input.addEventListener('change', async () => {
  const file = input.files?.[0]
  if (file) render(file.size <= 16384 ? await file.text() : '')
  input.value = ''
})
render(document.getElementById('initial')!.textContent!)
