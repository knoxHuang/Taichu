import fs from 'node:fs'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fail } from '../shared/protocol.ts'

const require = createRequire(import.meta.url)

const roots = [
  ['通用', '.agents/skills'],
  ['Pi', '.pi/skills'],
  ['Codex', '.codex/skills'],
  ['Claude Code', '.claude/skills'],
  ['DSH', '.dsh/skills'],
] as const

type Source = { root: string; path: string; source: string }
type Entry = { id: string; name: string; description: string; sources: string[] }

// The catalog exposes metadata only. Never follow a workspace link outside
// its skill directory or pass the agent a filesystem path or executable.
function read(file: Source) {
  const path = fs.realpathSync(file.path)
  if (!path.startsWith(file.root + sep)) return
  const stat = fs.lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 131072) return
  const raw = fs
    .readFileSync(path, 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
  const match = /^---[ \t]*\n([\s\S]+?)\n---[ \t]*\n([\s\S]*)$/.exec(raw)
  if (!match?.[1] || !match[2]?.trim() || match[1].length > 16384) return
  const { parse }: typeof import('yaml') = require('yaml')
  const meta = parse(match[1], { schema: 'core', maxAliasCount: 0 })
  const { name, description } = meta ?? {}
  if (
    meta?.['user-invocable'] === false ||
    typeof name !== 'string' ||
    !/^[\p{L}\p{N}._-]{1,64}$/u.test(name) ||
    typeof description !== 'string' ||
    !description.trim()
  )
    return
  // Optional dependency declaration. It can restrict a tool turn, never authorize a tool.
  const required = meta.metadata?.['taichu-tools']
  if (
    required !== undefined &&
    (typeof required !== 'string' || !required.trim() || required.length > 1024)
  )
    return
  const tools: string[] = required?.trim().split(/\s+/) ?? []
  if (tools.some((t) => !/^[a-z][a-z0-9_-]{0,63}$/.test(t))) return
  const body = match[2].trim()
  const id = name + ':' + createHash('sha256').update(raw).digest('hex')
  return {
    id,
    name,
    tools,
    description: description.replace(/\s+/g, ' ').trim().slice(0, 260),
    body,
  }
}

export function skillLibrary(directory: string, home = homedir()) {
  const entries = new Map<string, { meta: Entry; file: Source }>()
  function scan() {
    entries.clear()
    for (const [base, scope] of [
      [directory, '项目'],
      [home, '个人'],
    ] as const) {
      const canonical = fs.realpathSync(base)
      const paths = roots.map(([name, relative]) => ({
        root: join(canonical, base === home && name === 'Pi' ? '.pi/agent/skills' : relative),
        source: scope + ' · ' + name,
      }))
      // Only accept real roots. User-level aliases within these roots are common.
      const allowed = paths.filter(({ root }) => {
        try {
          return fs.realpathSync(root) === root && fs.statSync(root).isDirectory()
        } catch {
          return false
        }
      })
      for (const { root, source } of allowed) {
        const visited = new Set<string>()
        function walk(folder: string, depth: number) {
          if (depth > 6 || visited.size >= 1024) return
          try {
            const real = fs.realpathSync(folder)
            const owner = allowed.find(
              (r) =>
                (r.root === root || base === home) &&
                (real === r.root || real.startsWith(r.root + sep)),
            )
            if (!owner || visited.has(real)) return
            visited.add(real)
            const children = fs.readdirSync(real, { withFileTypes: true })
            if (children.some((c) => c.name === 'SKILL.md')) {
              const file = { root: owner.root, path: join(real, 'SKILL.md'), source }
              const item = read(file)
              if (!item) return
              const { id, name, description } = item
              const existing = entries.get(id)
              if (!existing)
                entries.set(id, { file, meta: { id, name, description, sources: [source] } })
              else if (!existing.meta.sources.includes(source)) existing.meta.sources.push(source)
              return
            }
            for (const child of children)
              if (
                !child.name.startsWith('.') &&
                child.name !== 'node_modules' &&
                (child.isDirectory() || child.isSymbolicLink())
              )
                walk(join(real, child.name), depth + 1)
          } catch {
            /* Missing, malformed and unreadable skills do not hide their peers. */
          }
        }
        walk(root, 0)
      }
    }
    return Array.from(entries.values(), (v) => v.meta)
  }
  function resolve(id: string) {
    const entry = entries.get(id)
    if (entry) {
      try {
        const item = read(entry.file)
        if (item?.id === id) return item
      } catch {
        /* Changed after selection. */
      }
    }
    fail('CHAT_REFERENCE')
  }
  return { scan, resolve }
}
