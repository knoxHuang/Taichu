// Replay a renderer snapshot with alternative layout constraints. No Electron APIs.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
const base = process.argv[2]
if (!base) throw Error('Expected output directory of walk.mjs --layout')
const out = mkdtempSync('/tmp/taichu-fit-lab-')
const read = (name) => readFileSync(join(base, name), 'utf8')
const names = [
  'home',
  'short',
  'chat',
  'long',
  'studio',
  'photo',
  'assets',
  'center',
  'general',
  'archive',
  'models',
  'add',
]
const screens = Object.fromEntries(names.map((name) => [name, read(name + '.html')]))
const html = readFileSync(new URL('fit.html', import.meta.url), 'utf8')
writeFileSync(
  join(out, 'index.html'),
  html
    .replace('/*snapshot*/', () => read('base.css'))
    .replace('/*data*/{}', () => JSON.stringify(screens).replaceAll('<', '\\u003c')),
)
console.log(out)
