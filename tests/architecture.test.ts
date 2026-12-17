import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { boundaries } from '../scripts/studio-boundary.ts'
import { actionHost, fixture, isolatedHost } from './support.ts'

const { allowed, check, checkSources, packImports } = boundaries(
  JSON.parse(fs.readFileSync('scripts/reviewed-actions.json', 'utf8')).filter(
    (b: unknown) => typeof b !== 'string',
  ),
)
test('dependency guard rejects layer leaks, feature coupling and cycles', () => {
  const probe = boundaries(['a', 'b'].map((id) => ({ id, feature: id, imports: [] }))).allowed
  for (const layer of ['core/packs/a/index.ts', 'renderer/a/Editor.tsx', 'desktop/aPolicy.ts']) {
    assert(probe(layer, 'shared/a.ts', true))
    assert(!probe(layer, 'shared/a.ts', false))
    assert(!probe(layer, 'shared/b.ts', true))
  }
  assert(!probe('shared/a.ts', 'shared/client.ts', true))
  assert(!packImports.get('sample')?.includes('node:fs'))
  assert(!packImports.get('notes')?.includes('node:child_process'))
  assert(!allowed('core/packs/sample/index.ts', 'core/workspaceHost.ts', true))
  assert(!allowed('core/packs/sample/index.ts', 'core/packs/other/index.ts', false))
  assert(!allowed('core/agent/pi/tools.ts', 'core/commands.ts', false))
  assert(!allowed('core/chat.ts', 'core/agent/pi/response.ts', false))
  assert(!allowed('core/toolCatalog.ts', 'core/agent/pi/rpc.ts', false))
  assert(!allowed('desktop/main.ts', 'core/store.ts', false))
  assert(!allowed('renderer/studioViews.ts', 'renderer/video/useStudio.ts', false))
  assert(!allowed('renderer/studioViews.ts', 'renderer/video/VideoStudio.tsx', false))
  assert(allowed('renderer/video/view.ts', 'renderer/video/VideoStudio.tsx', false))
  assert(!allowed('renderer/main.tsx', 'desktop/bridge.ts', false))
  assert(!allowed('renderer/chat/Chat.tsx', 'renderer/settings/Models.tsx', false))
  assert(!allowed('renderer/Records.tsx', 'renderer/settings/Models.tsx', false))
  assert(!allowed('renderer/example/Panel.tsx', 'renderer/chat/Chat.tsx', false))
  assert(!allowed('renderer/Records.tsx', 'renderer/extensions/Artifacts.tsx', false))
  assert(!allowed('shared/protocol.ts', 'shared/client.ts', true))
  assert.throws(
    () =>
      check(
        new Map([
          ['a', ['b']],
          ['b', ['a']],
        ]),
      ),
    /cycle: a -> b -> a/,
  )
})
test('production dependency graph, including types, re-exports, require and dynamic imports', (t) => {
  t.diagnostic(checkSources(resolve('src')))
})
test('reviewed actions stay acyclic with generated imports and package types', (t) => {
  const f = fixture(t)
  actionHost(f, 'first', 'second', 'third')
  t.diagnostic(checkSources(join(f.home, 'src')))
})
test('a new isolated host ignores a pre-existing action list', async (t) => {
  const f = fixture(t)
  actionHost(f, 'first')
  const { entry } = isolatedHost(f)
  await f.core(f.dir, '', entry).ready
  const s = await f.cli('open', f.dir)
  assert.deepEqual(
    s.extensions.map((p: { id: string }) => p.id),
    [],
  )
})
