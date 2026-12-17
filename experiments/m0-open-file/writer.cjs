// Synthetic writer. The controller owns the fixture and chooses the order.
const fs = require('node:fs');
const {createInterface} = require('node:readline');
const target = process.argv[2];
if (!['current', 'stage'].includes(target)) throw Error('unexpected fixture');
const fd = fs.openSync(target, 'r+');
function say(value) { console.log(JSON.stringify(value)); }
function reopen(path) {
  try {
    fs.closeSync(fs.openSync(path, 'r+'));
    return 'opened';
  } catch (e) { return e.code; }
}
function inspect() {
  const data = Buffer.alloc(3);
  fs.readSync(fd, data, 0, 3, 0);
  const stat = fs.fstatSync(fd, {bigint:true});
  return {inode:String(stat.ino), links:Number(stat.nlink), bytes:data.toString()};
}
say({pid:process.pid, opened:inspect()});
const lines = createInterface({input:process.stdin});
lines.on('line', command => {
  if (command === 'reopen') return say({status:reopen(target)});
  if (!['late', 'late-and-open'].includes(command)) throw Error('unexpected step');
  const before = inspect();
  const currentAccess = reopen('current');
  const count = fs.writeSync(fd, Buffer.from('OLD'), 0, 3, 0);
  fs.fsyncSync(fd);
  let pathWrite = 0;
  if (command === 'late-and-open') {
    const reopened = fs.openSync('current', 'r+');
    pathWrite = fs.writeSync(reopened, Buffer.from('OLD'), 0, 3, 0);
    fs.fsyncSync(reopened);
    fs.closeSync(reopened);
  }
  say({before, currentAccess, count, pathWrite, after:inspect()});
  fs.closeSync(fd);
  lines.close();
  process.stdin.pause();
});
