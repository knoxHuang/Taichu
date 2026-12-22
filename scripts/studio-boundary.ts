import assert from 'node:assert/strict'
import { isBuiltin } from 'node:module'
import fs from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'

const layers: Record<string, string[]> = {
  core: ['core', 'shared'],
  desktop: ['desktop', 'shared'],
  renderer: ['renderer', 'shared'],
  shared: ['shared'],
  'studio.ts': ['shared'],
  'cli.ts': ['shared'],
  'mcp.ts': ['shared'],
}
const browserShared = new Set([
  'models.ts',
  'videoModels.ts',
  'threads.ts',
  'controls.ts',
  'composition.ts',
  'capabilities.ts',
  'studio.ts',
  'chatContext.ts',
  'editorCommand.ts',
  'protocol.ts',
])
export type Binding = {
  id: string
  feature: string
  imports: string[]
  sharedRuntime?: boolean
}

export function boundaries(bindings: Binding[]) {
  const packImports = new Map(bindings.map((b) => [b.id, b.imports]))
  const owners = new Map<string, Binding>()
  for (const b of bindings) {
    if (
      typeof b.feature !== 'string' ||
      !/^[a-z][a-z0-9-]{0,47}$/.test(b.feature) ||
      owners.has(b.feature) ||
      browserShared.has(b.feature + '.ts') ||
      ['ui', 'chat', 'extensions', 'settings', 'studio'].includes(b.feature) ||
      !Array.isArray(b.imports) ||
      !b.imports.every((m) => typeof m === 'string')
    )
      throw Error('Invalid studio binding: ' + b.id)
    owners.set(b.feature, b)
  }
  function owner(file: string) {
    const [layer, name, id] = file.split('/')
    if (layer === 'core' && name === 'packs') return id
    if (layer === 'renderer' && id) return owners.get(name)?.id
    if (layer === 'desktop' && name.endsWith('Policy.ts')) return owners.get(name.slice(0, -9))?.id
    if (layer === 'shared') return owners.get(name.slice(0, -3))?.id
  }
  function allowed(file: string, target: string, typeOnly: boolean) {
    const [from, group] = file.split('/')
    const [to, area] = target.split('/')
    if (file === 'studio.ts' && typeOnly)
      return [
        'shared/protocol.ts',
        'core/pack.ts',
        'core/defineOperation.ts',
        'desktop/studioPolicy.ts',
        'renderer/ui/StudioSlot.tsx',
      ].includes(target)
    const sourceOwner = owner(file)
    const targetOwner = owner(target)
    if (to === 'shared' && targetOwner)
      return (
        sourceOwner === targetOwner &&
        (typeOnly || owners.get(area.slice(0, -3))?.sharedRuntime === true)
      )
    if (from === 'shared' && sourceOwner) return typeOnly && target === 'shared/studio.ts'
    if (targetOwner && sourceOwner !== targetOwner && (to === 'desktop' || to === 'renderer'))
      return false
    if (from === 'desktop' && sourceOwner)
      return (typeOnly && target === 'desktop/studioPolicy.ts') || target === 'shared/protocol.ts'
    if (from === 'core' && group === 'packs')
      return (
        (typeOnly && target === 'core/pack.ts') ||
        (!!sourceOwner && packImports.has(sourceOwner) && target === 'shared/studio.ts') ||
        target.startsWith('core/packs/' + file.split('/')[2] + '/')
      )
    // The Pi adapter exchanges RPC events. Only the host may authorize and dispatch actions.
    if (file.startsWith('core/agent/pi/'))
      return (
        target.startsWith('core/agent/pi/') ||
        ['core/sandbox.ts', 'shared/protocol.ts', 'shared/piRuntime.ts'].includes(target)
      )
    if (file === 'core/toolCatalog.ts' && target.startsWith('core/agent/')) return false
    if (target.startsWith('core/agent/pi/') && target !== 'core/agent/pi/rpc.ts') return false
    if (from === 'renderer' && target === 'desktop/bridge.ts') return typeOnly
    if (!layers[from]?.includes(to)) return false
    if (from === 'renderer' || (from === 'shared' && browserShared.has(group))) {
      if (to === 'shared') return browserShared.has(area)
      // Only the application entry assembles features, including new folders and root-level pages.
      if (from === 'renderer' && file !== 'renderer/main.tsx')
        return group === area || area === 'ui' || (group !== 'ui' && area === 'workspace.ts')
    }
    return !(from === 'core' && ['shared/client.ts', 'shared/actions.ts'].includes(target))
  }

  function check(graph: Map<string, string[]>) {
    const seen = new Set<string>()
    function visit(file: string, path: string[]) {
      assert(!path.includes(file), 'cycle: ' + [...path, file].join(' -> '))
      if (seen.has(file)) return
      seen.add(file)
      for (const edge of graph.get(file) ?? []) visit(edge, [...path, file])
    }
    for (const key of graph.keys()) visit(key, [])
  }
  function checkSources(root: string, contracts?: string) {
    const graph = new Map<string, string[]>()
    const problems: string[] = []
    for (const file of fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
      if (!/\.(?:c|m)?tsx?$/.test(file)) continue
      if (contracts && file.endsWith('.d.ts')) continue
      const source = ts.createSourceFile(
        file,
        fs.readFileSync(join(root, file), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      )
      const edges: string[] = []
      graph.set(file, edges)
      function visit(node: ts.Node) {
        let spec: ts.Node | undefined,
          types = false
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          spec = node.moduleSpecifier
          types = ts.isImportDeclaration(node) ? !!node.importClause?.isTypeOnly : node.isTypeOnly
        } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
          spec = node.argument.literal
          types = true
        } else if (
          ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            node.expression.getText(source) === 'require')
        )
          spec = node.arguments[0]
        if (spec) {
          const where =
            file +
            ':' +
            (source.getLineAndCharacterOfPosition(node.getStart()).line + 1) +
            ' -> ' +
            spec.getText(source)
          if (!ts.isStringLiteralLike(spec)) problems.push(where)
          else if (spec.text.startsWith('.') || spec.text.startsWith('/')) {
            const target = relative(root, resolve(root, dirname(file), spec.text))
            if (
              !allowed(file, target, types) ||
              !(
                fs.existsSync(join(root, target)) ||
                (contracts && fs.existsSync(join(contracts, target.replace(/\.tsx?$/, '.d.ts'))))
              )
            )
              problems.push(where)
            edges.push(target)
          } else if (spec.text === 'taichu/studio' && owner(file)) {
            if (file.startsWith('shared/') && !types) problems.push(where)
          } else if (owner(file) && (file.startsWith('shared/') || file.startsWith('desktop/'))) {
            problems.push(where)
          } else if (file.startsWith('core/packs/')) {
            if (!packImports.get(file.split('/')[2])?.includes(spec.text)) problems.push(where)
          } else {
            const browser =
              file.startsWith('renderer/') || browserShared.has(file.replace(/^shared\//, ''))
            if (
              browser
                ? isBuiltin(spec.text) ||
                  !['lucide-react', 'react', 'react-dom', 'react-markdown'].includes(
                    spec.text.split('/')[0],
                  )
                : !(
                    isBuiltin(spec.text) ||
                    (file === 'core/skills.ts' && spec.text === 'yaml') ||
                    ([
                      'core/operations.ts',
                      'core/studio/host.ts',
                      'core/studio/discovery.ts',
                      'core/defineOperation.ts',
                      'core/mcpClient.ts',
                      'core/mcpPolicy.ts',
                      'core/editorOperations.ts',
                    ].includes(file) &&
                      spec.text === 'zod') ||
                    (file === 'core/mcpClient.ts' &&
                      spec.text === '@modelcontextprotocol/client') ||
                    (file === 'mcp.ts' &&
                      [
                        '@modelcontextprotocol/server',
                        '@modelcontextprotocol/server/stdio',
                      ].includes(spec.text)) ||
                    (file.startsWith('desktop/') && spec.text === 'electron')
                  )
            )
              problems.push(where)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    if (process.env.TAICHU_GRAPH) console.log(JSON.stringify(Object.fromEntries(graph)))
    const summary =
      graph.size + ' modules, ' + [...graph.values()].flat().length + ' local references'
    assert.deepEqual(problems, [])
    check(graph)
    return summary
  }
  return { checkSources, allowed, check, packImports }
}
