import { legacyOwner, type ToolContract } from './publicTools.ts'
import fs from 'node:fs'
import { createHash, timingSafeEqual } from 'node:crypto'
import { isAbsolute, sep } from 'node:path'
import { z } from 'zod'
import { fail, type Snapshot } from '../shared/protocol.ts'
// An operator grants a named subset in an owner-only file OUTSIDE the workspace.
// No executable, token or endpoint is taken from a prompt, manifest or MCP peer.
export const name = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
const toolName = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/)
const binding = z.strictObject({
  name: toolName,
  owner: name,
  version: z.int().positive(),
  effect: z.enum(['read', 'compute']),
})
const settings = z.strictObject({
  workspaceId: z.string(),
  directory: z.string(),
  client: z
    .strictObject({
      url: z.string().regex(/^http:\/\/127\.0\.0\.1:[0-9]{4,5}\/[a-zA-Z0-9_-]+$/),
      tools: z
        .array(z.strictObject({ name, description: z.string().min(1).max(240) }))
        .min(1)
        .max(12),
    })
    .optional(),
  server: z
    .strictObject({
      keyHash: z.string().regex(/^[a-f0-9]{64}$/),
      allow: z.array(z.union([toolName, binding])).max(32),
    })
    .optional(),
})
type Policy = z.infer<typeof settings>
function policy(s: Snapshot): Policy | undefined {
  const path = process.env.TAICHU_MCP_CONFIG
  if (!path || !isAbsolute(path)) return
  try {
    if (fs.realpathSync(path).startsWith(s.directory + sep)) return
    const fd = fs.openSync(
      path,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    )
    try {
      const stat = fs.fstatSync(fd)
      if (
        !stat.isFile() ||
        stat.size > 16384 ||
        stat.uid !== process.getuid?.() ||
        stat.nlink !== 1 ||
        (stat.mode & 0o7777) !== 0o600
      )
        return
      const config = settings.parse(JSON.parse(fs.readFileSync(fd, 'utf8')))
      if (
        config.workspaceId === s.workspaceId &&
        isAbsolute(config.directory) &&
        fs.realpathSync(config.directory) === s.directory
      )
        return config
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return
  }
}

export function exportPolicy(s: Snapshot, accessKey: string) {
  const grant = policy(s)?.server
  if (
    !grant ||
    typeof accessKey !== 'string' ||
    !/^[a-f0-9]{64}$/.test(accessKey) ||
    !timingSafeEqual(
      createHash('sha256').update(accessKey).digest(),
      Buffer.from(grant.keyHash, 'hex'),
    )
  )
    fail('DENIED')
  return (owner: string, spec: ToolContract) =>
    grant.allow.some((entry) =>
      typeof entry === 'string'
        ? entry === spec.name && spec.version === 1 && legacyOwner(entry, spec.effect) === owner
        : entry.name === spec.name &&
          entry.owner === owner &&
          entry.version === spec.version &&
          entry.effect === spec.effect,
    )
}

export const importPolicy = (s: Snapshot) => policy(s)?.client
