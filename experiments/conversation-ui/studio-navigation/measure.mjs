export const sizes = [
  [775, 540],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
]
export function measure() {
  const q = (s) => document.querySelector(s)
  const rect = (s) => q(s)?.getBoundingClientRect()
  const px = (s) => Math.round(rect(s)?.width || 0)
  const box = (s) => [px(s), Math.round(rect(s)?.height || 0)]
  const visible = (s) =>
    [...document.querySelectorAll(s)].filter((el) => {
      const b = el.getBoundingClientRect()
      return (
        b.width > 0 &&
        b.height > 0 &&
        [b.left + b.width / 2].every((x) =>
          [b.top + 2, b.bottom - 2].every((y) => el.contains(document.elementFromPoint(x, y))),
        )
      )
    }).length
  const excess = (s) => Math.max(0, q(s).scrollWidth - q(s).clientWidth)
  return {
    global: Math.round(rect('main').left),
    rail: px('.vp-left'),
    stage: box('.vp-stage'),
    image: box('.vp-picture'),
    inspector: px('.vp-inspector'),
    timeline: px('.vp-scroll'),
    trackOverflow: excess('.vp-scroll'),
    shots: visible('.vp-row'),
    fields: visible('.vp-inspector fieldset .vp-field'),
    inspectorScroll: q('.vp-inspector').scrollHeight - q('.vp-inspector').clientHeight,
    overflow: [
      ...document.querySelectorAll(
        '.shell,main,.vp-top,.vp-monitor,.vp-inspector,.vp-transport,.vp-transport .vp-toolbar,.vp-left,.vp-tabs,.vp-work,.vp-timeline',
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className),
    transport: visible('.vp-transport button'),
  }
}
export function state() {
  const q = (s) => document.querySelector(s)
  const tab = (s) => q(s + ' .vp-tabs button[aria-pressed=true]')?.textContent
  return {
    episode: q('.vp-top select')?.selectedIndex,
    shot: q('.vp-lane button[aria-pressed=true]')?.ariaLabel,
    frame: q('[aria-label=定位帧]')?.value,
    scroll: q('.vp-scroll')?.scrollLeft,
    playing: !!q('[title=暂停]'),
    rail: tab('.vp-left'),
    panel: tab('.vp-inspector'),
    view: tab('.vp-top'),
    dirty: q('.vp-top>small')?.textContent,
  }
}
