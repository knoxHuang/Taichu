// Run in the isolated build directory, using that release's canvas dependency.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const { createCanvas } = createRequire(resolve('package.json'))('@napi-rs/canvas')
const [version, output] = process.argv.slice(2)
for (const scale of [1, 2]) {
  const canvas = createCanvas(660 * scale, 388 * scale)
  const c = canvas.getContext('2d')
  c.scale(scale, scale)
  c.fillStyle = '#f7f8f8'
  c.fillRect(0, 0, 660, 388)
  const glow = c.createRadialGradient(330, -150, 8, 330, -150, 393)
  glow.addColorStop(0, '#d8fca8')
  glow.addColorStop(0.54, '#edf7e7')
  glow.addColorStop(1, '#f7f8f800')
  c.fillStyle = glow
  c.fillRect(0, 0, 660, 388)
  c.textAlign = 'center'
  function line(font, color, y, text) {
    c.font = font
    c.fillStyle = color
    c.fillText(text, 330, y)
  }
  line('bold 28px "Hiragino Sans GB"', '#202922', 60, '安装太初')
  line('15px "Hiragino Sans GB"', '#4a5650', 94, '将「太初」拖到右侧的「应用程序」文件夹')
  c.strokeStyle = '#506553'
  c.lineWidth = 3
  c.lineJoin = c.lineCap = 'round'
  c.beginPath()
  c.moveTo(296, 200)
  c.lineTo(364, 200)
  c.moveTo(350, 186)
  c.lineTo(364, 200)
  c.lineTo(350, 214)
  c.stroke()
  line('500 13px "Avenir Next"', '#64736a', 351, 'Taichu ' + version + '    ·    Apple Silicon')
  writeFileSync(output + (scale === 2 ? '@2x' : '') + '.png', canvas.toBuffer('image/png'))
}
