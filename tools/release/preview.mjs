import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { pathToFileURL } from 'node:url'

// Only display the changelog, never the analyzer's raw messages or author metadata.
const quiet = new Writable({
  write(_chunk, _encoding, done) {
    done()
  },
})
const groups = new Map([
  ['feat', '新增功能'], ['fix', '问题修复'], ['perf', '性能优化'], ['revert', '回退'],
])
const notes = {
  linkCompare: false,
  linkReferences: false,
  writerOpts: {
    mainTemplate: `{{#each commitGroups}}
### {{title}}

{{#each commits}}
- {{#if scope}}**{{scope}}** · {{/if}}{{subject}}
{{#each notes}}
  - **不兼容变更** {{text}}
{{/each}}
{{/each}}

{{/each}}`,
    transform(commit) {
      if (/\[(skip\s+release|release\s+skip)\]/i.test(commit.message)) return
      const type = groups.get(commit.type) ?? (commit.notes.length ? '兼容性' : undefined)
      if (type) return { type, subject: commit.subject || commit.header }
    },
  },
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

async function preview(tmp, write) {
  // Discard CI credentials, Git overrides and URL rewrites before loading release plugins.
  process.env = {
    PATH: process.env.PATH,
    HOME: tmp,
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_NO_LAZY_FETCH: '1',
  }
  if (git('branch', '--show-current') !== 'main' || git('rev-parse', '--is-shallow-repository') !== 'false')
    throw Error('请在具有完整本地历史的 main 分支运行。')
  const head = git('rev-parse', 'HEAD')
  const base = git('tag', '--merged', head, '--sort=-version:refname', '--list', 'v*')
    .split('\n')
    .find(tag => /^v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(tag))
  if (!base) throw Error('缺少可达的应用标签 vX.Y.Z。请核对本地基线，不能用公开快照推算版本。')
  const start = git('rev-parse', `refs/tags/${base}^{commit}`)
  const count = git('rev-list', '--count', `${start}..${head}`)
  const root = git('rev-parse', '--show-toplevel')
  if (!fs.existsSync(new URL('./node_modules/semantic-release/package.json', import.meta.url)))
    throw Error('请先运行 npm ci --prefix tools/release --ignore-scripts。')

  // Even dryRun fetches refs and probes push permission. Give it only a temporary
  // local Git endpoint, without a checkout, original remotes or project config.
  git('init', '-q', '-b', 'main', '--template=', tmp)
  git(
    '-C', tmp, 'fetch', '-q', '--no-tags', '--no-recurse-submodules', '--update-head-ok',
    '--', root, `${head}:refs/heads/main`, `${start}:refs/tags/${base}`,
  )
  fs.writeFileSync(join(tmp, '.releaserc.json'), '{}')
  const { default: release } = await import('semantic-release')
  const result = await release({
    dryRun: true,
    ci: false,
    branches: ['main'],
    tagFormat: 'v${version}',
    repositoryUrl: pathToFileURL(join(tmp, '.git')).href,
    plugins: ['@semantic-release/commit-analyzer', ['@semantic-release/release-notes-generator', notes]],
  }, { cwd: tmp, stdout: quiet, stderr: quiet })
  if (result && (result.lastRelease?.gitTag !== base || result.nextRelease?.gitHead !== head))
    throw Error('预览范围与本地提交不符，请核对应用标签。')

  const next = result.nextRelease
  if (next && !next.notes?.trim()) throw Error('缺少更新说明，请检查提交格式。')
  const decision = next ? `建议版本 ${next.gitTag}（${next.type}），等待人工确认。` : '无需发版。'
  const draft = ['## 未发布', decision, next?.notes?.trim()].filter(Boolean).join('\n\n') + '\n'
  console.log(`基线 ${base}，截至 ${head.slice(0, 12)}，共 ${count} 次提交。仅统计已提交的改动。\n`)
  console.log(draft)
  if (write) {
    const output = git('rev-parse', '--path-format=absolute', '--git-path', 'taichu-release')
    fs.mkdirSync(output, { recursive: true, mode: 0o700 })
    if (!fs.lstatSync(output).isDirectory()) throw Error('草稿目录不能是符号链接。')
    const path = join(output, 'CHANGELOG.md')
    const file = join(output, `draft-${process.pid}`)
    fs.writeFileSync(file, draft, { mode: 0o600, flag: 'wx' })
    fs.renameSync(file, path)
    console.log('本地草稿', path)
  }
}

const tmp = fs.mkdtempSync(join(tmpdir(), 'taichu-release-'))
try {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 1 || args[0] !== '--changelog'))
    throw Error('只支持本地预览和 --changelog，不接受发布参数。')
  await preview(tmp, args.length === 1)
} catch (error) {
  console.error('预览失败。', error.message)
  process.exitCode = 1
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
