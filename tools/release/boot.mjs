import { join } from 'node:path'

// The signed app has no shell launcher. Keep the same Core runtime and workspace argument index.
process.env.TAICHU_NODE = join(process.resourcesPath, '..', 'Helpers', 'node')
process.argv.splice(1, 0, join(import.meta.dirname, 'dist', 'desktop', 'main.js'))
await import('./dist/desktop/main.js')
