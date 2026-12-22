"""Run from the project root. Only temporary repositories, synthetic data and local transports."""
import contextlib
import io
import os
from pathlib import Path
import subprocess as sp
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path('tools').resolve()))


def command(*args):
    stream = io.StringIO()
    with contextlib.redirect_stdout(stream):
        delivery.main(list(args))
    return stream.getvalue().strip()


def reject(*args):
    try:
        command(*args)
    except (ValueError, sp.CalledProcessError) as failure:
        return failure
    raise AssertionError('unexpected acceptance: ' + args[0])


def exercise():
    git = delivery.git
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test' + '@example.invalid')
    Path('tools/release').mkdir(parents=True)
    Path('tools/release/preview.mjs').write_text('')
    Path('tools/verify-delivery.sh').write_text(
        'set -eu\ntest ! -e unrelated.txt\ntest ! -e staged.txt\n'
        'if test "$#" -eq 1; then test "$1" = --native-mlx; echo "native mode"; fi\n'
        'echo "ℹ tests 1"\necho "ℹ fail 0"\necho "ℹ cancelled 0"\necho "ℹ todo 0"\n'
        'if test -f skip.txt; then cat skip.txt; fi\ncat check.txt\n'
        'echo "ℹ pass 1"\necho "Matched PNGs: 1"\n'
        'if test -f error.txt; then echo "启动失败样例" >&2; exit 42; fi\n')
    Path('doc.md').write_text('base\n')
    Path('check.txt').write_text('ℹ skipped 0\n')
    git('add', 'doc.md', 'check.txt', 'tools')
    git('commit', '-qm', 'private')
    private = git('rev-parse', 'HEAD')
    git('tag', 'v0.1.0')

    # Separate public root. No GitHub credentials and no connection to a hosted service.
    receiver = Path('.git/receiver').resolve()
    git('init', '-q', '-b', 'main', '--bare', str(receiver))
    delivery.URL = str(receiver)
    delivery.PUBLIC['GIT_ALLOW_PROTOCOL'] = 'file'
    delivery.check_destination = lambda: None
    def remote(*args, **kw):
        return git(*args, cwd=receiver, env=delivery.PUBLIC, **kw)
    remote('read-tree', '--empty')
    remote('update-index', '--add', '--cacheinfo', '100644', remote('hash-object', '-w', '--stdin', data=b'base\n'), 'doc.md')
    base = remote('commit-tree', remote('write-tree'), '-m', 'snapshot')
    remote('update-ref', 'refs/heads/main', base)
    state = Path('.git/taichu-delivery/state.json')
    state.parent.mkdir()
    delivery.save(state, {'published': base})

    Path('unrelated.txt').write_text('session B')
    Path('staged.txt').write_text('staged by B')
    git('add', 'staged.txt')
    token = command('start')
    title = 'docs(test): 检查公开同步'
    review = ('review', token, title)
    reject(*review, 'unrelated.txt')
    reject(*review, 'staged.txt')
    reject(*review, '.env')
    for artifact in ('app.dmg', 'app.DMG.sha256', 'copy.app/Contents/Info.plist', 'Setup.pkg'):
        try:
            delivery.scope([artifact])
        except ValueError:
            continue
        raise AssertionError('unexpected artifact in public scope: ' + artifact)
    Path('bad.txt').write_text('sk-' + 'a' * 28)
    reject(*review, 'bad.txt')
    Path('doc.md').write_text('base\n' + '/Users' + '/example/private\n')
    digest = command(*review, 'doc.md').split()[-1]
    Path('doc.md').write_text('base\nnew edit\n')
    reject('finish', token, digest)
    Path('doc.md').write_text('base\n' + '/Users' + '/example/private\n')
    Path('skip.txt').write_text('ℹ skipped 1\n')
    bad = command(*review, 'skip.txt', 'doc.md').split()[-1]
    assert '零跳过' in str(reject('finish', token, bad))
    Path('error.txt').write_text('force nonzero exit\n')
    bad = command(*review, 'error.txt', 'doc.md').split()[-1]
    assert '状态 42' in str(reject('finish', token, bad))
    assert '启动失败样例' in state.with_name('verify.log').read_text()
    assert git('rev-parse', 'HEAD') == private and remote('rev-parse', 'HEAD') == base
    digest = command(*review, 'doc.md').split()[-1]
    hook = receiver / 'hooks/pre-receive'
    hook.write_text('#!/bin/sh\nexit 1\n')
    hook.chmod(0o700)
    reject('finish', token, digest)
    assert delivery.read(state)['pending']['local'] == git('rev-parse', 'HEAD')
    assert git('diff', '--name-only', 'HEAD^', 'HEAD') == 'doc.md'
    assert git('diff', '--cached', '--name-only') == 'staged.txt'
    assert git('show', ':staged.txt') == 'staged by B'
    assert Path('unrelated.txt').read_text() == 'session B'
    assert git('show', 'HEAD:doc.md') == Path('doc.md').read_text().strip()
    hook.unlink()
    interrupted = delivery.read(state)
    command('retry')
    public = remote('rev-parse', 'HEAD')
    assert remote('rev-list', '--parents', '-1', 'HEAD') == public + ' ' + base
    assert remote('show', 'HEAD:doc.md') == 'base\n〔已隐去〕'
    assert remote('tag', '-l') == '' and remote('ls-tree', '--name-only', 'HEAD') == 'doc.md'
    delivery.save(state, interrupted)  # lost acknowledgement after a successful push
    command('retry')
    assert remote('rev-parse', 'HEAD') == public and git('rev-list', '--count', 'HEAD') == '2'
    assert git('tag', '-l') == 'v0.1.0'
    remote('update-ref', 'refs/heads/main', remote('commit-tree', remote('write-tree'), '-p', public, '-m', 'other'))
    token = command('start')
    Path('new.txt').write_text('new\n')
    reject('review', token, title, 'new.txt')
    native = state.parent / 'native-checkout'
    (native / 'tools').mkdir(parents=True)
    for name in ('tools/verify-delivery.sh', 'check.txt'):
        (native / name).write_bytes(Path(name).read_bytes())
    log = state.with_name('native.log')
    capture = io.StringIO()
    with contextlib.redirect_stdout(capture):
        delivery.verify_checkout(native, log, native_mlx=True)
    assert 'native mode' in log.read_text() and 'native mode' in capture.getvalue()
    print('交付隔离、失效核对、跳过项、启动诊断、发版模式、隐私、推送拒绝、回执恢复和远端冲突检查通过。')


with tempfile.TemporaryDirectory(prefix='taichu-delivery-check-') as tmp:
    os.chdir(tmp)
    import deliver as delivery
    exercise()
