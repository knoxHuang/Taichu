// npm may satisfy a file dependency from its cache without reading the delivered archive.
import { createHash } from 'node:crypto'
import fs from 'node:fs'

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const source = read('package.json').devDependencies.taichu
const sdk = read('package-lock.json').packages['node_modules/taichu']
if (!/^file:vendor\/taichu-[\w.-]+\.tgz$/.test(source) || sdk?.resolved !== source)
  throw Error('SDK dependency does not match package-lock.json')
const bytes = fs.readFileSync(source.slice(5))
if ('sha512-' + createHash('sha512').update(bytes).digest('base64') !== sdk.integrity)
  throw Error('SDK integrity mismatch: ' + source)
if (
  process.argv.includes('--installed') &&
  read('node_modules/taichu/package.json').version !== sdk.version
)
  throw Error('Installed SDK version mismatch. Run npm ci.')
