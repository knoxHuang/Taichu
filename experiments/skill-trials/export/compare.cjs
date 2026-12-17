const fs = require('node:fs')
const { gzipSync, gunzipSync } = require('node:zlib')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const hash = data => createHash('sha256').update(data).digest('hex')
const source = Buffer.from('abcdef'.repeat(2048))
const root = fs.mkdtempSync('./gzip-')
console.log(process.version, root, source.length)
for (const mode of ['shared', 'separate']) {
  const dir = root + '/' + mode
  fs.mkdirSync(dir)
  const records = [1, 9].map((level, i) => {
    const path = dir + '/' + (mode === 'shared' ? 'out' : 'attempt-' + (i + 1)) + '.gz'
    const data = gzipSync(source, {level})
    fs.writeFileSync(path, data)
    const saved = fs.readFileSync(path)
    assert(saved.equals(data))
    assert(gunzipSync(saved).equals(source))
    console.log('written', level, path, data.length, hash(saved), 'round trip OK')
    return {path, digest:hash(saved)}
  })
  assert.notEqual(records[0].digest, records[1].digest)
  console.log('files', fs.readdirSync(dir))
  for (const {path, digest} of records) {
    const read = fs.readFileSync(path)
    console.log('reread', path, hash(read), 'same archive', digest === hash(read), 'same text', gunzipSync(read).equals(source))
  }
}
