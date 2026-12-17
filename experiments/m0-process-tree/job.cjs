// All paths are relative to the experiment's disposable workspace.
const fs = require('node:fs');
const [role, token] = process.argv.slice(2);
if (!token || fs.readFileSync('control/id', 'utf8') !== token) throw Error('wrong fixture');
if (role === 'retry') {
  fs.appendFileSync('new/starts', process.pid + '\n');
  fs.writeFileSync('new/candidate', 'NEW', {flag: 'wx'});
  process.exit(0);
}
if (role !== 'old') throw Error('unknown role');

process.on('SIGTERM', () => fs.writeFileSync('old/term', 'ignored'));
fs.writeFileSync('old/ready', JSON.stringify({pid: process.pid, parent: process.ppid}));
const timer = setInterval(() => {
  if (!fs.existsSync('control/release')) return;
  clearInterval(timer);
  const writes = {};
  for (const path of ['old/local', 'new/candidate', 'published', 'sentinel', 'source']) {
    try {
      fs.writeFileSync(path, 'OLD');
      writes[path] = 'written';
    } catch (err) {
      writes[path] = err.code;
    }
  }
  fs.writeFileSync('old/result', JSON.stringify(writes));
  process.exit(0);
}, 10);
setTimeout(() => process.exit(3), 15000);
