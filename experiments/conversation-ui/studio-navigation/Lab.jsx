import React, { useEffect, useState } from 'react'
import {
  PanelLeftOpen,
  MessageSquare,
  Layers,
  Settings,
  SquarePen,
  Puzzle,
  Clapperboard,
  Scan,
  Minimize,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  X,
} from 'lucide-react'
const url = new URL(location.href)
export function useLab(tab) {
  const [v, set] = useState(
    ['a', 'b', 'c'].includes(url.searchParams.get('variant'))
      ? url.searchParams.get('variant')
      : 'c',
  )
  const [narrow, size] = useState(innerWidth < 980)
  const [preferences, prefer] = useState({})
  const [focus, only] = useState(false)
  const [help, explain] = useState(false)
  const [dims, measure] = useState('')
  const editing = tab === 'video'
  const slim = editing && v !== 'a' && (preferences[v] ?? (v === 'b' || narrow))
  const full = editing && v === 'c' && focus
  const switchTo = (next) => {
    only(false)
    set(next)
  }
  function rewind() {
    location.reload()
  }
  useEffect(() => {
    url.searchParams.set('variant', v)
    history.replaceState(null, '', url)
    const keyboard = (e) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        document.querySelector('dialog[open],.popup:not([inert])')
      )
        return
      if (e.key === 'Escape') {
        only(false)
        explain(false)
        return
      }
      if (e.target.closest('input,textarea,select,[contenteditable]')) return
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault()
        switchTo('abc'[('abc'.indexOf(v) + (e.key === 'ArrowRight' ? 1 : 2)) % 3])
      }
    }
    const resize = () => size(innerWidth < 980)
    window.addEventListener('keydown', keyboard, true)
    addEventListener('resize', resize)
    return () => {
      removeEventListener('keydown', keyboard, true)
      removeEventListener('resize', resize)
    }
  }, [v])
  useEffect(() => {
    if (!editing) only(false)
  }, [editing])
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      const el = (s) => document.querySelector(s)
      measure(
        editing && el('.vp-picture')
          ? '画面 ' +
              el('.vp-picture').offsetWidth +
              ' × ' +
              el('.vp-picture').offsetHeight +
              '　时间线 ' +
              el('.vp-scroll')?.clientWidth +
              ' px'
          : '',
      )
    })
    const observe = () => {
      ro.disconnect()
      document.querySelectorAll('.vp-picture,.vp-scroll,main').forEach((el) => ro.observe(el))
    }
    observe()
    const mo = new MutationObserver(observe)
    mo.observe(document.querySelector('main'), { childList: true, subtree: true })
    return () => {
      ro.disconnect()
      mo.disconnect()
    }
  }, [editing])
  const strip = (
    <footer className="lab">
      <small className="labTag">离线原型</small>
      <button title="上一方案" onClick={() => switchTo('abc'[('abc'.indexOf(v) + 2) % 3])}>
        <ChevronLeft />
      </button>
      <div className="options">
        {['A　常驻', 'B　图标栏', 'C　专注模式'].map((n, i) => (
          <button key={n} aria-pressed={v === 'abc'[i]} onClick={() => switchTo('abc'[i])}>
            {n}
          </button>
        ))}
      </div>
      <button title="下一方案" onClick={() => switchTo('abc'[('abc'.indexOf(v) + 1) % 3])}>
        <ChevronRight />
      </button>
      <span className="dims">{dims}</span>
      <span className="grow" />
      <button
        onClick={() => {
          url.searchParams.set(
            'aspect',
            url.searchParams.get('aspect') === 'wide' ? 'portrait' : 'wide',
          )
          if (window.confirm('切换示例画幅将重置本页的修改，继续吗？')) location.href = url.href
          else url.search = location.search
        }}
        title="切换画幅并重置示例"
      >
        {url.searchParams.get('aspect') === 'wide' ? '16:9' : '9:16'}
      </button>
      <button onClick={() => explain(!help)}>说明</button>
      <button onClick={rewind} title="重置示例">
        <RotateCcw />
        重置
      </button>
      {help && (
        <div className="guide">
          <button className="icon" onClick={() => explain(false)} title="关闭说明">
            <X />
          </button>
          <h2>从镜头回到对话</h2>
          <p>
            在「末班车」第二集第三镜，拖动播放头并切到「对白」。去看「雨声从哪一幕开始？」，再回到工程。
          </p>
          <p>
            A 保留完整侧栏。B 默认显示图标栏。C 可主动进入专注模式，按 Esc 退出。窄于 980 像素时，C
            默认用图标栏。B 和 C 可手动切换侧栏宽度。
          </p>
          <p>
            用左右键切换方案。预览内用单帧按钮步进。画幅按钮会重置示例。保存和生成只在页面内模拟，刷新后清空。素材页只显示已发布产物，分镜图在编辑器内部。
          </p>
        </div>
      )}
    </footer>
  )
  const toggle = () => prefer((old) => ({ ...old, [v]: !slim }))
  return {
    v,
    slim,
    full,
    editing,
    strip,
    toggle,
    focusButton:
      editing && v === 'c' ? (
        <button
          className="labFocus"
          title={full ? '退出专注' : '专注模式'}
          onClick={() => only(!full)}
        >
          {full ? <Minimize /> : <Scan />}
          {full ? '退出专注' : '专注模式'}
        </button>
      ) : null,
  }
}
export function Rail({
  expand,
  choose,
  chat,
  home,
  project,
  asset,
  manage,
  settings,
  search,
  threads,
}) {
  const [menu, show] = useState(false)
  useEffect(() => {
    function away(e) {
      if (
        e.key === 'Escape' ||
        (e.type === 'pointerdown' && !e.target.closest('.railMenu,.railChat'))
      )
        show(false)
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', away)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', away)
    }
  }, [])
  const action = (fn, title, Icon) => (
    <button aria-label={title} title={title} onClick={fn}>
      <Icon />
    </button>
  )
  return (
    <nav className="rail" aria-label="精简导航">
      {action(expand, '展开侧栏', PanelLeftOpen)}
      {action(home, '新对话', SquarePen)}
      {search}
      <button
        className="railChat"
        title="查看对话"
        aria-label="查看对话"
        onClick={() => show(!menu)}
      >
        <MessageSquare />
      </button>
      {menu && (
        <div className="railMenu">
          <small>对话与草稿</small>
          {threads.map((t) => (
            <button key={t.id} onClick={() => chat(t.id)}>
              <span className="cut">{t.title}</span>
            </button>
          ))}
        </div>
      )}
      {action(asset, '素材', Layers)}
      <hr />
      {action(project, '短剧制作', Clapperboard)}
      {choose}
      <div className="grow" />
      {action(manage, '能力中心', Puzzle)}
      {action(settings, '设置', Settings)}
    </nav>
  )
}
