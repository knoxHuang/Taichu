// Faults exist only in the test process. Stop at the real filesystem boundary.
import fs from 'node:fs'
const rename = fs.renameSync
fs.renameSync = function (from, to) {
  if (!to.endsWith('/workspace.taichu.json')) return rename(from, to)
  if (process.env.FAULT === 'before') process.kill(process.pid, 'SIGKILL')
  if (process.env.FAULT === 'io') throw Error('disk full')
  rename(from, to)
  if (process.env.FAULT === 'after') process.kill(process.pid, 'SIGKILL')
}

// Delay the last event and deliver it twice after the next complete snapshot.
if (process.env.FAULT === 'delivery') {
  const net = (await import('node:net')).default
  const write = net.Socket.prototype.write
  net.Socket.prototype.write = function (chunk, ...args) {
    if (typeof chunk === 'string' && chunk.startsWith('{"snapshot":')) {
      const msg = JSON.parse(chunk)
      if (!msg.receipt && msg.snapshot.revision === 0) this.listeningForChanges = true
      if (this.listeningForChanges && msg.snapshot.revision === 1) {
        this.held = chunk
        return true
      }
      if (this.held && msg.snapshot.revision === 2) {
        const stale = this.held
        delete this.held
        return write.call(this, chunk + stale + stale, ...args)
      }
    }
    return write.call(this, chunk, ...args)
  }
}

// Deterministic delivery controls; the real approval, request and drawing code are unchanged.
if (process.env.FAULT === 'view-order') {
  const { Socket } = await import('node:net')
  const { join } = await import('node:path')
  const end = Socket.prototype.end
  Socket.prototype.end = function (chunk, ...args) {
    if (typeof chunk === 'string' && chunk.startsWith('{"snapshot":')) {
      const { draw } = JSON.parse(chunk)
      if (draw && fs.existsSync(join(process.env.HOME, 'hold-' + draw.value))) {
        const flag = join(process.env.HOME, 'hold-' + draw.value)
        fs.writeFileSync(flag + '.waiting', JSON.stringify(draw))
        const until = Date.now() + 4000
        const timer = setInterval(() => {
          if (fs.existsSync(flag) && Date.now() < until) return
          clearInterval(timer)
          end.call(this, chunk, ...args)
          fs.writeFileSync(flag + '.released', JSON.stringify(draw))
        }, 10)
        return this
      }
    }
    return end.call(this, chunk, ...args)
  }
}

// Lose only the completed publication reply. The durable record and subscription are real.
if (['lost-publication', 'lost-query', 'lost-file'].includes(process.env.FAULT)) {
  let dropQuery = false
  const { Socket } = await import('node:net')
  const end = Socket.prototype.end
  Socket.prototype.end = function (chunk, ...args) {
    if (typeof chunk === 'string' && chunk.startsWith('{"snapshot":')) {
      const reply = JSON.parse(chunk)
      if (reply.artifact && !reply.replayed) {
        const missing =
          process.env.FAULT === 'lost-file' || fs.existsSync(process.env.HOME + '/lose-file')
        if (missing) {
          const file =
            reply.snapshot.directory +
            '/.taichu-artifacts/' +
            reply.artifact.id +
            '.' +
            reply.artifact.kind
          fs.renameSync(file, file + '.held')
        }
        dropQuery = !missing && process.env.FAULT === 'lost-query'
        return this.destroy()
      }
      if (dropQuery) {
        dropQuery = false
        return this.destroy()
      }
    }
    return end.call(this, chunk, ...args)
  }
}

if (process.env.FAULT === 'legacy-catalog') {
  const { Socket } = await import('node:net')
  const end = Socket.prototype.end
  Socket.prototype.end = function (chunk, ...args) {
    if (typeof chunk === 'string' && chunk.startsWith('{"snapshot":')) {
      const frame = JSON.parse(chunk)
      delete frame.snapshot.protocolVersion
      for (const p of frame.snapshot.extensions ?? [])
        if (p.kind === 'record') {
          delete p.title
          delete p.description
        }
      chunk = JSON.stringify(frame) + '\n'
    }
    return end.call(this, chunk, ...args)
  }
}

if (process.env.FAULT === 'partial') {
  const write = fs.writeFileSync
  fs.writeFileSync = function (path, data, options) {
    if (typeof path === 'string' && path.endsWith('.txt')) {
      write(path, data.subarray(0, 4), options)
      throw Object.assign(Error('disk full'), { code: 'ENOSPC' })
    }
    return write(path, data, options)
  }
}

if (process.env.FAULT === 'steering') {
  const { channel } = await import('node:diagnostics_channel')
  channel('child_process').subscribe(({ process: child }) => {
    child.once('spawn', () => {
      if (!child.spawnargs.includes('rpc')) return
      let buffer = ''
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        const lines = buffer.split('\n')
        buffer = lines.pop()
        for (const line of lines) {
          const event = JSON.parse(line)
          if (event.type === 'response')
            fs.appendFileSync(
              process.env.HOME + '/rpc.log',
              [child.pid, event.command, event.data?.disposition].join(' ') + '\n',
            )
        }
      })
    })
  })
}
