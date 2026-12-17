"""Exercise a confirmed macOS release in a disposable repository, never in the source repo."""
from pathlib import Path
import hashlib
import json
import os
import subprocess as sp
import tempfile

root = Path(__file__).resolve().parents[2]
env = dict(PATH=os.environ['PATH'], HOME=str(Path.home()), GIT_CONFIG_GLOBAL=os.devnull,
           GIT_CONFIG_NOSYSTEM='1', GIT_ALLOW_PROTOCOL='file')


def git(*args, cwd=None):
    return sp.check_output(['git', *args], cwd=cwd or repo, env=env, text=True).strip()


def reject(reason, *args):
    result = sp.run(['python3', '-B', 'tools/release/macos.py', *args, '--out', out],
                    cwd=repo, env=env, text=True, capture_output=True)
    assert result.returncode and reason in result.stderr, result.stderr
    assert not git('tag', '--list')


with tempfile.TemporaryDirectory(prefix='taichu-release-test-') as temp:
    repo = Path(temp) / 'source'
    out = Path(temp) / 'output'
    out.mkdir()
    commit = git('rev-parse', 'HEAD', cwd=root)
    git('clone', '-q', '--no-local', '--no-tags', '--single-branch', '-b', 'main', str(root), str(repo), cwd=root)
    git('remote', 'remove', 'origin')
    git('config', 'user.name', 'Taichu Test')
    git('config', 'user.email', 'test' + '@example.invalid')
    assert not git('remote') and git('rev-parse', 'HEAD') == commit
    version = json.loads((repo / 'package.json').read_text())['version']
    tag = 'v' + version
    image = out / f'Taichu-{version}-mac-arm64.dmg'
    reject('没有此本地标签', 'rebuild', tag)
    reject('完整 HEAD', 'confirm', tag, '0' * 40)
    reject('版本不一致', 'confirm', 'v999.0.0', commit)
    reject('unrecognized arguments', 'confirm', tag, commit, '--upload')
    marker = repo / 'uncommitted.txt'
    marker.write_text('other task')
    reject('干净的 main', 'confirm', tag, commit)
    marker.unlink()
    image.write_bytes(b'prior release')
    reject('目标已存在', 'confirm', tag, commit)
    assert image.read_bytes() == b'prior release'
    image.unlink()
    print('拒绝路径通过，开始隔离发版。', flush=True)
    try:
        sp.run(['npm', 'run', 'release:confirm', '--', tag, commit, '--out', out],
               cwd=repo, env=env, check=True)
    finally:
        log = repo / '.git/taichu-delivery/release-verify.log'
        if log.exists():
            print('\n'.join(log.read_text().splitlines()[-45:]))
    assert git('tag', '--list') == tag and git('cat-file', '-t', 'refs/tags/' + tag) == 'tag'
    assert git('rev-parse', tag + '^{commit}') == commit
    assert not git('status', '--porcelain') and not git('remote')
    digest = hashlib.sha256(image.read_bytes()).hexdigest()
    assert Path(str(image) + '.sha256').read_text() == f'{digest}  {image.name}\n'
    print('隔离发版通过', tag, commit, digest)
