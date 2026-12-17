import ts from 'typescript'

const opts=process.argv[2]?.includes('cache')?{incremental:true,tsBuildInfoFile:'./cache.tsbuildinfo'}:{}
const host = ts.createWatchCompilerHost('tsconfig.check.json', { preserveWatchOutput: true, ...opts }, ts.sys)
// Let writes in a single editor save settle, then use TypeScript's normal project invalidation.
host.setTimeout = (run, delay, ...args) => setTimeout(run, Math.min(delay, 4), ...args)
ts.createWatchProgram(host)
