// Standalone specimen for the sixth design image. Only the arrangement of the
// specimens belongs here. Controls and theme come from the running renderer.
import { chromium } from 'playwright-core'
import { join } from 'node:path'

export async function captureBoard(out, { top, composer, adjustment, icons, css }) {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
    })
    await p.setContent(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
   <div class="shell">${top}
    <main><div class="tiles">
     <section class="block"><span>01　/　层次</span>
      <div class="swatch">${['canvas', 'bg', 'side', 'raised', 'ink', 'accent'].map((t) => '<i style="background:var(--' + t + ')"></i>').join('')}</div>
      <h1>暮色入谷</h1><p>让远山逐层偏蓝，保留天空的暖色。</p><small>雾谷手记　/　1536 × 1024　PNG</small></section>
     <section class="block"><span>02　/　控件状态</span>
      <div class="line"><button class="primary">保存</button><button class="outline">取消</button><button disabled>切换</button><button aria-pressed="true">${icons.check}使用中</button></div>
      <div class="line icons">${['mark', 'monitor', 'image', 'cpu', 'folder', 'layers', 'search', 'archive'].map((i) => icons[i]).join('')}</div>
      <label class="line search">${icons.search}<input placeholder="搜索会话"></label></section>
     <section class="block"><span>03　/　参数</span>${adjustment}</section>
     <section class="block"><span>04　/　输入</span>${composer}</section>
    </div></main>
   </div></html>`)
    await p.addStyleTag({
      content:
        css +
        `
  .tiles{width:940px;margin:auto;display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:22px}
  .tiles .block{padding:var(--pad);display:flex;flex-direction:column;gap:12px;margin:0}
  .block>span{font-size:11px;color:var(--sub);letter-spacing:.06em}
  .swatch{display:flex;height:32px;box-shadow:0 0 0 1px var(--line);border-radius:var(--r);overflow:hidden}
  .swatch i{flex:1}
  .icons{gap:16px;margin-top:10px}
  .tiles .search{margin-top:16px}
  .tiles .adjustment{box-shadow:none;background:none;border:0}
  .tiles :is(.bar,.parameters,.actionrow){padding-inline:0}
  .tiles .parameters{gap:5px}
  .tiles .parameter{grid-template-columns:70px 1fr 46px;gap:8px}`,
    })
    await p.evaluate(() => document.fonts.ready)
    for (const [scale, file] of [
      ['css', 'tile-1280.png'],
      ['device', 'tile@2x.png'],
    ])
      await p.screenshot({ path: join(out, file), scale, animations: 'disabled' })
  } finally {
    await browser.close()
  }
}
