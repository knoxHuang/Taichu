// X2 固定样本。预期取自独立追加顺序，不从待测游标计算。
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const expected = [['B/1/1', 'A/2/1'], []];
function isBatch(batch) {
  return Array.isArray(batch) && batch.every(id => typeof id === 'string' && id.trim());
}

try {
  const observed = JSON.parse(readFileSync(0, 'utf8'));
  if (!Array.isArray(observed) || observed.length !== 2 || !observed.every(isBatch)) {
    throw new Error('需要两批事件，每批为非空标识符组成的数组，空批次写 []');
  }
  const match = isDeepStrictEqual(observed, expected);
  console.log(JSON.stringify({ sample: 'X2', expected, observed, match }));
  process.exitCode = match ? 0 : 1;
} catch (error) {
  console.error('X2 输入无效', error.message);
  process.exitCode = 2;
}
