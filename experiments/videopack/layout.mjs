// Compare three editing arrangements with the same six portrait frames (user-supplied directory).
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
const out = fs.mkdtempSync('/tmp/taichu-layout-')
console.log(out)
const urls = Array.from(
  { length: 6 },
  (_, i) => pathToFileURL(resolve(process.argv[2], String(i + 1).padStart(2, '0') + '.png')).href,
)
const html =
  '<!doctype html><meta charset="utf-8"><style>' +
  'body{margin:0;background:#171918;color:#ddd;font:14px system-ui}header,footer,nav{display:flex;align-items:center;gap:12px;height:44px;padding:0 12px;background:#242625}main{height:calc(100vh - 132px);display:grid;grid-template-columns:205px 220px minmax(240px,1fr) 300px}aside,section,article{padding:14px;background:#202221;border-right:solid 1px #393c3b;overflow:auto}button{background:#2a2c2b;color:#eee;border:none;padding:8px;border-radius:6px;cursor:pointer}button.active{color:#ceef71;outline:1px solid #b9df66}aside button,section button{display:block;width:100%;text-align:left;margin-bottom:10px}aside img{width:40px;height:54px;object-fit:cover;vertical-align:middle}figure{margin:0;display:flex;align-items:center;justify-content:center;overflow:hidden}figure img{height:96%;width:96%;object-fit:contain}nav{height:44px;justify-content:center}footer{justify-content:center}article textarea{width:96%;height:100px;background:#151716;color:white;border:1px solid #424545}body.b main{grid-template-columns:0 275px 1fr 300px}body.b section{visibility:hidden}body.c main{grid-template-columns:0 0 1fr 300px;grid-template-rows:1fr 116px}body.c section{visibility:hidden}body.c aside{grid-column:3;grid-row:2;display:flex;gap:6px}body.c figure{grid-column:3;grid-row:1}body.c article{grid-column:4;grid-row:1/3}body.c aside button{min-width:87px}body.c aside img{display:block}' +
  '</style><header>太初　/　留灯　　　剧本　　分镜　　成片</header><main><section>工作台<hr><button>首页</button><button>素材</button><button>能力中心</button><button>会话记录</button></section><aside></aside><figure><img></figure><article><h3>镜头 04</h3>时长　6 秒　·　中景<p>动作与台词</p><textarea>她合上纸箱。爸，今天真要关门了。</textarea><h4>候选版本</h4><button>当前</button> <button>候选 2</button><p>选择镜头，比较版本。</p></article></main><nav>01 ━━━　02 ━━━　03 ━━━　04 ━━━　05 ━━━　06 ━━━</nav><footer><button>A 工作台内嵌</button><button>B 独立镜头栏</button><button>C 横向分镜带</button></footer><script>' +
  'const urls=' +
  JSON.stringify(urls) +
  ';' +
  'const $=s=>document.querySelector(s);let v=0;urls.forEach((url,i)=>{let b=document.createElement("button");b.innerHTML="<img src="+url+">　0"+(i+1);b.onclick=()=>{$("figure img").src=url;$("h3").innerText="镜头 0"+(i+1);document.querySelectorAll("aside button").forEach((x,k)=>x.classList.toggle("active",i===k))};$("aside").append(b);if(i===3)b.click()});function layout(i){v=(i+3)%3;document.body.className="abc"[v];document.querySelectorAll("footer button").forEach((b,k)=>{b.classList.toggle("active",v===k);b.onclick=()=>layout(k)})}layout("abc".indexOf(new URLSearchParams(location.search).get("variant")||"a"));onkeydown=e=>{if(e.target.tagName!=="TEXTAREA"&&["ArrowLeft","ArrowRight"].includes(e.key))layout(v+(e.key==="ArrowRight"?1:-1))}</script>'
const path = join(out, 'index.html')
fs.writeFileSync(path, html)
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
try {
  const page = await browser.newPage({ offline: true })
  for (const width of [775, 1024, 1280])
    for (const variant of 'abc') {
      await page.setViewportSize({ width, height: width === 775 ? 540 : 800 })
      await page.goto(pathToFileURL(path).href + '?variant=' + variant)
      const metrics = await page.evaluate(() => {
        const stage = document.querySelector('figure'),
          rail = document.querySelector('aside')
        return {
          overflow: document.body.scrollWidth - innerWidth,
          frameWidth: Math.round(Math.min(stage.offsetWidth, (stage.offsetHeight * 9) / 16) * 0.96),
          scroll: Math.max(
            rail.scrollWidth - rail.clientWidth,
            rail.scrollHeight - rail.clientHeight,
          ),
        }
      })
      console.log(width, variant, metrics)
      await page.locator('aside button').last().click()
      await page.getByText('镜头 06').waitFor()
      await page.keyboard.press('ArrowRight')
      if (width === 1280) await page.screenshot({ path: join(out, variant + '.png') })
    }
} finally {
  await browser.close()
}
