// The four stills are viewports onto the unmodified reference sheet, never UI controls.
const cuts = [
  [137, 239, 100, 53],
  [137, 327, 100, 53],
  [429, 137, 772, 415],
  [137, 502, 100, 53],
]
const groups = [
  [3, 4, 5, 6],
  [0, 1, 2],
]
const groupTitle = ['岩灯谷', '风景习作']
const luminance = (id) => (id >= 3 ? [0.73, 1, 1.15, 1.3] : [0.74, 0.91, 1.08, 1.24])
const padded = (n) => String(n).padStart(2, '0')
const studio = {
  home: false,
  list: innerWidth > 1090,
  grid: false,
  drawer: true,
  tab: 0,
  ids: [5, 0],
  snap: false,
  zoom: 1,
}
function still(id, n, cls = '') {
  const filter = n ? 'filter:brightness(' + luminance(id)[n - 1] + ');' : ''
  let background = ''
  if (id >= 3) {
    const [x, y, w, h] = cuts[id - 3]
    background =
      'background-size:' +
      158600 / w +
      '% ' +
      99200 / h +
      '%;background-position:' +
      (100 * x) / (1586 - w) +
      '% ' +
      (100 * y) / (992 - h) +
      '%;'
  }
  return (
    '<i aria-hidden="true" class="still ' +
    cls +
    (id >= 3 ? ' tile' : '') +
    '" ' +
    (id < 3 ? 'data-image="' + id + '"' : '') +
    ' style="' +
    filter +
    background +
    '"></i>'
  )
}
function hydrate() {
  document
    .querySelectorAll('[data-image]')
    .forEach((el) => (el.style.backgroundImage = 'url(' + images[el.dataset.image] + ')'))
  document.querySelectorAll('img[data-img]').forEach((img) => {
    const id = +img.dataset.img
    if (id >= 3) img.outerHTML = still(id, 0, 'thumb')
    else img.src = images[id]
  })
}
function gallery() {
  return (
    '<div class="grid chooser">' +
    names.map((n, id) => btn('pick' + id, still(id) + '<b>' + n + '</b>', '', 'art')).join('') +
    btn('farmOpen', '<i class="still" data-image="3"></i><b>晴谷农场</b>', '', 'art') +
    '</div>'
  )
}
function home() {
  return (
    '<div class="home"><div class="backdrop">' +
    still(5) +
    '</div><div class="landing"><h1>今天，想创作什么？</h1>' +
    compose() +
    chips() +
    '</div>' +
    '<section class="gallery"><div class="bar"><h2>工作区作品</h2>' +
    btn('assets', '全部素材 ' + icons.ChevronRight) +
    '</div>' +
    gallery() +
    '</section></div>'
  )
}
function sidebar() {
  const nav = (a, n, i, on = false) => btn(a, '<span>' + n + '</span>', i, on ? 'active' : '')
  return (
    '<aside>' +
    btn('studioHome', logo, '', 'mark', false, '太初首页') +
    nav('studioHome', '首页', 'House', studio.home) +
    nav('studioWork', '项目', 'FolderOpen', !studio.home) +
    nav('assets', '素材', 'Layers') +
    nav('settings', '能力', 'Puzzle') +
    '<div class="grow"></div>' +
    it('records', 'History', '工作区记录') +
    it('workspace', 'CircleHelp', '原型说明') +
    btn('workspace', '初', '', 'account', false, '本地演示工作区') +
    '</aside>'
  )
}
const typeName = () => (s.farm ? '晴谷农场' : groupTitle[studio.tab])
function headerBar() {
  const freezeDisabled = s.target === null || !s.gain || s.paused || s.trial !== null || s.pending
  return (
    '<header class="bar"><div class="line"><b class="wordmark">太初</b><span class="sep"></span>' +
    (studio.home
      ? '我的工作区'
      : typeName() + '<span class="slash"> / </span>' + (s.farm ? '游戏预览' : '画面精调')) +
    '</div><div class="line">' +
    it('find', 'Search', '搜索素材') +
    it('records', 'History', '查看记录') +
    '<span class="sep"></span>' +
    (s.farm || studio.home
      ? btn('new', '新对话', 'SquarePen', 'primary')
      : btn('freeze', '冻结快照', 'Camera', 'primary', freezeDisabled)) +
    '</div></header>' +
    '<nav class="bar"><div class="line">' +
    btn('farmOpen', '游戏预览', 'Gamepad2', !studio.home && s.farm ? 'chosen' : '') +
    [1, 0]
      .map((i) =>
        btn(
          'tab' + i,
          groupTitle[i],
          i ? 'Images' : 'Clapperboard',
          !studio.home && !s.farm && studio.tab === i ? 'chosen' : '',
        ),
      )
      .join('') +
    it('assets', 'Plus', '选择作品') +
    '</div><div class="line">' +
    (!studio.home && v !== 0 && !s.focus
      ? it('toggleList', studio.list ? 'PanelLeftClose' : 'PanelLeftOpen', '切换素材栏') +
        it('toggleAI', 'PanelRight', '切换对话栏')
      : '') +
    '</div></nav>'
  )
}
function library() {
  const ids = groups[studio.tab]
  return (
    '<section class="library panel"><div class="bar"><h2>项目素材</h2>' +
    it('grid', studio.grid ? 'List' : 'Grid2x2', '切换素材视图') +
    '</div>' +
    '<label class="collection">' +
    icons.Folder +
    '<select id="group" aria-label="素材分组">' +
    groupTitle
      .map(
        (name, i) =>
          '<option value="' +
          i +
          '" ' +
          (studio.tab === i ? 'selected' : '') +
          '>' +
          name +
          ' · ' +
          groups[i].length +
          ' 张</option>',
      )
      .join('') +
    '</select>' +
    icons.ChevronDown +
    '</label>' +
    '<div class="sources ' +
    (studio.grid ? 'tiled' : '') +
    '">' +
    ids
      .map((id, i) =>
        btn(
          'pick' + id,
          still(id) + '<div><b>' + names[id] + '</b><small>静帧　' + padded(i + 1) + '</small></div>',
          '',
          'source ' + (s.target === id ? 'selected' : ''),
        ),
      )
      .join('') +
    '</div>' +
    '<div class="bar libraryEnd"><small>' +
    ids.length +
    ' 项素材</small>' +
    it('assets', 'Layers', '素材与版本') +
    '</div></section>'
  )
}
function strip() {
  if (s.target === null) return ''
  const locked = s.pending || !s.gain || s.paused
  const list = s.versions.map((a, i) => ({ ...a, i })).filter((a) => a.id === s.target)
  return (
    '<section class="panel strip"><div class="bar"><div class="line">' +
    btn('levels', '亮度对比', 'Contrast', studio.snap ? '' : 'accent') +
    btn('snaps', '快照 ' + list.length, 'Layers', studio.snap ? 'accent' : '') +
    '</div><div class="line">' +
    (studio.snap
      ? btn('gzip', '文件压缩', 'Package', '', !list.length)
      : '<small>' + (s.pending ? '待审期间暂停试调' : '点选画面试调') + '</small>') +
    '</div></div>' +
    '<div class="takes">' +
    (studio.snap
      ? list
          .reverse()
          .map((a) =>
            btn(
              'ref' + a.i,
              still(a.id, a.n) + '<span>V' + (a.i + 1) + ' · 亮度 ' + a.n + '</span>',
              '',
              'take',
              !!s.pending || s.trial !== null,
            ),
          )
          .join('') || '<p class="empty">尚未保存快照。确认预览后，点击右上角「冻结快照」。</p>'
      : [1, 2, 3, 4]
          .map((n) =>
            btn(
              'take' + n,
              still(s.target, n) +
                '<span>亮度 ' +
                n +
                '</span>' +
                (n === after() ? '<em>' + icons.Check + '</em>' : ''),
              '',
              'take ' + (after() === n ? 'selected' : ''),
              locked,
            ),
          )
          .join('')) +
    '</div></section>'
  )
}
function preview() {
  if (s.target === null)
    return '<section class="panel viewer">' + btn('assets', '选择素材', 'Images', 'outline') + '</section>'
  const id = s.target,
    seq = groups[studio.tab].indexOf(id)
  const compare = s.compare && before() !== after()
  const pic = (n) => (s.raw ? '<img class="rawImg" src="' + raw[n - 1] + '">' : still(id, n))
  return (
    '<section class="panel viewer"><div class="lens"><div class="window" style="--zoom:' +
    studio.zoom +
    '">' +
    pic(after()) +
    (compare
      ? '<div class="leftImage" style="clip-path:inset(0 ' +
        (100 - s.split) +
        '% 0 0)">' +
        pic(before()) +
        '</div><div class="divider" style="left:' +
        s.split +
        '%"><b>' +
        icons.ChevronsLeftRight +
        '</b></div><input type="range" id="compare" min="0" max="100" value="' +
        s.split +
        '" aria-label="拖动对比线">'
      : '') +
    '</div>' +
    (compare
      ? '<span class="label">' + (s.against !== null ? '快照' : '调整前') + ' · ' + before() + '</span>'
      : '') +
    (active() || s.trial !== null || compare
      ? '<span class="label right">' +
        (active() ? '候选' : s.trial !== null ? '试调' : '当前') +
        ' · ' +
        after() +
        '</span>'
      : '') +
    '</div>' +
    '<div class="bar playbar"><div class="line">' +
    it('prevArt', 'ChevronLeft', '上张素材') +
    it('nextArt', 'ChevronRight', '下张素材') +
    '<span class="sep"></span>' +
    '<b>' +
    names[id] +
    '</b><small>' +
    padded(seq + 1) +
    ' / ' +
    padded(groups[studio.tab].length) +
    '</small></div><div class="line">' +
    it('compare', 'Columns2', '前后对比', before() === after()) +
    '<select aria-label="画面缩放" id="zoom">' +
    [1, 1.25, 1.5, 2]
      .map(
        (z) =>
          '<option value="' +
          z +
          '" ' +
          (studio.zoom === z ? 'selected' : '') +
          '>' +
          (z === 1 ? '适应' : z * 100 + '%') +
          '</option>',
      )
      .join('') +
    '</select>' +
    it('focus', s.focus ? 'Minimize2' : 'Maximize2', s.focus ? '返回工作台' : '放大预览') +
    '</div></div></section>'
  )
}
function tools() {
  if (s.farm || s.target === null) return ''
  const lock = !!s.pending || !s.gain || s.paused
  return (
    '<section class="adjust"><div class="bar"><b class="line">' +
    icons.Sun +
    '亮度精调</b>' +
    it('raw', s.raw ? 'Image' : 'ScanLine', s.raw ? '返回样片' : '查看验证色块') +
    '</div>' +
    '<div class="graph"><canvas width="480" height="144" aria-label="当前画面 RGB 直方图"></canvas></div>' +
    '<div class="bar"><span>亮度档位</span><input id="number" aria-label="亮度档位" type="number" min="1" max="4" value="' +
    after() +
    '" ' +
    (lock ? 'disabled' : '') +
    '></div>' +
    '<input id="level" aria-label="亮度滑杆" type="range" min="1" max="4" value="' +
    after() +
    '" ' +
    (lock ? 'disabled' : '') +
    '>' +
    '<div class="bar levels"><small>1</small><small>2</small><small>3</small><small>4</small></div>' +
    (s.raw ? '<small>16 × 16 验证画布 · R ' + after() * 50 + '</small>' : '') +
    '<div class="line ops">' +
    (s.trial !== null
      ? btn('discard', '取消试调', '', 'outline') + btn('keep', '确认试调', '', 'primary')
      : s.pending
        ? '<small>请先处理当前提案</small>'
        : !s.gain
          ? btn('settings', '启用亮度预览', 'Settings2', 'outline')
          : btn('pause', s.paused ? '继续预览' : '暂停预览', s.paused ? 'Play' : 'Pause', 'outline') +
            (s.saved
              ? btn('reuse', '已存工具', 'Bookmark', 'outline')
              : btn('snaps', '查看快照', 'Layers', 'outline'))) +
    '</div></section>'
  )
}
const referenceImage = new Image()
const sheetRule = [...document.styleSheets[0].cssRules].find((r) => r.selectorText === '.still.tile')
referenceImage.src = sheetRule.style.backgroundImage.slice(4, -1).replace(/^"|"$/g, '')
async function histogram() {
  const canvas = $('.graph canvas')
  if (!canvas) return
  const id = s.target,
    n = after(),
    rawMode = s.raw
  let source = referenceImage
  if (rawMode || id < 3) {
    source = new Image()
    source.src = rawMode ? raw[n - 1] : images[id]
  }
  await source.decode()
  if (!canvas.isConnected || after() !== n || id !== s.target) return
  const ctx = canvas.getContext('2d')
  const aux = document.createElement('canvas')
  aux.width = 224
  aux.height = 120
  const reader = aux.getContext('2d')
  reader.drawImage(
    source,
    ...(id < 3 || rawMode ? [0, 0, source.width, source.height] : cuts[id - 3]),
    0,
    0,
    224,
    120,
  )
  const data = reader.getImageData(0, 0, 224, 120).data
  const stats = [0, 1, 2].map(() => new Array(120).fill(0))
  for (let i = 0; i < data.length; i += 4)
    for (let k = 0; k < 3; k++)
      stats[k][Math.min(119, Math.floor((data[i + k] * (rawMode ? 1 : luminance(id)[n - 1]) * 120) / 256))]++
  ctx.clearRect(0, 0, 480, 144)
  ctx.globalCompositeOperation = 'screen'
  const max = Math.max(...stats.flat())
  stats.forEach((bins, k) => {
    ctx.beginPath()
    ctx.moveTo(0, 144)
    bins.forEach((count, i) => ctx.lineTo(i * 4, 143 - Math.pow(count / max, 0.55) * 137))
    ctx.lineTo(480, 144)
    ctx.closePath()
    const color = ['#ff9566', '#52dfb7', '#629eff'][k]
    ctx.fillStyle = color + '48'
    ctx.fill()
    ctx.strokeStyle = color + 'cc'
    ctx.lineWidth = 1.65
    ctx.stroke()
  })
}
function rail(inline = false) {
  const welcome = s.farm
    ? '点选洒水器 A 或 B，试着调整喷水的节奏。'
    : s.target === null
      ? '选一张素材，开始调整亮度。'
      : '已选中「' + names[s.target] + '」。想怎样调整画面亮度？'
  return (
    '<section class="panel chat"><div class="bar railhead"><h2 class="line">' +
    icons.Sparkles +
    'AI 创作</h2>' +
    it('new', 'SquarePen', '新对话') +
    '</div>' +
    '<div class="scroll"><div class="stream">' +
    (!s.turns.length
      ? '<div class="starter"><p>' +
        welcome +
        '</p><div class="suggestions">' +
        (s.farm
          ? ''
          : btn('light', '提亮一点', 'SunMedium') + btn('three', '亮度调到 3', 'SlidersHorizontal')) +
        '</div></div>'
      : '') +
    thread(inline) +
    '</div></div>' +
    (!inline && !s.pending ? tools() : '') +
    '<div class="dock">' +
    compose() +
    '</div></section>'
  )
}
function work(inline = false) {
  if (s.farm) return farmPanel(inline)
  return '<div class="inlineStudio">' + preview() + tools() + strip() + '</div>'
}
function render() {
  const typing = document.activeElement?.matches('textarea'),
    pos = $('textarea')?.selectionStart
  if (s.target !== null && !s.farm) {
    studio.tab = s.target < 3 ? 1 : 0
    studio.ids[studio.tab] = s.target
  }
  if (s.farm || s.opened) studio.home = false
  if (!s.farm && !s.opened && !s.turns.length) studio.home = true
  const left = studio.list && !s.farm && v !== 0
  $('#app').className = 'night'
  const view = studio.home
    ? home()
    : s.focus
      ? '<div class="full">' + (s.farm ? farmPanel(false) : preview()) + '</div>'
      : v === 0
        ? '<div class="single">' + rail(true) + '</div>'
        : '<div class="desk ' +
          (!studio.drawer ? 'noAI ' : '') +
          (left ? '' : 'noList') +
          '">' +
          '<div class="workspace ' +
          (s.farm ? 'game' : '') +
          '">' +
          (left ? library() : '') +
          (s.farm ? farmPanel(false) : preview() + strip()) +
          '</div>' +
          (studio.drawer ? rail() : '') +
          '</div>'
  $('#app').innerHTML = sidebar() + '<main>' + headerBar() + '<div id="body">' + view + '</div></main>'
  $('footer').innerHTML =
    '<small>交互原型 · 离线模拟</small>' +
    it('prev', 'ChevronLeft', '上一方案') +
    variants.map((t, i) => btn('v' + i, t, '', v === i ? 'on' : '')).join('') +
    it('next', 'ChevronRight', '下一方案') +
    btn('reset', '重置', 'RotateCcw', 'reset')
  hydrate()
  startScene()
  histogram()
  if ($('.scroll')) $('.scroll').scrollTop = $('.scroll').scrollHeight
  if (typing && $('textarea')) {
    $('textarea').focus()
    $('textarea').setSelectionRange(pos, pos)
  }
}
function trial(n, drag = false) {
  if (!Number.isInteger(n) || n < 1 || n > 4 || s.pending || s.paused || !s.gain) return
  if (s.trial === null) s.split = 50
  s.trial = n
  s.against = null
  s.compare = true
  if (!drag) return render()
  $('#number').value = n
  $('#level').value = n
  $('.viewer').outerHTML = preview()
  if ($('.strip')) $('.strip').outerHTML = strip()
  $('.ops').innerHTML = btn('discard', '取消试调', '', 'outline') + btn('keep', '确认试调', '', 'primary')

  $('[data-act=freeze]').disabled = true
  hydrate()
  histogram()
}
function studioAction(a) {
  if (a === 'studioHome') {
    if (s.trial !== null || s.pending || garden.busy) {
      notify('请先处理当前试调或提案')
      return true
    }
    leaveFarm()
    s.opened = false
    studio.home = true
    render()
    return true
  }
  if (a === 'studioWork') {
    if (s.farm) return true
    a = 'tab' + studio.tab
  }
  if (a === 'find') {
    panel(
      '搜索素材',
      '<input id="query" type="search" placeholder="输入素材名称" aria-label="素材名称"><p id="nothing" class="sub" hidden>没有找到匹配的素材</p>' +
        gallery(),
    )
    $('#query').focus()
    return true
  }
  if (a === 'toggleAI') {
    if (s.pending || garden.busy || s.trial !== null) {
      notify('请先完成当前调整')
      return true
    }
    studio.drawer = !studio.drawer
    render()
    return true
  }
  if (a === 'toggleList') {
    studio.list = !studio.list
    render()
    return true
  }
  if (a === 'farmMake' || a === 'farmSlow') studio.drawer = true
  if (a === 'grid') {
    studio.grid = !studio.grid
    render()
    return true
  }
  if (a === 'snaps' || a === 'levels') {
    studio.snap = a === 'snaps'
    render()
    return true
  }
  if (a === 'tab1' || a === 'tab0' || a === 'prevArt' || a === 'nextArt') {
    const ids = groups[studio.tab]
    const id = a.startsWith('tab')
      ? studio.ids[+a.at(-1)]
      : ids[(ids.indexOf(s.target) + (a === 'prevArt' ? -1 : 1) + ids.length) % ids.length]
    handle('pick' + id)
    return true
  }
  if (a.startsWith('take')) {
    studio.drawer = true
    trial(+a.slice(4))
    return true
  }
  if (a.startsWith('pick') || a === 'farmOpen' || a === 'resetYes' || a.startsWith('ref')) {
    studio.home = false
    studio.snap = false
    studio.zoom = 1
  }
  if (a === 'resetYes') {
    studio.drawer = true
    studio.list = innerWidth > 1090
    studio.grid = false
    studio.ids = [5, 0]
  }
  if (innerWidth <= 1090 && a.startsWith('pick')) studio.list = false
  if (['send', 'farmOpen', 'open', 'light', 'three', 'tune', 'newYes', 'new'].includes(a))
    studio.drawer = true
  if (a === 'freeze') studio.snap = true
  return false
}
document.addEventListener('input', (e) => {
  const el = e.target
  if (el.id === 'query') {
    const rows = [...document.querySelectorAll('dialog .art')]
    rows.forEach((b) => (b.hidden = !b.textContent.includes(el.value.trim())))
    $('#nothing').hidden = rows.some((b) => !b.hidden)
  }
  if (el.id === 'compare') {
    s.split = +el.value
    $('.divider').style.left = s.split + '%'
    $('.leftImage').style.clipPath = 'inset(0 ' + (100 - s.split) + '% 0 0)'
  }
  if (el.id === 'level') trial(+el.value, true)
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (el.id === 'number') {
    if (el.value && el.checkValidity()) trial(+el.value, true)
    else {
      el.value = after()
      notify('请输入 1–4 的整数')
    }
  }
  if (el.id === 'group') handle('tab' + el.value)
  if (el.id === 'zoom') {
    studio.zoom = +el.value
    $('.window').style.setProperty('--zoom', studio.zoom)
  }
})
