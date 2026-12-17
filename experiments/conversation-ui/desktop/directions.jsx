import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Sun,
  Contrast,
  Droplets,
  Undo2,
  RotateCcw,
  Download,
  Image as Pic,
  FolderOpen,
  ChevronDown,
  ChevronRight,
  Search,
  Plus,
  SquarePen,
  ArrowUp,
  Settings2,
  Settings,
  Layers,
  Monitor,
  Box,
  Clock3,
  Folder,
  MessageSquare,
  SlidersHorizontal,
  Check,
  Columns2,
  X,
  History,
  Cpu,
  Archive,
  Copy,
  Paperclip,
  ArrowLeft,
  ArrowRight,
  Lightbulb,
  Puzzle,
  ArrowUpRight,
  Power,
  Scan,
  LayoutGrid,
  Cloud,
  Square,
  List,
  FileArchive,
  Frame,
  LockKeyhole,
  SunMedium,
  PanelRight,
  CheckCheck,
  CornerDownLeft,
} from 'lucide-react'
import './directions.css'
const names = { a: '石墨', b: '暗房', c: '精工' }
const scenes = {
  photo: '图片编辑',
  home: '首页',
  empty: '空白首页',
  chat: '对话',
  studio: '项目工作空间',
  assets: '素材',
  center: '能力中心',
  models: '模型管理',
  add: '添加模型',
  general: '通用设置',
  archive: '归档',
  tile: '样式板',
}
const seed = [
  [
    '山谷海报的构图建议',
    '把日落放在右上方的三分点。前景用深色山脊压住画面，让视线顺着雾气向远处移动。',
  ],
  [
    '想保留傍晚的暖色，但不要太艳。',
    '可以把暖色留给天空，远山逐层偏蓝。\n\n•  天空用淡杏色，避免纯白\n•  山脊保留一条冷色的轮廓',
  ],
  ['给这组画面取个名字。', '暮色入谷\n也可以用更简短的「山暮」，适合放在海报左下角。'],
]
const threads = [
  seed[0][0],
  '长文与代码',
  '分镜脚本 v03 / 远山、林线和海面',
  '第一幕的镜头节奏',
  '山谷配色和气氛',
]
const axes = [
  ['layout', '布局'],
  ['surface', '表面'],
  ['type', '字体'],
  ['density', '间距'],
  ['accent', '强调色'],
  ['control', '控件'],
  ['motion', '动效'],
]
const settings = ['general', 'models', 'add', 'archive']
const photo = '暮色入谷 · 主视觉.png'
const link = new URL(location)
const read = (k, map, fallback) =>
  Object.hasOwn(map, link.searchParams.get(k)) ? link.searchParams.get(k) : fallback
const initial = [100, 100, 100]
const props = [
  ['亮度', SunMedium],
  ['对比度', Contrast],
  ['饱和度', Droplets],
]
const local = 'Qwen3-4B-Instruct-2507-4bit'
function Mark() {
  return (
    <svg aria-hidden="true" className="brandMark" fill="currentColor" viewBox="0 0 42 42">
      <path d="M1 37 17.5 5H27L12 37ZM17 37 29 13 41 37H27l-3-7-3.5 7Z" />
    </svg>
  )
}
function Btn({ icon: Icon, label, children, className = '', ...other }) {
  return (
    <button
      title={label}
      aria-label={label}
      className={className + (children ? '' : ' ib')}
      {...other}
    >
      {Icon && <Icon />}
      {children}
    </button>
  )
}
const fill = <i className="spacer" />
function Block({ title, children }) {
  return (
    <section className="block">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
function Pop({ children, side = '' }) {
  return (
    <div className={'pop ' + side} onClick={(e) => e.stopPropagation()}>
      {children}
    </div>
  )
}
function useNotice() {
  const [note, set] = useState('')
  const t = useRef()
  return [
    note,
    (msg) => {
      set(msg)
      clearTimeout(t.current)
      t.current = setTimeout(() => set(''), 2300)
    },
  ]
}
function App() {
  const [v, variant] = useState(read('variant', names, 'b')),
    [scene, view] = useState(read('scene', scenes, 'photo'))
  const [over, override] = useState({}),
    [lab, experiment] = useState(false),
    [compare, current] = useState(false)
  const [menu, show] = useState(''),
    [note, tell] = useNotice()
  const [levels, setLevels] = useState(initial),
    [undo, remember] = useState(null),
    [original, peek] = useState(false)
  const lastLevels = useRef(null)
  const [draft, write] = useState(''),
    [plan, mode] = useState(false),
    [attached, attach] = useState(false),
    [thread, select] = useState(0)
  const [messages, update] = useState(seed),
    [waiting, wait] = useState(false),
    [focus, expand] = useState(false)
  const [tool, tab] = useState(0),
    [gain, adjust] = useState(1),
    [candidate, propose] = useState(2),
    [review, offer] = useState(false),
    [saved, save] = useState(false)
  const [model, choose] = useState(local),
    [custom, add] = useState([]),
    [url, address] = useState(''),
    [title, rename] = useState(''),
    [id, identify] = useState('')
  const [filter, find] = useState(''),
    [list, setList] = useState(false),
    [instructions, edit] = useState(''),
    [active, enable] = useState(true)
  const [archives, archive] = useState(['封面构图 · 备选', '角色剪影和灯光', '夜航的开场旁白'])
  const msg = useRef(),
    timer = useRef()
  const layout = over.layout || v
  const editor = ['photo', 'studio'].includes(scene),
    picture = scene === 'photo'
  const compact = layout === 'b' && editor
  const work = layout === 'c' && editor
  const prefs = settings.includes(scene)
  const iconNav = compact || work
  const empty = scene === 'empty',
    start = empty || scene === 'home'
  const workspace = empty ? '选择工作区' : '雾谷手记'
  function clear() {
    show('')
    find('')
    experiment(false)
  }
  function go(page) {
    clear()
    view(page)
    current(false)
    expand(false)
    peek(false)
  }
  function change(n) {
    variant(n)
    override({})
    experiment(false)
    current(false)
  }
  function step(n) {
    change('abc'[('abc'.indexOf(v) + n + 3) % 3])
  }
  function reset() {
    location.replace(location.pathname + '?variant=b&scene=photo')
  }
  function open(kind) {
    show(menu === kind ? '' : kind)
    find('')
  }
  function send() {
    if (!draft.trim() || waiting || empty) return
    const ask = draft.trim()
    if (start || scene === 'tile') {
      go('chat')
      select(-1)
    }
    const old = start || scene === 'tile' ? [] : messages
    update([...old, [ask, '']])
    write('')
    wait(true)
    mode(false)
    attach(false)
    timer.current = setTimeout(() => {
      update([
        ...old,
        [
          ask,
          plan
            ? '第一步，保留原图，先试调亮度。\n第二步，对比原图，再决定是否另存。'
            : '先把饱和度调到 92%，保留暖色。再对比原图，看远山与天空的明暗关系。',
        ],
      ])
      wait(false)
    }, 800)
  }
  function stop() {
    clearTimeout(timer.current)
    wait(false)
    write(messages.at(-1)[0])
    update(messages.slice(0, -1))
  }
  function switchThread(i) {
    if (waiting) return
    select(i)
    update(i === 0 ? seed : [[threads[i], '保持地平线的位置，先确定主体轮廓。']])
    go('chat')
  }
  function changeParam(i, val) {
    if (original) return
    remember(lastLevels.current || levels)
    setLevels(levels.map((x, j) => (i === j ? +val : x)))
  }
  function resetParams() {
    remember(levels)
    setLevels(initial)
  }
  useEffect(() => {
    link.searchParams.set('variant', v)
    link.searchParams.set('scene', scene)
    history.replaceState(null, '', link)
  }, [v, scene])
  useEffect(() => {
    if (msg.current) msg.current.scrollTop = msg.current.scrollHeight
  }, [messages, scene, layout, focus, compare])
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') {
        if (menu || lab) clear()
        else if (compare) current(false)
        else if (scene === 'add') go('models')
        else if (focus) expand(false)
        else peek(false)
        return
      }
      if (e.isComposing || e.target.matches('input,textarea,select')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        step(e.key === 'ArrowLeft' ? -1 : 1)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        open('search')
      }
    }
    const outside = (e) => {
      if (!e.target.closest('.pop,.anchor,.labPanel,#experiments,.modal')) clear()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', outside)
    }
  })
  function navItem(page, Icon, label) {
    return (
      <Btn
        key={label}
        icon={Icon}
        label={label}
        aria-pressed={
          scene === page || (page === 'assets' && picture) || (page === 'models' && scene === 'add')
        }
        onClick={() => go(page)}
      >
        <span>{label}</span>
      </Btn>
    )
  }
  const traffic = (
    <span aria-hidden="true" className="traffic">
      <i />
      <i />
      <i />
    </span>
  )
  const shellBrand = (
    <button className="wordmark" aria-label="太初首页" onClick={() => go('home')}>
      <Mark />
      <b>太初</b>
    </button>
  )
  const search = <Btn icon={Search} label="搜索" onClick={() => open('search')} />
  const folder = (where) => (
    <div className="anchor">
      <Btn className="folder" icon={Folder} onClick={() => open(where)}>
        {workspace}
        <ChevronDown />
      </Btn>
      {menu === where && (
        <Pop>
          {empty ? (
            <>
              <Btn icon={Plus} onClick={() => go('home')}>
                新建示例工作区
              </Btn>
              <Btn icon={FolderOpen} onClick={() => go('home')}>
                打开雾谷手记
              </Btn>
            </>
          ) : (
            <>
              <small>当前工作区</small>
              <Btn icon={FolderOpen} onClick={clear}>
                {workspace}
                {fill}
                <Check />
              </Btn>
              <hr />
              <Btn icon={History} onClick={() => open('records')}>
                工作区记录
              </Btn>
              <Btn icon={Settings2} onClick={() => go('general')}>
                工作区指令
              </Btn>
            </>
          )}
        </Pop>
      )}
    </div>
  )
  const nav = (
    <nav className={'nav ' + (iconNav ? 'narrow' : '')}>
      {!iconNav && (
        <div className="brandrow">
          {shellBrand}
          {fill}
          {search}
        </div>
      )}
      {iconNav && (
        <>
          {shellBrand}
          <div className="navsep" />
          {search}
        </>
      )}
      {navItem('home', SquarePen, '新对话')}
      {iconNav && navItem('chat', MessageSquare, '对话')}
      {!empty && navItem('studio', Monitor, '项目')}
      {!empty && navItem('assets', Layers, '素材')}
      {navItem('center', Puzzle, '能力中心')}
      {!empty && !iconNav && (
        <div className="threadlist">
          <small>工作区</small>
          {folder('navFolder')}
          {threads.map((x, i) => (
            <Btn
              key={x}
              disabled={waiting}
              className="thread"
              aria-pressed={scene === 'chat' && thread === i}
              title={x}
              onClick={() => switchThread(i)}
            >
              <span>{x}</span>
            </Btn>
          ))}
          <small>可用工具</small>
          <Btn
            icon={Sun}
            onClick={() => {
              go('studio')
              tab(0)
            }}
          >
            <span>亮度预览</span>
          </Btn>
          <Btn
            icon={FileArchive}
            onClick={() => {
              go('studio')
              tab(1)
            }}
          >
            <span>文件压缩</span>
          </Btn>
        </div>
      )}
      {fill}
      <div className="navsep" />
      {navItem('general', Settings, '设置')}
    </nav>
  )
  const prefNav = (
    <nav className="nav preferences">
      <Btn icon={ArrowLeft} onClick={() => go('photo')}>
        返回工作台
      </Btn>
      <h2>设置</h2>
      {navItem('general', Settings, '通用')}
      {navItem('models', Cpu, '模型')}
      {navItem('archive', Archive, '归档')}
      {fill}
      <div className="wordmark">
        <Mark />
        太初
      </div>
    </nav>
  )
  const header = (
    <header className="top">
      {traffic}
      {iconNav ? (
        folder('topFolder')
      ) : (
        <span className="topPath">{prefs ? '设置' : empty ? '太初' : workspace}</span>
      )}
      <ChevronRight />
      <strong>{scene === 'add' ? '模型' : empty ? '首页' : scenes[scene]}</strong>
      {fill}
      {!editor && (
        <div className="online">
          {empty ? (
            '离线草稿'
          ) : (
            <>
              <i />
              Pi 1.10.0
            </>
          )}
        </div>
      )}
      {editor && (
        <Btn
          icon={focus ? PanelRight : Scan}
          label={focus ? '还原布局' : '专注画布'}
          aria-pressed={focus}
          onClick={() => expand(!focus)}
        />
      )}
      <Btn icon={History} label="工作区记录" onClick={() => open('records')} />
    </header>
  )
  const modelMenu = (
    <div className="anchor model">
      <Btn onClick={() => open('engine')} label="选择模型">
        <span className="light" />
        <span className="modelname">{model}</span>
        <ChevronDown />
      </Btn>
      {menu === 'engine' && (
        <Pop side="up">
          <small>选择模型</small>
          {[local, ...custom].map((m) => (
            <Btn
              key={m}
              icon={Cpu}
              onClick={() => {
                choose(m)
                clear()
              }}
            >
              <span title={m}>{m}</span>
              {fill}
              {m === model && <Check />}
            </Btn>
          ))}
          <hr />
          <Btn icon={Settings2} onClick={() => go('models')}>
            管理模型{fill}
            <ChevronRight />
          </Btn>
        </Pop>
      )}
    </div>
  )
  const composer = (
    <div className="composer">
      {attached && (
        <Btn icon={Paperclip} onClick={() => attach(false)}>
          雾谷参考.txt
          <X />
        </Btn>
      )}
      <textarea
        rows="1"
        aria-label="对话消息"
        placeholder={
          empty
            ? '先写下想法，连接模型后发送…'
            : waiting
              ? '正在回复…'
              : editor
                ? '继续讨论这幅作品…'
                : '给太初发送消息…'
        }
        value={draft}
        readOnly={waiting}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          }
        }}
      />
      <div className="tools">
        <div className="anchor">
          <Btn icon={Plus} label="添加" onClick={() => open('more')} />
          {menu === 'more' && (
            <Pop side="up">
              <Btn
                icon={Paperclip}
                onClick={() => {
                  attach(true)
                  clear()
                }}
              >
                引用示例文本
              </Btn>
              <Btn
                icon={Lightbulb}
                aria-pressed={plan}
                onClick={() => {
                  mode(!plan)
                  clear()
                }}
              >
                计划模式{fill}
                {plan && <Check />}
              </Btn>
              <hr />
              <Btn icon={Puzzle} onClick={() => go('center')}>
                能力中心
              </Btn>
            </Pop>
          )}
        </div>
        {plan && (
          <Btn className="plan" icon={Lightbulb} label="关闭计划模式" onClick={() => mode(false)} />
        )}
        {empty ? (
          <Btn icon={Cpu} onClick={() => go('models')}>
            选择模型
          </Btn>
        ) : (
          modelMenu
        )}
        {fill}
        <Btn
          className="send"
          icon={waiting ? Square : ArrowUp}
          label={waiting ? '停止回复' : '发送'}
          disabled={empty || (!waiting && !draft.trim())}
          onClick={waiting ? stop : send}
        />
      </div>
    </div>
  )
  function historyPane(standalone = false) {
    return (
      <div className={'assistant ' + (standalone ? 'standalone' : '')}>
        <div className="bar">
          <Mark />
          <strong>{standalone ? threads[thread] || '新对话' : '太初对话'}</strong>
          {fill}
          <small>{messages.length} 轮</small>
          <Btn
            icon={standalone ? Search : ArrowUpRight}
            label={standalone ? '搜索' : '展开对话'}
            onClick={() => (standalone ? open('search') : go('chat'))}
          />
        </div>
        <div className="history" ref={msg}>
          {messages.map(([q, a], i) => (
            <article key={i}>
              <div className="ask">{q}</div>
              <div className="answer">
                {layout === 'c' ? <span className="author">太初</span> : <Mark />}
                <div>
                  {a ? (
                    a.split('\n').map((line, j) => (
                      <p key={j} className={line === '暮色入谷' ? 'book' : ''}>
                        {line}
                      </p>
                    ))
                  ) : (
                    <span className="thinking">正在思考…</span>
                  )}
                </div>
              </div>
              {a && (
                <div className="copy">
                  <Btn
                    icon={Copy}
                    label="复制"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(a)
                        tell('已复制回复')
                      } catch {
                        tell('当前浏览器不允许复制')
                      }
                    }}
                  />
                  <Btn icon={SquarePen} label="编辑消息" onClick={() => write(q)} />
                </div>
              )}
            </article>
          ))}
        </div>
        <div className="inputZone">{composer}</div>
      </div>
    )
  }
  const home = (
    <div className="home">
      <div className="intro">
        {layout === 'b' && (
          <svg className="ridges" viewBox="0 0 680 130" aria-hidden="true">
            <defs>
              <linearGradient id="sky">
                <stop stopColor="currentColor" stopOpacity="0" />
                <stop offset=".27" stopColor="currentColor" />
                <stop offset=".73" stopColor="currentColor" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            {Array.from({ length: 22 }, (_, i) => (
              <path
                key={i}
                fill="none"
                stroke="url(#sky)"
                opacity={0.54 - 0.018 * i}
                strokeWidth=".7"
                d={`M0 ${96 + i * 1.2} C90 ${96 + i * 1.1} 120 ${30 + i * 3.3} 177 ${35 + i * 3.5} S258 ${97 + i * 1.4} 340 ${97 + i} S458 ${22 + i * 3.2} 514 ${13 + i * 3.6} S610 ${85 + 1.5 * i} 680 ${66 + 2 * i}`}
              />
            ))}
          </svg>
        )}
        <Mark />
        <h1>我们要创作什么？</h1>
      </div>
      <div className="homeinput">
        {composer}
        <div className="homeMeta">
          {folder('homeFolder')}
          {fill}
          {!empty && (
            <Btn icon={Monitor} onClick={() => go('studio')}>
              项目工作空间
              <ArrowUpRight />
            </Btn>
          )}
        </div>
      </div>
    </div>
  )
  const sliders = (
    <div className="parameters">
      {props.map(([label, Icon], i) => (
        <label className={'parameter p' + i} key={label}>
          <span>
            <Icon />
            {label}
          </span>
          <input
            aria-label={label}
            type="range"
            min="0"
            max="200"
            onPointerDown={() => (lastLevels.current = levels)}
            onLostPointerCapture={() => (lastLevels.current = null)}
            onPointerUp={() => (lastLevels.current = null)}
            onPointerCancel={() => (lastLevels.current = null)}
            value={levels[i]}
            disabled={original}
            onChange={(e) => changeParam(i, e.target.value)}
            style={{ '--fill': levels[i] / 2 + '%' }}
          />
          <output>
            {levels[i]}
            <em>%</em>
          </output>
        </label>
      ))}
    </div>
  )
  const adjustment = (
    <section className="adjustment">
      <div className="bar">
        <SlidersHorizontal />
        <strong>图片调整</strong>
        {fill}
        <Btn
          label="撤销"
          icon={Undo2}
          disabled={!undo || original}
          onClick={() => {
            setLevels(undo)
            remember(null)
          }}
        />
        <Btn label="重置参数" icon={RotateCcw} disabled={original} onClick={resetParams} />
      </div>
      {sliders}
      <div className="actionrow">
        <small>
          <LockKeyhole />
          仅在本机处理
        </small>
        {fill}
        <Btn
          className="primary"
          icon={Download}
          label="另存 PNG"
          disabled={original}
          onClick={() => tell('另存流程预览 · 未写入文件')}
        >
          另存 PNG
        </Btn>
      </div>
    </section>
  )
  const tabs = (
    <div className="toolbar">
      {picture ? (
        <>
          <Btn icon={ArrowLeft} label="返回素材" onClick={() => go('assets')}>
            <span>素材</span>
          </Btn>
          <div className="tab current">
            <Pic />
            <strong>{photo}</strong>
            <Btn icon={X} label="关闭图片" onClick={() => go('assets')} />
          </div>
        </>
      ) : (
        ['亮度预览', '文件压缩'].map((s, i) => (
          <Btn
            key={s}
            className={'tab ' + (tool === i ? 'current' : '')}
            icon={i ? Box : Monitor}
            onClick={() => {
              tab(i)
              offer(false)
            }}
          >
            {s}
          </Btn>
        ))
      )}
      {fill}
      {!picture && <Btn icon={Plus} label="打开能力中心" onClick={() => go('center')} />}
    </div>
  )
  const levelBox = (
    <div className="adjustment">
      <div className="bar">
        <SlidersHorizontal />
        <strong>{review ? '候选亮度' : '画布亮度'}</strong>
        {fill}
        <small>{review ? '等待授权' : '验证画布'}</small>
      </div>
      {tool === 0 ? (
        <>
          <div className="gain">
            <span>亮度</span>
            <input
              type="range"
              min="1"
              max="4"
              aria-label="画布亮度"
              style={{ '--fill': (((review ? candidate : gain) - 1) * 100) / 3 + '%' }}
              value={review ? candidate : gain}
              onChange={(e) => (review ? propose : adjust)(+e.target.value)}
            />
            <output>{review ? candidate : gain}</output>
          </div>
          <div className="actionrow">
            {review ? (
              <>
                <Btn
                  onClick={() => {
                    offer(false)
                  }}
                >
                  拒绝
                </Btn>
                {fill}
                <Btn
                  className="primary"
                  onClick={() => {
                    adjust(candidate)
                    offer(false)
                    tell('已更新本页预览')
                  }}
                >
                  授权并应用
                </Btn>
              </>
            ) : (
              <>
                <Btn
                  onClick={() => {
                    save(true)
                    tell('快照仅保留在本页')
                  }}
                >
                  冻结快照
                </Btn>
                {fill}
                <Btn
                  className="primary"
                  onClick={() => {
                    propose(Math.min(4, gain + 1))
                    offer(true)
                  }}
                >
                  生成提案
                </Btn>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="actionrow">
          {saved ? '已有快照' : '请先冻结快照'}
          {fill}
          <Btn
            disabled={!saved}
            className="primary"
            onClick={() => tell('压缩流程预览 · 未写入文件')}
          >
            压缩快照
          </Btn>
        </div>
      )}
    </div>
  )
  const controls = picture ? adjustment : levelBox
  const filterCSS = original
    ? 'none'
    : 'brightness(' + levels[0] + '%) contrast(' + levels[1] + '%) saturate(' + levels[2] + '%)'
  const viewer = (
    <div className="stage">
      {tabs}
      <div className="surface">
        {picture ? (
          <img alt={photo} className="artwork" src={sample.art} style={{ filter: filterCSS }} />
        ) : tool && !saved ? (
          <div className="zero">
            <Box />
            暂无快照
          </div>
        ) : (
          <div className="probe" style={{ background: 'rgb(' + gain * 50 + ',0,0)' }} />
        )}
      </div>
      <div className="status">
        {picture ? (
          <>
            <Frame />
            <span>1536 × 1024</span>
            <span className="format">PNG</span>
            {fill}
            <Btn icon={Columns2} aria-pressed={original} onClick={() => peek(!original)}>
              {original ? '返回调整' : '查看原图'}
            </Btn>
          </>
        ) : (
          <>
            <Monitor />
            16 × 16 · RGBA{fill}
            <span>R {gain * 50}　G 0　B 0</span>
          </>
        )}
      </div>
    </div>
  )
  const editorView = (
    <div className={'editor ' + (focus ? 'focus' : '')}>
      <div className="artColumn">
        {viewer}
        {layout !== 'b' && !focus && controls}
      </div>
      {!focus && (
        <div className="right">
          {layout === 'b' && controls}
          {historyPane()}
        </div>
      )}
    </div>
  )
  const valid = /^https:\/\/[^\s/]+|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)
  const fields = (
    <>
      <label>
        服务提供商
        <select onChange={(e) => address(e.target.value)}>
          <option value="">OpenAI 兼容</option>
          <option value="http://127.0.0.1:8080/v1">本机服务</option>
          <option value="https://api.openai.com/v1">OpenAI</option>
        </select>
      </label>
      <label>
        显示名称
        <input
          placeholder="默认使用模型 ID"
          value={title}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
    </>
  )
  const dialog =
    scene === 'add' ? (
      <>
        <h2>添加模型</h2>
        <div className="field">{fields}</div>
        <label>
          Base URL
          <input
            id="url"
            placeholder="https://example.com/v1"
            value={url}
            onChange={(e) => address(e.target.value)}
          />
          {url && !valid && <span className="error">请填写 HTTPS 地址或本机地址</span>}
        </label>
        <label>
          API Key
          <input disabled placeholder="仅演示表单，请勿填写密钥" />
        </label>
        <label>
          模型 ID
          <input placeholder="输入模型 ID" value={id} onChange={(e) => identify(e.target.value)} />
        </label>
        <small>离线演示 · 不连接服务或存储配置</small>
        <div className="actionrow">
          <Btn
            icon={Power}
            disabled={!valid || !id.trim()}
            onClick={() => tell('未连接服务 · 仅验证输入格式')}
          >
            检查连接
          </Btn>
          {fill}
          <Btn onClick={() => go('models')}>取消</Btn>
          <Btn
            className="primary"
            disabled={!id.trim() || !valid}
            onClick={() => {
              add([...new Set([...custom, title || id])])
              go('models')
              identify('')
              address('')
              rename('')
            }}
          >
            保存
          </Btn>
        </div>
      </>
    ) : menu === 'search' ? (
      <>
        <h2>搜索</h2>
        <label className="search">
          <Search />
          <input
            autoFocus
            placeholder="搜索工作区、会话和能力"
            value={filter}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        {threads.map(
          (t, i) =>
            t.includes(filter) && (
              <Btn key={t} icon={MessageSquare} onClick={() => switchThread(i)}>
                {t}
                {fill}
                <CornerDownLeft />
              </Btn>
            ),
        )}
        {!threads.some((t) => t.includes(filter)) && <p className="hint">没有匹配的会话</p>}
      </>
    ) : menu === 'records' ? (
      <>
        <h2>工作区记录</h2>
        <small>雾谷手记</small>
        <div className="listline">
          <CheckCheck />
          保存工作区指令{fill}
          <small>R1</small>
        </div>
      </>
    ) : null
  const models = (
    <>
      <div className="title">
        <h1>模型</h1>
        {fill}
        <Btn className="primary" icon={Plus} onClick={() => go('add')}>
          添加模型
        </Btn>
      </div>
      <p className="hint">Pi 1.10.0 · 当前使用 {model}</p>
      {[false, true].map((c) => (
        <Block key={String(c)} title={c ? '自定义模型' : '本地模型'}>
          {(c ? custom : [local]).map((name) => (
            <div className="listline" key={name}>
              <div className="badge">{c ? <Cloud /> : <Cpu />}</div>
              <div className="description">
                <strong>{name}</strong>
                <small>{c ? 'OpenAI 兼容' : '环境配置 · default_model'}</small>
              </div>
              {fill}
              {model === name ? (
                <span className="online">
                  <Check />
                  使用中
                </span>
              ) : (
                <Btn className="soft" onClick={() => choose(name)}>
                  切换
                </Btn>
              )}
            </div>
          ))}
          {c && !custom.length && <p className="hint">可添加 OpenAI、DeepSeek 或兼容服务。</p>}
        </Block>
      ))}
    </>
  )
  const general = (
    <>
      <h1>通用</h1>
      <Block title="工作区">
        <div className="listline">
          <FolderOpen />
          {workspace}
          {fill}
          <Btn className="soft" icon={Clock3} onClick={() => open('records')}>
            工作区记录
          </Btn>
        </div>
        <div className="listline">
          <Puzzle />
          已启用 2 项能力{fill}
          <Btn icon={ChevronRight} onClick={() => go('center')}>
            能力中心
          </Btn>
        </div>
      </Block>
      <Block title="工作区指令">
        <p className="hint">为后续对话提供长期偏好，例如受众、风格或用词。</p>
        <textarea
          rows="3"
          placeholder="留空即可直接对话"
          value={instructions}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="actionrow">
          <label>
            <input type="checkbox" disabled={!instructions.trim()} />
            用于后续对话
          </label>
          {fill}
          <Btn
            className="primary"
            disabled={!instructions.trim()}
            onClick={() => tell('指令仅在本页保留')}
          >
            保存指令
          </Btn>
        </div>
      </Block>
      <Block title="AI 对话">
        <div className="listline">
          <Cpu />
          {model}
          {fill}
          <Btn className="soft" onClick={() => go('models')}>
            管理模型
          </Btn>
        </div>
      </Block>
    </>
  )
  const shelf = (
    <>
      <h1>已归档的会话</h1>
      <p className="hint">取消归档后可在侧栏继续对话。</p>
      <label className="search">
        <Search />
        <input
          type="search"
          placeholder="搜索已归档的会话"
          value={filter}
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <Block title={workspace}>
        {archives
          .filter((x) => x.includes(filter))
          .map((x) => (
            <div className="listline" key={x}>
              <MessageSquare />
              {x}
              {fill}
              <small>2026 年 12 月 14 日</small>
              <Btn
                onClick={() => {
                  archive(archives.filter((t) => t !== x))
                  tell('已从演示列表移除')
                }}
              >
                取消归档
              </Btn>
            </div>
          ))}
        {!archives.some((x) => x.includes(filter)) && <p className="hint">没有匹配的会话</p>}
      </Block>
    </>
  )
  const library = (
    <>
      <div className="title">
        <h1>项目素材</h1>
        {fill}
        <Btn label="网格" icon={LayoutGrid} aria-pressed={!list} onClick={() => setList(false)} />
        <Btn label="列表" icon={List} aria-pressed={list} onClick={() => setList(true)} />
      </div>
      <Block title="本地图片">
        <button className={'asset ' + (list ? 'asList' : '')} onClick={() => go('photo')}>
          <img src={sample.art} />
          <span>
            <strong>{photo}</strong>
            <small>PNG　1536 × 1024</small>
          </span>
        </button>
      </Block>
      <Block title="工作区产物">
        <Btn
          className="snapshot"
          onClick={() => {
            tab(0)
            go('studio')
          }}
        >
          <i />
          亮度 1 · 快照{fill}
          <small>RGBA · 1024 B</small>
        </Btn>
      </Block>
    </>
  )
  const center = (
    <>
      <h1>能力中心</h1>
      <label className="search">
        <Search />
        <input
          placeholder="搜索能力、工具或插件"
          value={filter}
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <Block title="已安装">
        {['亮度预览', '文件压缩'].map(
          (t, i) =>
            t.includes(filter) && (
              <div className="listline" key={t}>
                {i ? <Box /> : <Monitor />}
                <div className="description">
                  <strong>{t}</strong>
                  <small>{i ? '独立文件进程' : '沙盒预览 · 16 × 16'}</small>
                </div>
                {fill}
                <Btn onClick={() => enable(!active)}>{active ? '停用' : '启用'}</Btn>
                <Btn
                  className="soft"
                  disabled={!active}
                  onClick={() => {
                    go('studio')
                    tab(i)
                  }}
                >
                  进入工作空间
                </Btn>
              </div>
            ),
        )}
      </Block>
    </>
  )
  const tiles = (
    <div className="tiles">
      <section className="spec">
        <span className="eyebrow">01　/　层次</span>
        <div className="swatch">
          {['canvas', 'bg', 'side', 'raised', 'ink', 'accent'].map((x) => (
            <i key={x} style={{ background: 'var(--' + x + ')' }} />
          ))}
        </div>
        <h1>暮色入谷</h1>
        <p>让远山逐层偏蓝，保留天空的暖色。</p>
        <small>雾谷手记　/　1536 × 1024　PNG</small>
      </section>
      <section className="spec">
        <span className="eyebrow">02　/　控件状态</span>
        <div className="row">
          <Btn className="primary" onClick={() => tell('模拟保存成功')}>
            保存
          </Btn>
          <Btn className="soft" onClick={() => tell('已取消')}>
            取消
          </Btn>
          <Btn disabled>切换</Btn>
          <Btn aria-pressed={true} icon={Check}>
            使用中
          </Btn>
        </div>
        <div className="row sampleicons">
          <Mark />
          <Monitor />
          <Pic />
          <Cpu />
          <Folder />
          <Layers />
          <Search />
          <Archive />
        </div>
        <label className="search">
          <Search />
          <input placeholder="搜索会话" />
        </label>
      </section>
      <section className="spec">
        <span className="eyebrow">03　/　参数</span>
        {adjustment}
      </section>
      <section className="spec">
        <span className="eyebrow">04　/　输入</span>
        {composer}
      </section>
    </div>
  )
  const content = editor ? (
    editorView
  ) : start ? (
    home
  ) : scene === 'chat' ? (
    historyPane(true)
  ) : scene === 'tile' ? (
    tiles
  ) : (
    <div className="scroll">
      <div className="page">
        {scene === 'general'
          ? general
          : scene === 'archive'
            ? shelf
            : scene === 'assets'
              ? library
              : scene === 'center'
                ? center
                : models}
      </div>
    </div>
  )
  const [size, resize] = useState(innerWidth)
  useEffect(() => {
    function measure() {
      resize(innerWidth)
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const near = [775, 1024, 1280, 1440, 1920].reduce((a, b) =>
    Math.abs(a - size) <= Math.abs(b - size) ? a : b,
  )
  return (
    <>
      <div
        className={
          'product ' +
          axes.map(([k]) => k + '-' + (over[k] || v)).join(' ') +
          (editor ? ' editing' : '') +
          (prefs ? ' prefs' : '') +
          (scene === 'tile' ? ' board' : '')
        }
      >
        {compare ? (
          <div className="baseline">
            <img alt="现版 Electron 截图" src={sample.shots[scene + '-' + near]} />
            <small>现版 · Electron 截图 · 宽 {near} px</small>
          </div>
        ) : (
          <>
            {header}
            <div className="layout">
              {scene !== 'tile' && (!focus || !editor) && (prefs ? prefNav : nav)}
              <main className="main">{content}</main>
            </div>
            {dialog && (
              <div
                className="shade"
                onClick={(e) => {
                  if (e.target === e.currentTarget) scene === 'add' ? go('models') : clear()
                }}
              >
                <div
                  role="dialog"
                  aria-label={scene === 'add' ? '添加模型' : '工作区'}
                  className="modal"
                >
                  <Btn
                    className="close"
                    icon={X}
                    label="关闭"
                    onClick={() => (scene === 'add' ? go('models') : clear())}
                  />
                  {dialog}
                </div>
              </div>
            )}
            {note && (
              <div role="status" className="note">
                <Check />
                {note}
              </div>
            )}
          </>
        )}
      </div>
      <footer className="lab">
        <select id="scene" aria-label="场景" value={scene} onChange={(e) => go(e.target.value)}>
          {Object.entries(scenes).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <Btn
          label={compare ? '返回方案' : '查看现版'}
          className="old"
          aria-pressed={compare}
          disabled={scene === 'tile'}
          onClick={() => {
            clear()
            current(!compare)
          }}
        >
          {compare ? '返回方案' : '查看现版'}
        </Btn>
        {fill}
        <Btn icon={ArrowLeft} label="上一个方案" onClick={() => step(-1)} />
        {Object.entries(names).map(([key, name]) => (
          <Btn
            label={key.toUpperCase()}
            key={key}
            aria-pressed={key === v && !compare}
            onClick={() => change(key)}
          >
            <b>{key.toUpperCase()}</b>
            {name}
          </Btn>
        ))}
        <Btn icon={ArrowRight} label="下一个方案" onClick={() => step(1)} />
        {fill}
        <small>离线演示</small>
        <Btn
          id="experiments"
          icon={Settings2}
          onClick={() => experiment(!lab)}
          aria-pressed={lab || !!Object.keys(over).length}
        >
          单项对照
        </Btn>
        <Btn icon={RotateCcw} label="重置演示" onClick={reset} />
        {lab && (
          <div className="labPanel">
            <strong>保持其他条件不变</strong>
            {axes.map(([k, label]) => (
              <div className="row" key={k}>
                {label}
                {fill}
                {Object.entries(names).map(([key, name]) => (
                  <Btn
                    key={key}
                    aria-pressed={(over[k] || v) === key}
                    onClick={() => {
                      override({ ...over, [k]: key })
                      current(false)
                    }}
                  >
                    {name}
                  </Btn>
                ))}
              </div>
            ))}
            <div className="row">
              <Btn onClick={() => override({})}>还原 {v.toUpperCase()} 方案</Btn>
              {fill}
              <Btn onClick={() => experiment(false)}>完成</Btn>
            </div>
          </div>
        )}
      </footer>
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
