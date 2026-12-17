// Loaded only into an offline copy by compare.cjs. One intervention at a time.
;(() => {
  const modes = {
    base: ['原型', '保留原型行为。切换洒水器后，发送「刚才那个，第二个慢一点」，检查候选落在哪里。'],
    bind: [
      '先确认对象',
      '跨对象追问先指出上次编辑和当前选择，确认后才生成。移除引用后保留指令，不自动找回对象。',
    ],
    cite: [
      '引用上次参数',
      '先调整 A，再选择 B。点击输入框上方的引用，核对带入的三个值再发送。此实验仅展开已有参数，未调用模型。',
    ],
    write: ['自由输入', '隐藏快捷指令和输入示例。可直接输入目标，解析规则保持不变。'],
    manual: ['只用控件', '在农场里选择对象，直接选效果、速度和循环。没有对话、生成等待和自动批准。'],
    keep: ['保留镜头', '在全景中点 A 或 B。请求完成后保留当前视角，点「局部精调」再放大。'],
    duo: ['并看候选', '在局部视图中生成候选，同时看两种同速动画。点击画面选效果，按住看原版。'],
    take: ['手动接管', '已有候选时，再发一轮请求。生成期间改速度或循环，手动输入作准，停止旧请求。'],
    state: ['显示当前值', '手动调速后，比较输入框上方的对象与当前参数、历史回复和确认窗口。'],
  }
  const url = new URL(location.href)
  let mode = url.searchParams.get('mode')
  if (!Object.hasOwn(modes, mode)) mode = 'bind'
  const original = { render, handle, askFarm, chooseObject, changeFarmControl, animateField }
  let knownDrafts = {},
    lastTarget = null,
    pendingView = null,
    typedFor = null
  const style = document.createElement('style')
  style.textContent = `
  footer{justify-content:center;gap:4px}
  footer small,footer .reset{position:static}
  footer .lab{display:flex;gap:7px;align-items:center;border-right:1px solid var(--edge);margin-right:7px;padding-right:11px}
  .lab select{font-size:13px;font-weight:550;color:#126356;padding:5px 9px}
  .lab button{border:1px solid var(--edge)}
  .lab .it{border:none}
  .pair{display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%}
  .pair button{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;padding:3px 3px 6px;border:2px solid transparent;background:white;border-radius:11px;min-width:0}
  .pair button.on{border-color:var(--green);color:var(--green)}
  .pair canvas{display:block;width:100%;image-rendering:pixelated;border-radius:6px}
  .pair+.plot{display:none}
  .farm:has(.pair) .choices{display:none}
  .farm:has(.pair) .fieldZone{justify-content:center}
  .pair+.plot+.bar{margin:0}
  .liveValues{display:block;color:#225e50;padding:7px 10px;background:#eef6f2;margin:0 0 8px;font-size:13px;border-radius:8px}
  .farmControls .liveValues{margin:0}
  .cite{background:var(--pale);color:var(--green);font-size:12px;margin-bottom:7px;text-align:left;white-space:normal}
  .compareTip{margin:8px 0 16px;line-height:1.7}
  @media(max-width:1150px){footer small,footer .reset span,.lab .wide{display:none}}
  @media(max-width:950px){footer{justify-content:flex-start;overflow:auto}footer button{font-size:11px;padding:4px 5px}}
 `
  document.head.append(style)
  const params = (d) => styles[d.style] + ' · ' + d.speed + ' fps · ' + (d.loop ? '循环' : '单次')
  const previousValues = () =>
    lastTarget &&
    garden.selected &&
    lastTarget !== garden.selected &&
    (garden[lastTarget].draft || garden[lastTarget].applied)
  function sample() {
    if (garden.busy || s.pending) return notify('请先停止当前请求。')
    s = state()
    garden = freshFarm()
    elapsed = 0
    enterFarm()
    original.chooseObject('A')
    garden.A.draft = { style: 0, speed: 12, loop: true }
    lastTarget = 'A'
    knownDrafts = { A: garden.A.draft }
    typedFor = null
    logFarm('已预览第一种喷水效果，12 fps。', '让喷水动画更自然')
    original.chooseObject('B')
    s.text = '刚才那个，第二个慢一点'
    render()
  }
  const drop = (q) => document.querySelectorAll(q).forEach((e) => e.remove())
  const targetText = (id) => (id ? '洒水器 ' + id : '已移除引用')
  const explicit = (text) => /洒水器\s*[AB]/i.test(text.normalize('NFKC'))
  const indirect = (text) => /刚才|前面|之前|上次|那个|第\s*[一二12]|再|继续/.test(text)
  function resolve(id) {
    dialog.close()
    if (!id) return
    typedFor = null
    chooseObject(id)
    original.askFarm(s.text)
  }
  document.addEventListener('input', (e) => {
    if (!e.target.matches('textarea')) return
    if (!s.farm || !e.target.value.trim()) typedFor = null
    else typedFor ??= garden.selected
  })
  askFarm = function (text, opening = false) {
    if (
      (mode === 'bind' || (mode === 'cite' && typedFor)) &&
      s.farm &&
      s.pi &&
      !garden.busy &&
      !explicit(text) &&
      text.trim()
    ) {
      const id = garden.selected
      if (!id) {
        s.text = text
        render()
        return notify('请先选定对象。已保留输入。')
      }
      const previousId =
        typedFor && typedFor !== id ? typedFor : mode === 'bind' && indirect(text) ? lastTarget : null
      if (previousId && previousId !== id) {
        s.text = text
        return panel(
          '这次想改哪台洒水器？',
          '<p class="compareTip">' +
            esc(text) +
            '</p>' +
            item(
              (previousId === typedFor ? '起草时选中' : '上次编辑') + ' · ' + targetText(previousId),
              btn('labUse' + previousId, '继续 ' + previousId, '', 'outline'),
            ) +
            item('当前选中 · ' + targetText(id), btn('labUse' + id, '使用 ' + id, '', 'outline')) +
            btn('labCancel', '取消，保留输入'),
        )
      }
    }
    return original.askFarm(text, opening)
  }
  chooseObject = function (id) {
    const detail = garden.detail
    original.chooseObject(id)
    if (mode === 'keep' && id) garden.detail = detail
  }
  changeFarmControl = function (el) {
    const cancel = mode === 'take' && garden.busy && candidate()
    if (cancel) stopFarm('已手动接管，旧请求停止。')
    original.changeFarmControl(el)
    if (candidate()) lastTarget = garden.selected
    if (cancel) {
      // Keep the native slider alive through the end of the drag.
      const stop = $('[data-act=farmStop]')
      if (stop) stop.disabled = true
      el.addEventListener('change', () => render(), { once: true })
      el.addEventListener(
        'blur',
        () => {
          if (el.isConnected) render()
        },
        { once: true },
      )
    }
    if (mode === 'state') updateValues()
  }
  function updateValues() {
    const row = $('.liveValues')
    if (row && candidate())
      row.textContent = targetText(garden.selected) + ' · ' + params(candidate()) + ' · 未应用'
  }
  function paintPair() {
    const d = candidate()
    if (!d) return
    const obj = currentObject()
    // Same camera, clock, renderer and settings. Do not mutate the edited candidate.
    if ($('.pair'))
      document.querySelectorAll('.pair canvas').forEach((c, i) => {
        drawScene(c.getContext('2d'), elapsed, true, garden.hold, { ...d, style: i })
      })
  }
  animateField = function (t) {
    original.animateField(t)
    if (mode === 'duo') paintPair()
  }
  function decorate() {
    const id = garden.selected
    const d = candidate()
    if (mode === 'write') {
      drop('.suggestions,[data-act=farmMake]')
      if ($('textarea')) $('textarea').placeholder = '描述想做的调整…'
    }
    if (!s.farm) return
    if (mode === 'cite' && previousValues() && $('.dock')) {
      $('.dock').insertAdjacentHTML(
        'afterbegin',
        btn(
          'labCite',
          '从 ' + lastTarget + ' 带入 · ' + params(previousValues()),
          'Bookmark',
          'cite',
          !!garden.busy,
        ),
      )
    }
    if (mode === 'manual') {
      drop('.chat,.status,.farm [data-act=focus],aside [data-act=chat]')
      if ($('.split')) $('.split').style.gridTemplateColumns = '1fr'
      if (id && !d) {
        drop('[data-act=farmMake]')
        $('.farmControls').insertAdjacentHTML(
          'beforeend',
          '<div class="choices">' +
            styles.map((n, i) => btn('labPick' + i, i + 1 + '　' + n)).join('') +
            '</div>',
        )
      }
    }
    if (mode === 'take' && garden.busy && d) {
      $('#fps').disabled = false
      $('#loop').disabled = false
      $('.farmControls small').textContent = '调整即停止生成'
    }
    if (mode === 'state' && d) {
      const parent = $('.dock') || $('.farmControls')
      parent.insertAdjacentHTML('afterbegin', '<div class="liveValues" aria-live="polite"></div>')
      updateValues()
    }
    if (mode === 'duo' && d && garden.detail) {
      $('.plot').insertAdjacentHTML(
        'beforebegin',
        '<div class="pair">' +
          styles
            .map((n, i) =>
              btn(
                'farm' + i,
                '<canvas width="176" height="99"></canvas>' + (i + 1) + '　' + n,
                '',
                i === d.style ? 'on' : '',
                !!garden.busy,
              ),
            )
            .join('') +
          '</div>',
      )
      $('.fieldZone small').textContent = '两版同步预览 · ' + d.speed + ' fps · 未应用'
      paintPair()
    }
  }
  render = function () {
    if (mode === 'manual' && s.farm) {
      s.focus = false
      s.opened = true
    }
    if (mode === 'keep') {
      if (garden.busy) pendingView = { task: garden.busy, detail: garden.detail }
      else if (pendingView) {
        if (pendingView.task.note.startsWith('已在洒水器') && s.farm) garden.detail = pendingView.detail
        pendingView = null
      }
    }
    if (!s.turns.length) {
      lastTarget = null
      knownDrafts = {}
    }
    if (!s.text) typedFor = null
    if (s.farm && candidate() && knownDrafts[garden.selected] !== candidate()) {
      lastTarget = garden.selected
      knownDrafts[lastTarget] = candidate()
    }
    original.render()
    if (mode === 'manual' && s.farm && v === 0) {
      $('#body').innerHTML = '<div class="split">' + work() + '</div>'
      startScene()
    }
    decorate()
    $('footer small').outerHTML =
      '<div class="lab"><span class="wide">模拟对照</span><select aria-label="对照条件" id="mode">' +
      Object.entries(modes)
        .map(
          ([key, [name]]) =>
            '<option value="' + key + '" ' + (mode === key ? 'selected' : '') + '>' + name + '</option>',
        )
        .join('') +
      '</select>' +
      btn('labInfo', '说明') +
      btn('labSample', '切换对象样例') +
      '</div>'
    if ($('.scroll')) $('.scroll').scrollTop = $('.scroll').scrollHeight
  }
  handle = function (a) {
    if (a === 'labInfo')
      return panel(
        '对照条件 · ' + modes[mode][0],
        '<p class="compareTip">' +
          modes[mode][1] +
          '</p><p class="sub">切换条件保留操作状态。「切换对象样例」会重建 A 已有草稿、B 刚选中的起点。重置后可从首页自由操作。所有实验都只在页面内模拟。</p>',
      )
    if (a === 'labSample')
      return panel(
        '载入切换对象样例？',
        '<p class="compareTip">清空本页模拟记录，载入 A 的候选并选中 B。输入框中已填好追问。</p>' +
          btn('labRestart', '载入样例', '', 'primary'),
      )
    if (a === 'labRestart') {
      dialog.close()
      return sample()
    }
    if (a === 'labCancel') return resolve(null)
    if (a === 'labCite') {
      const d = previousValues()
      if (!d || garden.busy) return
      if (s.text.trim()) return notify('已保留现有输入，请先清空再带入参数。')
      s.text =
        (d.style === 0 ? '第一' : '第二') +
        '种喷水，速度 ' +
        d.speed +
        ' fps，' +
        (d.loop ? '开启' : '关闭') +
        '循环'
      typedFor = garden.selected
      $('textarea').value = s.text
      $('textarea').focus()
      return
    }
    if (a.startsWith('labUse')) return resolve(a.at(-1))
    if (a.startsWith('labPick')) {
      const obj = currentObject()
      obj.draft = { ...(obj.applied || { speed: 12, loop: true }), style: +a.at(-1) }
      obj.time = 0
      garden.paused = false
      return render()
    }
    return original.handle(a)
  }
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'mode') return
    if (s.pending || garden.busy) {
      e.target.value = mode
      notify('请先处理当前提案或请求。')
      return
    }
    mode = e.target.value
    const u = new URL(location.href)
    u.searchParams.set('mode', mode)
    history.replaceState(null, '', u)
    render()
  })
  if (url.searchParams.get('task') === 'empty') render()
  else sample()
})()
