// E2. Same 25 fps synthetic source for native video, Canvas, WebGL and WebCodecs.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
const root = mkdtempSync('/tmp/taichu-play-')
console.log(root)
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { cwd: root })
ff(
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=360x640:rate=25:duration=6',
  '-f',
  'lavfi',
  '-i',
  'sine=f=600:sample_rate=48000:duration=6',
  '-vf',
  'geq=lum=if(lt(X\\,48)*lt(Y\\,48)\\,20+N\\,lum(X\\,Y)):cb=if(lt(X\\,48)*lt(Y\\,48)\\,128\\,cb(X\\,Y)):cr=if(lt(X\\,48)*lt(Y\\,48)\\,128\\,cr(X\\,Y))',
  '-c:v',
  'libx264',
  '-crf',
  '10',
  '-pix_fmt',
  'yuv420p',
  '-preset',
  'fast',
  '-g',
  '50',
  '-bf',
  '0',
  '-x264-params',
  'aud=1:scenecut=0',
  '-c:a',
  'aac',
  'input.mp4',
)
ff(
  '-i',
  'input.mp4',
  '-an',
  '-c:v',
  'copy',
  '-bsf:v',
  'h264_mp4toannexb,filter_units=remove_types=6',
  '-f',
  'h264',
  'stream.264',
)
const bytes = readFileSync(join(root, 'stream.264'))
const starts = JSON.parse(
  execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'packet=pos', '-of', 'json', 'stream.264'],
    { cwd: root },
  ),
).packets.map((p) => Number(p.pos))
assert.equal(starts.length, 150)
const packets = starts.map((i, n) => bytes.subarray(n ? i : 0, starts[n + 1]).toString('base64'))
const frames = Array.from(
  ff(
    '-i',
    'input.mp4',
    '-vf',
    'crop=2:2:10:10,format=rgb24',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-',
  ),
).filter((v, i) => i % 12 === 0)
assert.equal(frames.length, 150)
const require = createRequire(import.meta.url)
writeFileSync(
  join(root, 'index.html'),
  '<video src="input.mp4" width="360" height="640" preload="auto" muted></video>',
)
writeFileSync(
  join(root, 'app.cjs'),
  "const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{global.win=new BrowserWindow({width:500,height:760,show:false,webPreferences:{backgroundThrottling:false}});win.loadFile(__dirname+'/index.html')})",
)
const app = await _electron.launch({
  executablePath: require('electron'),
  args: [join(root, 'app.cjs'), '--user-data-dir=' + join(root, 'profile')],
  env: { ...process.env, HOME: root },
})
try {
  const page = await app.firstWindow()
  await page.waitForFunction(
    () =>
      document.querySelector('video')?.readyState >= 2 || document.querySelector('video')?.error,
  )
  const report = await page.evaluate(
    async ({ packets, frames }) => {
      const v = document.querySelector('video')
      if (v.error) throw Error(v.error.message)
      const once = (v, n) =>
        new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(Error('Timeout ' + n)), 4500)
          v.addEventListener(
            n,
            () => {
              clearTimeout(t)
              resolve()
            },
            { once: true },
          )
        })
      const requests = [124, 7, 51, 31, 149, 0, 101, 48, 88, 139, 23, 99]
      const stats = {}
      const c = document.createElement('canvas')
      c.width = 360
      c.height = 640
      const ctx = c.getContext('2d', { willReadFrequently: true })
      const read = (source) => {
        ctx.drawImage(source, 0, 0)
        return ctx.getImageData(10, 10, 1, 1).data[0]
      }
      const gpu = document.createElement('canvas')
      gpu.width = 360
      gpu.height = 640
      const gl = gpu.getContext('webgl2')
      const texture = gl?.createTexture()
      if (gl) gl.bindTexture(gl.TEXTURE_2D, texture)
      const sample = (kind, ms, actual, frame) => {
        const acc = (stats[kind] ??= { ms: [], errors: [] })
        acc.ms.push(+ms.toFixed(2))
        if (Math.abs(frames[frame] - actual) > 2) acc.errors.push([frame, frames[frame], actual])
      }
      const start = performance.now()
      const play = once(v, 'playing')
      await v.play()
      await play
      const firstFrame = performance.now() - start
      await new Promise((r) => setTimeout(r, 1700))
      v.pause()
      const { totalVideoFrames, droppedVideoFrames } = v.getVideoPlaybackQuality()
      for (const frame of requests) {
        const now = performance.now(),
          ready = once(v, 'seeked')
        v.currentTime = (frame + 0.5) / 25
        await ready
        const seek = performance.now() - now
        const value = read(v)
        sample('html', seek, value, frame)
        sample('canvas', performance.now() - now, value, frame)
        if (gl) {
          const t = performance.now()
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v)
          const fb = gl.createFramebuffer()
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
          const pixel = new Uint8Array(4)
          gl.readPixels(10, 10, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          gl.deleteFramebuffer(fb)
          sample('glTexture', seek + (performance.now() - t), pixel[0], frame)
        }
      }
      if (texture) gl.deleteTexture(texture)
      if (window.VideoDecoder) {
        const data = packets.map((p) => Uint8Array.from(atob(p), (s) => s.charCodeAt(0)))
        for (const frame of requests) {
          let actual, error
          const t = performance.now()
          const decoder = new VideoDecoder({
            output(f) {
              if (f.timestamp === frame * 40000) actual = read(f)
              f.close()
            },
            error(e) {
              error = e.message
            },
          })
          try {
            decoder.configure({ codec: 'avc1.64001F', codedWidth: 360, codedHeight: 640 })
            for (let i = frame - (frame % 50); i <= frame; i++)
              decoder.decode(
                new EncodedVideoChunk({
                  timestamp: i * 40000,
                  type: i % 50 ? 'delta' : 'key',
                  data: data[i],
                }),
              )
            await decoder.flush()
            if (actual === undefined) throw Error('no frame')
            sample('webCodecs', performance.now() - t, actual, frame)
          } catch (e) {
            stats.decodeError = error || e.message
            break
          } finally {
            if (decoder.state !== 'closed') decoder.close()
          }
        }
      }
      v.removeAttribute('src')
      v.load()
      return { firstFrame, totalVideoFrames, droppedVideoFrames, stats }
    },
    { packets, frames },
  )
  writeFileSync(join(root, 'report.json'), JSON.stringify(report, null, 2))
  console.log(report)
  for (const [k, values] of Object.entries(report.stats)) {
    if (values.ms)
      console.log(
        k,
        values.ms.sort((a, b) => a - b)[Math.floor(values.ms.length / 2)],
        'ms',
        values.errors,
      )
  }
  assert(!report.stats.html.errors.length)
} finally {
  await app.close()
}
