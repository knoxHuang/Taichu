import fs from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { agentNames, type AgentId, type AgentInstall } from './models.ts'

const execute = promisify(execFile)
const home = homedir()
const codexApp =
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'

// Discovery is read-only. Never execute PATH entries to identify an unknown program.
function installations(id: AgentId) {
  const dirs = [
    join(home, '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...(process.env.PATH ?? '').split(':').filter((d) => d.startsWith('/')),
  ]
  if (id === 'opencode') dirs.push(join(home, '.opencode/bin'))
  const paths = dirs.map((dir) => join(dir, id))
  if (id === 'codex') paths.push(codexApp)
  const files = new Set<string>()
  let broken = false
  for (const path of new Set(paths)) {
    try {
      if (fs.lstatSync(path).isSymbolicLink() && !fs.existsSync(path)) broken = true
      const file = fs.realpathSync(path)
      if (!fs.statSync(file).isFile()) continue
      fs.accessSync(file, fs.constants.X_OK)
      files.add(file)
    } catch {
      /* unavailable */
    }
  }
  return { files, broken }
}

export async function codexBinary() {
  for (const file of installations('codex').files) {
    try {
      // Verify the signed CLI before running either the version probe or a turn.
      await execute(
        '/usr/bin/codesign',
        [
          '--verify',
          '--strict',
          '-R=anchor apple generic and identifier "codex" and certificate leaf[subject.OU] = "2DC432GLL2"',
          file,
        ],
        { timeout: 3500 },
      )
      return file
    } catch {
      /* try another installation */
    }
  }
}

export async function scanAgents(piDir: string): Promise<AgentInstall[]> {
  return Promise.all(
    (Object.keys(agentNames) as AgentId[]).map(async (id): Promise<AgentInstall> => {
      const { files, broken } = installations(id)
      const count = files.size
      if (id === 'pi') {
        try {
          const pkg = JSON.parse(fs.readFileSync(join(piDir, 'package.json'), 'utf8'))
          if (
            pkg.name === '@earendil-works/pi-coding-agent' &&
            fs.existsSync(join(piDir, 'dist/bundle/cli.js'))
          ) {
            if (pkg.version === '1.10.0') return { id, installed: true, version: '1.10.0' }
            return { id, installed: true, issue: '太初需要 Pi 1.10.0' }
          }
        } catch {
          /* check command-only installations below */
        }
      }
      if (!count)
        return { id, installed: false, issue: broken ? '安装链接已失效，请重新安装。' : undefined }
      if (id === 'codex') {
        const file = await codexBinary()
        if (file)
          try {
            const { stdout } = await execute(file, ['--version'], {
              cwd: '/',
              env: { PATH: '/usr/bin:/bin' },
              timeout: 3000,
              maxBuffer: 2048,
            })
            const version = /^codex-cli (\d+\.\d+\.\d+)/.exec(stdout)?.[1]
            if (version) return { id, installed: true, count, version }
          } catch {
            /* fail closed */
          }
        return { id, installed: true, issue: '未能验证官方 CLI 的签名或版本' }
      }
      return {
        id,
        installed: true,
        issue: id === 'pi' ? '请配置太初专用的 Pi 1.10.0 目录' : '太初尚未接入此 Agent',
      }
    }),
  )
}
