import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import { digest } from './artifacts.ts'
import type { execution } from './execution.ts'
import { askModel } from './agent/text.ts'
import { createProject } from './compositionProject.ts'
import { fail, type Snapshot } from '../shared/protocol.ts'
import {
  entrances,
  initialSheet,
  templates,
  textAction,
  validComposition,
  validPlan,
  validSheet,
  type Entry,
  type Library,
  type LibraryRequest,
  type LibraryResult,
  type Entrance,
} from '../shared/composition.ts'

const pages = Object.keys(entrances) as Entrance[]
const notAllowed = new Set(['workspace', 'catalog', 'temporary', ...pages])
const planSystem =
  '根据需求选择一个太初模板。只回答一个 JSON 对象，例如 {"name":"任务管理","kind":"data","parts":["search","filter","form"],"todo":""}。name 最多 40 字。kind 对应以下键，parts 只能从对应列表选择，tool 必须选一个动作（dedupe 按行去重，json 格式化，count 统计非空白字符）。todo 简述需要另行开发的功能，最多 100 字。不能生成代码、授予权限或执行请求。模板：' +
  JSON.stringify(templates)

// The database lives next to the authenticated local endpoints. No workspace can
// supply definitions or opt another workspace into a tool. Serialize preference
// changes across Core processes, but keep each document's revision independent.
export function library(
  root: string,
  initial: Snapshot,
  temporary: boolean,
  reserved: Set<string>,
) {
  const path = join(root, 'library.sqlite')
  const dir = join(fs.realpathSync(root), '..', 'Taichu', 'Packs')
  const stat = fs.lstatSync(path, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1)) fail('PACK_STORAGE')
  const db = new DatabaseSync(path, { timeout: 1500 })
  db.exec(`CREATE TABLE IF NOT EXISTS catalog (k INTEGER PRIMARY KEY, version TEXT NOT NULL);
 INSERT OR IGNORE INTO catalog VALUES(1,'initial');
 CREATE TABLE IF NOT EXISTS packs(id TEXT PRIMARY KEY, spec TEXT NOT NULL, removed INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS preferences(scope TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(scope,id));
 CREATE TABLE IF NOT EXISTS sheets(scope TEXT NOT NULL,id TEXT NOT NULL,rev INTEGER NOT NULL,content TEXT NOT NULL, PRIMARY KEY(scope,id))`)
  const scope = JSON.stringify([initial.directory, initial.workspaceId])
  // The global token is only for project definitions and app-wide entrances.
  // A local toggle must not invalidate another workspace's running request.
  db.exec('CREATE TABLE IF NOT EXISTS revisions (scope TEXT PRIMARY KEY, version TEXT NOT NULL)')
  if (temporary)
    db.exec(
      'PRAGMA temp_store=MEMORY; CREATE TEMP TABLE sheets AS SELECT * FROM main.sheets WHERE 0; CREATE UNIQUE INDEX temp.one_sheet ON sheets(scope,id)',
    )
  const version = db.prepare(
    "SELECT version || '.' || coalesce((SELECT version FROM revisions WHERE scope=?),'') AS version FROM catalog WHERE k=1",
  )
  const token = () => String(version.get(scope)!.version)
  const flags = db.prepare('SELECT id FROM preferences WHERE scope=?')
  const getFlags = (key: string) => new Set(flags.all(key).map((r) => String(r.id)))
  function flag(key: string, id: string, value: boolean) {
    db.prepare(
      value
        ? 'INSERT OR IGNORE INTO preferences VALUES(?,?)'
        : 'DELETE FROM preferences WHERE scope=? AND id=?',
    ).run(key, id)
  }
  const offKey = 'off:' + scope
  const disabled = () => getFlags(offKey)
  let cached: Library | undefined
  function transaction<T>(fn: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function read(): Library {
    const v = token()
    if (cached?.version === v) return cached
    const enabled = getFlags(scope),
      hidden = getFlags('app')
    const entries: Entry[] = db
      .prepare('SELECT * FROM packs ORDER BY rowid DESC')
      .all()
      .map((row) => {
        const pack = JSON.parse(String(row.spec))
        if (!validComposition(pack) || pack.id !== row.id) fail('PACK_STORAGE')
        return {
          ...pack,
          removed: !!row.removed,
          enabled: !row.removed && enabled.has(pack.id) && !reserved.has(pack.id),
        }
      })
    if (token() !== v) fail('CHANGED')
    return (cached = {
      version: v,
      directory: dir,
      hidden: pages.filter((p) => hidden.has(p)),
      tools: enabled.has(':tools'),
      entries,
    })
  }
  function find(id: string, includeRemoved = false) {
    const pack = read().entries.find((p) => p.id === id && (includeRemoved || !p.removed))
    if (!pack || reserved.has(id)) fail('DISABLED')
    return pack
  }
  function document(id: string) {
    const row = db.prepare('SELECT * FROM sheets WHERE scope=? AND id=?').get(scope, id)
    const sheet = row ? JSON.parse(String(row.content)) : initialSheet()
    if (!validSheet(sheet)) fail('PACK_STORAGE')
    return { sheet, base: Number(row?.rev ?? 0) }
  }
  function current(x: LibraryRequest) {
    if (
      x.epoch !== initial.epoch ||
      x.workspaceId !== initial.workspaceId ||
      x.version !== read().version
    )
      fail('PACK_CONFLICT')
  }
  function mutate(x: LibraryRequest) {
    const a = x.action
    return transaction(() => {
      current(x)
      switch (a.type) {
        case 'create': {
          const p = a.pack
          if (!validComposition(p) || typeof a.enable !== 'boolean' || p.name.trim() !== p.name)
            fail('PACK_INVALID')
          const all = read().entries
          if (all.length >= 256) fail('CATALOG_LIMIT')
          if (
            notAllowed.has(p.id) ||
            reserved.has(p.id) ||
            [...Object.values(entrances), '创建能力包', '能力管理器', '新对话', '项目'].includes(
              p.name,
            ) ||
            all.some((v) => v.id === p.id || v.name === p.name)
          )
            fail('PACK_EXISTS')
          createProject(dir, p)
          db.prepare('INSERT INTO packs VALUES(?,?,0)').run(p.id, JSON.stringify(p))
          if (a.enable) flag(scope, p.id, true)
          break
        }
        case 'switch':
          if (typeof a.enable !== 'boolean') fail('DENIED')
          if (pages.some((id) => a.id === id)) flag('app', a.id, !a.enable)
          else flag(scope, find(a.id).id, a.enable)
          break
        case 'tools':
          if (typeof a.enable !== 'boolean') fail('DENIED')
          flag(scope, ':tools', a.enable)
          break
        case 'defaults':
        case 'disableAll': {
          const off = a.type === 'disableAll'
          for (const p of pages) flag('app', p, off)
          db.prepare('DELETE FROM preferences WHERE scope=?').run(scope)
          for (const id of reserved) flag(offKey, id, off)
          break
        }
        case 'remove':
        case 'restore': {
          const p = find(a.id, true)
          if (p.removed !== (a.type === 'restore')) fail('PACK_CONFLICT')
          db.prepare('UPDATE packs SET removed=? WHERE id=?').run(Number(!p.removed), p.id)
          db.prepare("DELETE FROM preferences WHERE id=? AND scope LIKE '[%'").run(p.id)
          break
        }
        default:
          fail('DENIED')
      }
      if (a.type === 'tools' || (a.type === 'switch' && !pages.some((id) => id === a.id))) {
        db.prepare('INSERT OR REPLACE INTO revisions VALUES(?,?)').run(scope, randomUUID())
      } else db.prepare('UPDATE catalog SET version=? WHERE k=1').run(randomUUID())
    })
  }
  let pending: AbortController | undefined
  async function handle(
    x: LibraryRequest,
    snapshot: () => Snapshot,
    signal: AbortSignal,
    publish: ReturnType<typeof execution>['publishText'],
  ): Promise<LibraryResult> {
    current(x)
    const a = x.action
    if (!a || typeof a !== 'object') fail('DENIED')
    if (
      a.type === 'read' ||
      a.type === 'save' ||
      a.type === 'compute' ||
      (a.type === 'ask' && !a.preview)
    ) {
      if (!find(a.id).enabled) fail('DISABLED')
    }
    if (a.type === 'publish') {
      if (
        temporary ||
        read().hidden.includes('assets') ||
        typeof a.command !== 'string' ||
        !/^[a-z0-9-]{1,64}$/.test(a.command)
      )
        fail('DENIED')
      let text: string, provider: string
      if (a.source === 'reply') {
        if (read().hidden.includes('home')) fail('DENIED')
        text = snapshot().turns?.find((t) => t.id === a.id)?.reply ?? fail('CHANGED')
        provider = 'home'
      } else if (a.source === 'sheet') {
        const p = find(a.id)
        const { base, sheet } = document(p.id)
        if (!p.enabled || base !== a.base || base < 1) fail('PACK_CONFLICT')
        provider = 'pack.' + p.id
        text = [
          ...sheet.notes.map((n) => n.text),
          ...sheet.rows.map((r) =>
            [r.title, r.owner, ['待开始', '进行中', '已完成'][r.status]].join('　'),
          ),
          ...sheet.chats.flatMap((chat) => chat.map((t) => t.ask + '\n' + t.answer)),
        ].join('\n\n')
      } else fail('DENIED')
      current(x)
      const bytes = Buffer.from(text)
      const artifact = publish(
        {
          kind: 'txt',
          format: 1,
          action: 'export',
          provider,
          revision: a.revision,
          command: a.command,
          generation: x.version,
          version: 1,
          source: digest(bytes),
        },
        bytes,
      )
      return { output: artifact.id }
    }
    if (a.type === 'read') return document(a.id)
    if (a.type === 'compute') {
      const p = find(a.id)
      if (p.kind !== 'tool') fail('DENIED')
      return { output: textAction(p.parts[0], a.text) }
    }
    if (a.type === 'reveal') {
      const path = join(dir, find(a.id, true).id)
      if (
        !fs.lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ||
        fs.realpathSync(path) !== path
      )
        fail('PACK_STORAGE')
      return { output: path }
    }
    if (a.type === 'save') {
      const pack = find(a.id)
      if (pack.kind === 'tool') fail('DENIED')
      if (!validSheet(a.sheet) || Buffer.byteLength(JSON.stringify(a.sheet)) > 256000)
        fail('PACK_LIMIT')
      if (
        (pack.kind !== 'data' && a.sheet.rows.length) ||
        (!['doc', 'canvas'].includes(pack.kind) &&
          !pack.parts.includes('note') &&
          a.sheet.notes.length) ||
        (pack.kind !== 'chat' &&
          !pack.parts.includes('assistant') &&
          a.sheet.chats.some((t) => t.length))
      )
        fail('PACK_INVALID')
      return transaction(() => {
        current(x)
        if (a.base !== document(a.id).base) fail('PACK_CONFLICT')
        db.prepare('INSERT OR REPLACE INTO sheets VALUES(?,?,?,?)').run(
          scope,
          a.id,
          a.base + 1,
          JSON.stringify(a.sheet),
        )
        return { base: document(a.id).base }
      })
    }
    if (a.type === 'plan' || a.type === 'ask') {
      const s = snapshot()
      if (!s.nativeTools || s.agent?.remote || !s.agent || s.modelGeneration !== x.modelGeneration)
        fail('PACK_MODEL')
      if (pending) fail('MODEL_BUSY')
      if (typeof a.text !== 'string' || !a.text.trim() || a.text.length > 2000) fail('PACK_INVALID')
      let system = planSystem,
        input = a.text
      if (a.type === 'ask') {
        const p = a.preview ?? find(a.id)
        if (a.preview && !validComposition(a.preview)) fail('PACK_INVALID')
        if (p.kind !== 'chat' && !p.parts.includes('assistant')) fail('DENIED')
        if (
          (!a.preview && document(p.id).base !== a.base) ||
          typeof a.context !== 'string' ||
          a.context.length > 4000 ||
          !validSheet({ rows: [], notes: [], chats: [a.history] })
        )
          fail('PACK_CONFLICT')
        system = '你是太初中的文字助手。只提供建议，不执行工具，不声称已修改文件。'
        input = [
          p.purpose && '用户设置的助手说明：' + p.purpose,
          a.context && '参考内容：' + a.context,
          a.history.length ? '最近对话：' + JSON.stringify(a.history.slice(-3)) : '',
          '用户当前问题：',
          a.text,
        ]
          .filter(Boolean)
          .join('\n')
        if (input.length > 14000) fail('INPUT_LIMIT')
      }
      const ctrl = (pending = new AbortController())
      try {
        let usage: LibraryResult['usage']
        const answer = await askModel(input, AbortSignal.any([signal, ctrl.signal]), {
          kind: 'chat',
          system,
          onText: () => {},
          onUsage: (value) => {
            usage = value
          },
        })
        current(x)
        if (
          signal.aborted ||
          ctrl.signal.aborted ||
          snapshot().modelGeneration !== s.modelGeneration
        )
          fail('CHANGED')
        if (a.type === 'ask') {
          if (!a.preview && document(a.id).base !== a.base) fail('PACK_CONFLICT')
          return { output: answer, usage }
        }
        try {
          const p = JSON.parse(
            answer
              .trim()
              .replace(/^\x60{3}(?:json)?\s*/i, '')
              .replace(/\s*\x60{3}$/, ''),
          )
          if (validPlan(p))
            return { plan: { name: p.name.trim(), kind: p.kind, parts: p.parts, todo: p.todo }, usage }
        } catch {}
        fail('PACK_INVALID')
      } finally {
        pending = undefined
      }
    }
    mutate(x)
    pending?.abort()
    return {}
  }
  return {
    read,
    disabled,
    remember: (id: string, enable: boolean) => flag(offKey, id, !enable),
    handle,
    busy: () => !!pending,
    abort: () => pending?.abort(),
    close() {
      pending?.abort()
      if (temporary) {
        db.prepare('DELETE FROM preferences WHERE scope=? OR scope=?').run(scope, offKey)
        db.prepare('DELETE FROM revisions WHERE scope=?').run(scope)
      }
      db.close()
    },
  }
}
