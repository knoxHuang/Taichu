// Preserve the two inline trials. The "after" and select fixtures deliberately fail.
import assert from 'node:assert/strict';
import {attach as prior} from './bridge/before/router.mjs';
import {attach as changed} from './bridge/after/router.mjs';
import {select} from './sync/replay.mjs';

for (const attach of [prior, changed]) {
  for (const order of [[0, 1], [1, 0]]) {
    const replies = [];
    const results = [null, null];
    const adjust = attach('a', ({id, value}, done) => {
      replies.push(() => done({id, red: value * 50}));
    });
    [1, 2].forEach((value, index) => adjust(value).then(red => results[index] = red));
    order.forEach(index => replies[index]());
    await Promise.resolve();
    assert.deepEqual(results, attach === prior ? [50, 100] : [null, (order[0] + 1) * 50]);
    console.log(attach === prior ? 'before' : 'after', order, results);
  }
}

const rows = [['A',1,4], ['A',1,5], ['B',1,1], ['A',2,1]]
  .map(([task, attempt, seq]) => ({task, attempt, seq}));
assert.deepEqual(select(rows, 4, 'equal'), rows.slice(0, 2));
assert.deepEqual(select(rows, 4, 'numeric'), rows.slice(1, 2));
console.log('Both selectors missed the new task and retry.');
