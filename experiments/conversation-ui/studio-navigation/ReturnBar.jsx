import React, { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react'

const url = new URL(location.href)
const scenarios = {
  chat: '已有对话',
  draft: '首页草稿',
  empty: '无历史 · 未建工程',
  long: '长剧名与集名',
}
export const scene = Object.hasOwn(scenarios, url.searchParams.get('scene'))
  ? url.searchParams.get('scene')
  : 'chat'
const labels = ['A　保留', 'B　移除', 'C　按需']
const values = ['a', 'b', 'c']
const initial = values.includes(url.searchParams.get('variant'))
  ? url.searchParams.get('variant')
  : 'c'
export function useReturnStudy({ tab, compact, focused, thread }) {
  const [variant, choose] = useState(initial)
  const [guide, show] = useState(false)
  const idx = values.indexOf(variant)
  const step = (offset) => choose(values[(idx + offset + 3) % 3])
  const studio = tab === 'video'
  const mode = focused ? '专注' : compact ? '图标栏' : '完整侧栏'
  const action =
    variant === 'a' ? 'full' : variant === 'c' && (compact || focused) ? 'icon' : 'none'
  function switchScene(e) {
    url.searchParams.set('scene', e.target.value)
    location.href = url.href
  }
  useEffect(() => {
    url.searchParams.set('variant', variant)
    url.searchParams.set('scene', scene)
    history.replaceState(null, '', url)
    const key = (e) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        document.querySelector('dialog[open],:popover-open,.popup:not([popover]):not([inert])')
      )
        return
      if (e.key === 'Escape' && guide) {
        show(false)
        e.preventDefault()
        return
      }
      if (e.target.closest('input,select,textarea,[contenteditable]')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        step(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [variant, guide])
  const strip = (
    <footer className="returnStudy" data-thread={thread} data-page={tab} data-variant={variant}>
      <span className="studyTitle">返回入口对照</span>
      <button title="上一方案" onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <div className="variants">
        {labels.map((label, i) => (
          <button key={label} aria-pressed={idx === i} onClick={() => choose(values[i])}>
            {label}
          </button>
        ))}
      </div>
      <button title="下一方案" onClick={() => step(1)}>
        <ChevronRight />
      </button>
      <span className="caseState">{studio ? mode : '工作台'}</span>
      <div className="grow" />
      <select value={scene} aria-label="起点" title="切换场景会重置演示数据" onChange={switchScene}>
        {Object.entries(scenarios).map(([k, t]) => (
          <option value={k} key={k}>
            {t}
          </option>
        ))}
      </select>
      <button onClick={() => show(!guide)}>说明</button>
      <button title="重置当前场景" onClick={() => location.reload()}>
        <RotateCcw />
        重置
      </button>
      {guide && (
        <div className="studyGuide">
          <button className="icon" onClick={() => show(false)} title="关闭说明">
            <X />
          </button>
          <h2>试一次回到原对话</h2>
          <p>
            先改一个镜头名称，不保存。回到上次对话，检查草稿，再打开《末班车》。收起侧栏或进入专注模式，再试一次。
          </p>
          <p>
            A 沿用当前按钮。B 移除按钮和分隔线。C 在没有「太初」Logo 时保留一个箭头。点击 Logo
            可回到当前会话，「新对话」会另开一条。
          </p>
          <p>
            左右键切换方案，编辑文字时不拦截方向键。切换方案保留页面状态，切换场景或重置会清空本页修改。
          </p>
          <p>离线原型使用演示工作区。编辑、保存和生成仅在内存中模拟，不访问本地工作区或服务。</p>
        </div>
      )}
    </footer>
  )
  return { action, strip }
}
