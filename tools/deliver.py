#!/usr/bin/env python3
"""Task-scoped local commit and independent, public-only snapshot. Run at the project root."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import tempfile

ROOT = Path.cwd()
URL = 'https://github.com/knoxHuang/Taichu.git'
USER = 'knoxHuang'
EMAIL = f'7564028+{USER}@users.noreply.github.com'
# No inherited Git redirects, credential URLs, indexes or alternate object stores.
ENV = dict(PATH=os.environ['PATH'], HOME=str(Path.home()), GIT_CONFIG_NOSYSTEM='1',
           GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT='0', GIT_NO_LAZY_FETCH='1',
           GIT_NO_REPLACE_OBJECTS='1', GIT_LITERAL_PATHSPECS='1', GIT_ALLOW_PROTOCOL='file')
PUBLIC = dict(ENV, GIT_ALLOW_PROTOCOL='https', GIT_AUTHOR_NAME=USER, GIT_COMMITTER_NAME=USER,
              GIT_AUTHOR_EMAIL=EMAIL, GIT_COMMITTER_EMAIL=EMAIL)


def require(ok, why):
    if not ok:
        raise ValueError(why)


def run(*args, cwd=ROOT, env=ENV, data=None):
    return sp.run(args, cwd=cwd, env=env, input=data, stdout=sp.PIPE, check=True).stdout


def git(*args, **kw):
    return run('git', *args, **kw).decode().strip()


def save(path, value):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False))
    tmp.replace(path)


def dirty():
    rows = run('git', 'status', '--porcelain=v1', '--no-renames', '-zuall').decode().split('\0')
    return [row[3:] for row in rows if row]


def head():
    require(git('branch', '--show-current') == 'main', '仅在原始仓库 main 上交付。')
    for name in ('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge'):
        require(not (GIT / name).exists(), '请先完成当前 Git 操作。')
    require(not git('ls-files', '-u'), '请先解决索引冲突。')
    return git('rev-parse', 'HEAD')


def start():
    task = os.urandom(8).hex()
    save(HOME / (task + '.json'), dict(base=head(), dirty=dirty()))
    print(task)


def task_file(task):
    require(re.fullmatch('[a-f0-9]{16}', task), '无效任务编号。')
    return HOME / (task + '.json')


def read(path):
    return json.loads(path.read_text())


def paths_in(a, b, **kw):
    return run('git', 'diff', '--no-renames', '--name-only', '-z', a, b, **kw).decode().split('\0')[:-1]


def scope(paths):
    require(paths and len(paths) == len(set(paths)), '请逐一列出本次修改的文件。')
    for name in paths:
        p = Path(name)
        require(not p.is_absolute() and name == str(p) and '..' not in p.parts
                and not re.search(r'[\x00-\x1f\\]', name), '无效文件路径。')
        require(not any(part.startswith('.') and part not in ('.agents', '.gitignore')
                        or part.lower().endswith(('.app', '.pkg', '.dmg', '.dmg.sha256'))
                        or part in ('node_modules', 'dist', 'credentials', 'secrets') for part in p.parts)
                and not re.search(r'(?i)(\.(key|pem|p12|pfx|log|sqlite|db|env|zip|tgz|gguf|safetensors)|id_rsa|credentials\.json)$', name),
                '存在不适合公开的文件。')


def candidate(task, title, files, tmp):
    require(re.fullmatch(r'(feat|fix|perf|docs|test|refactor|build|chore)(\([a-z][a-z0-9-]*\))?: '
                         r'[^\r\n]+(?:\n\nBREAKING CHANGE: .+)?', title)
            and re.search('[一-龥]', title.splitlines()[0]), '请使用项目规定的提交格式。')
    scope(files)
    parent = head()
    require(not set(task['dirty']).intersection(files), '目标文件在任务开始前已有改动。')
    git('merge-base', '--is-ancestor', task['base'], parent)
    require(not git('log', '-1', '--format=%H', task['base'] + '..' + parent, '--', *files),
            '其他提交已修改目标文件，请重新划分范围。')
    require(not git('diff', '--cached', '--name-only', parent, '--', *files),
            '目标文件已被暂存，不能自动接管。')
    for name in files:
        p = ROOT / name
        require(p.resolve() == p and (not p.exists() or p.is_file()), '仅接受普通文件，禁止目录或链接。')
    # A separate index keeps every other session's staged changes out of the tree.
    index = dict(ENV, GIT_INDEX_FILE=str(tmp / 'candidate'))
    git('read-tree', parent, env=index)
    git('add', '-A', '--', *files, env=index)
    tree = git('write-tree', env=index)
    require(set(paths_in(parent, tree)) == set(files), '变更清单和实际差异不一致。')
    git('diff', '--check', parent, tree)
    return parent, tree


def patch(parent, tree, **kw):
    return run('git', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames',
               '--no-color', '--src-prefix=a/', '--dst-prefix=b/', parent, tree, **kw)


# Redact references in prose only. Changing program literals silently could break code.
PERSONAL = re.compile(r'(?i)https?://chatgpt[.]com/(?:share/|g/|c/|library\?)[^\s)<>"]+'
                      r'|(?:file[:]//)?/(?:Users|home)/[\w.-]+(?:/[^\s)<>"]*)?'
                      r'|[\w.+-]+@[\w.-]+[.][a-z]{2,}\b')
PRIVATE = re.compile(r'(?i)\b(?:libfile_[\w-]+|sk-[a-z0-9_-]{18,}|gh[pousr]_[a-z0-9]{16,})'
                     r'|(?:codex|file)://|https?://[^/\s]+@|[/]private/var/folders/|[.]codex/visualizations/')


def protect(text, prose=False):
    clean = PERSONAL.sub('〔已隐去〕', text)
    require(not PRIVATE.search(clean), '发现私人链接、凭据或机器路径，不予上传。')
    require(prose or text == clean, '代码、文件名或标题含个人信息，请先检查。')
    return clean


def public_patch(diff):
    # No copying whole files from the private worktree, even when a file was previously redacted.
    lines = []
    prose = False
    for line in diff.decode().split('\n'):
        if line.startswith('diff --git '):
            prose = line.endswith('.md')
        elif line.startswith('+'):
            line = protect(line, prose)
        elif line.startswith(('Binary files ', 'GIT binary patch')):
            raise ValueError('二进制变更需要单独审核。')
        lines.append(line)
    return '\n'.join(lines).encode()


def public_git(repo, *args, data=None, env=PUBLIC):
    return git('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
               '-c', 'core.hooksPath=/dev/null', '-c', 'push.followTags=false', *args,
               cwd=repo, env=env, data=data)


def checkout(tmp):
    repo = tmp / 'public'
    public_git(tmp, 'clone', '-q', '--no-checkout', '--template=', '--single-branch',
               '--no-tags', '-b', 'main', URL, str(repo))
    require(public_git(repo, 'remote', 'get-url', '--push', 'origin') == URL
            and public_git(repo, 'rev-parse', '--show-toplevel') == str(repo.resolve())
            and not (repo / '.git/objects/info/alternates').exists(), '公开仓库隔离检查失败。')
    return repo


def check_destination():
    identity = run('gh', 'api', 'user', '--jq', '.login', env=PUBLIC).decode().strip()
    info = json.loads(run('gh', 'api', 'repos/knoxHuang/Taichu', env=PUBLIC))
    require(identity == USER and info['id'] == 1500310255 and info['clone_url'] == URL
            and info['visibility'] == 'public' and info['default_branch'] == 'main'
            and info['permissions']['push'], 'GitHub 账号、仓库或权限不符。')


def project(repo, base, parent, tree, title):
    require(public_git(repo, 'rev-parse', 'HEAD') == base, '公开 main 已变化，请先核对远端。')
    files = paths_in(parent, tree)
    scope(files)
    for name in files:
        protect(name)
    subject = protect(title.splitlines()[0])
    public_git(repo, 'read-tree', base)
    public_git(repo, 'apply', '--cached', '--whitespace=error', '-', data=public_patch(patch(parent, tree)))
    projected = public_git(repo, 'write-tree')
    require(paths_in(base, projected, cwd=repo, env=PUBLIC) == files, '公开差异超出清单或脱敏后无变更。')
    scan = [subject.encode()]
    for name in files:
        row = public_git(repo, 'ls-tree', projected, '--', name)
        require(not row or row.startswith(('100644 blob ', '100755 blob ')), '禁止链接和子模块。')
        if row:
            content = run('git', 'show', projected + ':' + name, cwd=repo, env=PUBLIC)
            require(b'\0' not in content, '二进制文件需要单独审核。')
            scan.extend((name.encode(), content))
    changes = patch(base, projected, cwd=repo, env=PUBLIC)
    added = '\n'.join(line[1:] for line in changes.decode().split('\n') if line.startswith('+'))
    protect(added)
    run('gitleaks', 'stdin', '--redact=100', '--no-banner', '--ignore-gitleaks-allow',
        '--gitleaks-ignore-path', os.devnull, cwd=repo, env=ENV, data=b'\n'.join(scan))
    return projected, changes


def snapshot(repo, base, projected, local):
    date = git('show', '-s', '--format=%cI', local)
    env = dict(PUBLIC, GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date)
    subject = git('show', '-s', '--format=%s', local)
    return public_git(repo, 'commit-tree', projected, '-p', base, '-m', protect(subject), env=env)


def publish(repo, state):
    pending = state['pending']
    target = pending['public']
    current = public_git(repo, 'rev-parse', 'HEAD')
    if current != target:
        check_destination()
        require(current == state['published'] and public_git(repo, 'remote', 'get-url', '--push', 'origin') == URL,
                '远端已变化，禁止覆盖。')
        require(public_git(repo, 'rev-list', '--parents', '-1', target) == target + ' ' + current
                and public_git(repo, 'show', '-s', '--format=%ae %ce', target) == EMAIL + ' ' + EMAIL,
                '公开提交的父级或身份不符。')
        public_git(repo, 'push', '--no-follow-tags', 'origin', target + ':refs/heads/main')
    require(public_git(repo, 'ls-remote', '--heads', 'origin', 'main') == target + '\trefs/heads/main',
            '公开提交回读不符，保留重试记录。')
    save(HOME / 'state.json', dict(published=target))
    print('公开快照', target, flush=True)


def install_commit(parent, tree, title, files, repo, state, projected):
    # Hold Git's index lock while advancing the branch with a compare-and-swap.
    # Preserve unrelated staged entries, never write the worktree.
    index = GIT / 'index'
    lock = GIT / 'index.lock'
    with lock.open('xb') as output:
        try:
            output.write(index.read_bytes())
            output.flush()
            copy = dict(ENV, GIT_INDEX_FILE=str(lock))
            require(head() == parent and not git('diff', '--cached', '--name-only', parent, '--', *files),
                    '提交前分支或暂存区发生变化。')
            git('restore', '--staged', '--source=' + tree, '--', *files, env=copy)
            identity = {key: sp.check_output(['git', 'config', '--get', key], text=True).strip()
                        for key in ('user.name', 'user.email')}
            local = git('-c', 'user.name=' + identity['user.name'], '-c', 'user.email=' + identity['user.email'],
                        'commit-tree', tree, '-p', parent, '-m', title)
            public = snapshot(repo, state['published'], projected, local)
            state['pending'] = dict(local=local, public=public)
            save(HOME / 'state.json', state)
            try:
                git('update-ref', '-m', 'commit: ' + title.splitlines()[0], 'refs/heads/main', local, parent)
            except sp.CalledProcessError:
                if git('rev-parse', 'refs/heads/main') != local:
                    save(HOME / 'state.json', dict(published=state['published']))
                raise
            lock.replace(index)
        except BaseException:
            if lock.exists() and os.path.samestat(lock.stat(), os.fstat(output.fileno())):
                lock.unlink()
            raise
    print('本地提交', local, flush=True)


def retry(tmp, state):
    pending = state.get('pending')
    require(pending, '没有待同步提交。')
    local = pending['local']
    git('merge-base', '--is-ancestor', local, head())
    repo = checkout(tmp)
    if public_git(repo, 'rev-parse', 'HEAD') != pending['public']:
        projected, _ = project(repo, state['published'], local + '^', local, git('show', '-s', '--format=%s', local))
        require(snapshot(repo, state['published'], projected, local) == pending['public'],
                '重建的公开提交不符，停止同步。')
    publish(repo, state)


def deliver(args, tmp):
    state = read(HOME / 'state.json')
    if args == ['retry']:
        return retry(tmp, state)
    require('pending' not in state, '有待同步提交，请先运行 retry。')
    require(len(args) >= 3, '使用 start、review、finish 或 retry。')
    op, ticket, *params = args
    path = task_file(ticket)
    task = read(path)
    if op == 'review':
        title, *files = params
    else:
        require(op == 'finish' and len(params) == 1 and task.get('digest') == params[0], '请先核对任务差异。')
        title, files = task['title'], task['files']
    parent, tree = candidate(task, title, files, tmp)
    repo = checkout(tmp)
    base = state['published']
    projected, changes = project(repo, base, parent, tree, title)
    digest = hashlib.sha256(json.dumps([ticket, title, parent, tree, base, projected]).encode()).hexdigest()
    if op == 'review':
        task.update(title=title, files=files, digest=digest)
        save(path, task)
        print(changes.decode())
        print('待核对', title, '\n', parent, '→', tree, '\n确认本次差异后使用', digest)
        return
    require(digest == task['digest'], '审核后内容已变，请重新 review。')
    check_destination()
    verify(tree, tmp)
    require(candidate(task, title, files, tmp) == (parent, tree), '验证期间内容已变，请重新 review。')
    require(public_git(repo, 'ls-remote', '--heads', 'origin', 'main') == base + '\trefs/heads/main',
            '验证期间公开 main 已变化。')
    install_commit(parent, tree, title, files, repo, state, projected)
    path.unlink()
    sp.run(['node', 'tools/release/preview.mjs'], cwd=ROOT, env=ENV, check=True)
    publish(repo, state)


def verify(tree, tmp):
    # No worktree checkout, shared staging area, inherited API keys or user configuration.
    work = tmp / 'verify'
    work.mkdir()
    index = dict(ENV, GIT_INDEX_FILE=str(tmp / 'verified'))
    git('read-tree', tree, env=index)
    git('checkout-index', '--all', '--prefix=' + str(work) + '/', env=index)
    (work / 'node_modules').symlink_to(ROOT / 'node_modules')
    print('验证候选内容', tree, flush=True)
    verify_checkout(work, HOME / 'verify.log')


def verify_checkout(work, log, *, native_mlx=False):
    print('完整回归日志', log, flush=True)
    command = ['bash', 'tools/verify-delivery.sh']
    if native_mlx:
        command.append('--native-mlx')
    with log.open('w', buffering=1) as output, sp.Popen(
        command, cwd=work, env=ENV, stdout=sp.PIPE, stderr=sp.STDOUT,
        text=True, errors='replace',
    ) as child:
        for line in child.stdout:
            output.write(line)
            print(line, end='', flush=True)
        status = child.wait()
    require(status == 0, f'回归以状态 {status} 退出。完整日志 {log}')
    text = log.read_text()
    counts = re.findall(r'^ℹ (tests|pass|fail|cancelled|skipped|todo) (\d+)$', text, re.M)
    summary = dict(counts)
    require(len(counts) == 6 and len(summary) == 6 and summary['tests'] == summary['pass']
            and int(summary['pass']) > 0
            and all(summary[key] == '0' for key in ('fail', 'cancelled', 'skipped', 'todo'))
            and re.search(r'^Matched PNGs: [1-9][0-9]*$', text, re.M),
            f'回归不完整。须全部通过、零跳过并完成视觉对照。完整日志 {log}')


def main(args):
    global GIT, HOME
    os.umask(0o077)
    require(git('rev-parse', '--show-toplevel') == str(ROOT), '请在仓库根目录运行。')
    GIT = Path(git('rev-parse', '--absolute-git-dir'))
    HOME = GIT / 'taichu-delivery'
    require((HOME / 'state.json').is_file(), '此仓库未绑定受信的公开基线，停止交付。')
    if args == ['start']:
        return start()
    with (HOME / 'lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError('已有交付任务在运行，请等它结束后重新核对。') from None
        with tempfile.TemporaryDirectory(prefix='taichu-delivery-') as tmp:
            deliver(args, Path(tmp))


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (OSError, ValueError, sp.CalledProcessError) as error:
        sys.exit(f'交付停止。{error}')
