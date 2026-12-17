// Run from the project root. Use only local test repositories and synthetic commits.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const tool = resolve('tools/release/preview.mjs')
const guard = resolve('tools/release/pre-push')
const cwd = fs.mkdtempSync(join(tmpdir(), 'taichu-versions-'))
const env = {
  PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'private@example.invalid',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'private@example.invalid',
}
const options = { cwd, env, encoding: 'utf8' }
const git = (...args) => execFileSync('git', args, options).trim()
const commit = (...args) => git('commit', '--allow-empty', '-qm', ...args)
const draft = join(cwd, '.git/taichu-release/CHANGELOG.md')
function preview(...args) {
  const before = git('show-ref')
  const output = execFileSync(process.execPath, [tool, ...args], options)
  assert.equal(git('show-ref'), before)
  assert.equal(git('status', '--porcelain'), '')
  return output
}

try {
  git('init', '-q', '-b', 'main')
  git('init', '-q', '--bare', '.git/receiver')
  git('remote', 'add', 'origin', '.git/receiver')
  // Detect even a read or a push dry-run against the original remote.
  git('config', 'remote.origin.uploadpack', 'touch contacted-origin && git-upload-pack')
  git('config', 'remote.origin.receivepack', 'touch contacted-origin && git-receive-pack')
  fs.writeFileSync(join(cwd, 'CHANGELOG.md'), '## 未发布\n\n人工记录\n')
  git('add', 'CHANGELOG.md')
  commit('feat: 历史功能')
  git('tag', 'taichu-foundation-v1.0')
  const fail = (...args) => spawnSync(process.execPath, [tool, ...args], options)
  assert.match(fail().stderr, /缺少可达的应用标签/)
  git('tag', '-a', 'v0.1.0', '-m', 'baseline')
  git('tag', 'v0.0.9')
  commit('docs: 整理手册')
  git('tag', 'taichu-dev-contract-v1')
  git('tag', 'v2.0.0-beta.1')
  assert.match(preview(), /无需发版/)
  commit('fix(video): 修复字幕')
  assert.match(preview(), /v0\.1\.1（patch）/)
  commit('perf: 加快读取')
  commit('feat(chat): 恢复草稿', '-m', '仅限本地的正文')
  assert.match(preview(), /v0\.2\.0（minor）/)
  assert.equal(fs.existsSync(draft), false)
  commit('refactor(cli): 修改参数', '-m', 'BREAKING CHANGE: 请改用集数')
  assert.match(preview('--changelog'), /v1\.0\.0（major）/)
  const log = fs.readFileSync(draft, 'utf8')
  for (const text of ['修复字幕', '加快读取', '恢复草稿', '请改用集数']) assert.ok(log.includes(text))
  assert.doesNotMatch(log, /private@|历史功能|整理手册|仅限本地的正文|file:|https?:|[a-f0-9]{7}/)
  preview('--changelog')
  assert.equal(fs.readFileSync(draft, 'utf8'), log)
  assert.notEqual(fail('--no-dry-run').status, 0)
  const marker = join(cwd, 'contacted-origin')
  assert.equal(fs.existsSync(marker), false)
  git('ls-remote', 'origin')
  assert.ok(fs.existsSync(marker))
  fs.copyFileSync(guard, join(cwd, '.git/hooks/pre-push'))
  for (const target of ['https://github.com/example/public.git', 'git@github.com:example/public.git']) {
    assert.equal(spawnSync(guard, ['origin', target], options).status, 1)
  }
  const blocked = spawnSync('git', ['push', 'origin', 'main', '--tags'], options)
  assert.notEqual(blocked.status, 0)
  assert.match(blocked.stderr, /已阻止直接推送/)
  assert.equal(git('--git-dir=.git/receiver', 'for-each-ref'), '')
  console.log('本地预览、版本分级、草稿、原始仓库保护和误推拦截通过。')
} finally {
  fs.rmSync(cwd, { recursive: true, force: true })
}
