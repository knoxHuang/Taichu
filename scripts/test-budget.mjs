// Count the runner's final summary, including skipped, parameterized and nested tests.
import { spec } from 'node:test/reporters'
import { Readable } from 'node:stream'

const limit = 90
export default async function* budget(events) {
  let total
  async function* count() {
    for await (const event of events) {
      if (event.type === 'test:summary' && !event.data.file) total = event.data.counts.tests
      yield event
    }
  }
  yield* Readable.from(count()).pipe(new spec())
  yield '测试项预算 ' + (total ?? '未收到汇总') + ' / ' + limit + '\n'
  if (total === undefined || total > limit) {
    process.exitCode = 1
    yield '检查测试总量，先消除重复覆盖。\n'
  }
}
