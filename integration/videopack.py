"""Review trusted Studio deliveries. Only an explicit host decision can change the selected release."""
import argparse
import difflib
import fcntl
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zlib

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / 'integration/packs.lock.json'
REVIEW = Path('scripts/reviewed-actions.json')
CORE = 'src/core/packs/videopack'
VIEW = 'src/renderer/video'
POLICY = 'src/desktop/videoPolicy.ts'
SHARED = 'src/shared/video.ts'
SCOPES = (CORE, VIEW, POLICY, SHARED)
HOST_FILES = ('src', 'scripts', 'tests', 'package.json', 'package-lock.json',
              'tsconfig.json', 'tsconfig.check.json', 'tsconfig.host.json')
LIMIT = 32 * 1024 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), 'JSON 含重复键')
    return result


def parse(data):
    return json.loads(data, object_pairs_hook=unique, parse_constant=reject_constant)


def reject_constant(value):
    raise ValueError('非法 JSON 数字 ' + value)


def encoded(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()


def unpack(data):
    # Bound both the transport and the decoded tar. Never extract links, modes or arbitrary paths.
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as gz:
        raw = gz.read(LIMIT + 1)
    require(len(raw) <= LIMIT, '交付包展开后过大')
    files, seen = {}, set()
    with tarfile.open(fileobj=io.BytesIO(raw), mode='r:', ignore_zeros=True) as archive:
        for entry in archive:
            path = entry.name.removeprefix('package/')
            parts = path.split('/')
            require(entry.name == 'package/' + path and entry.isfile() and not entry.sparse
                    and path.casefold() not in seen and len(files) < 2048
                    and all(re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*', p)
                            and p.lower() != 'node_modules' for p in parts),
                    '非法归档路径、重复文件或链接')
            seen.add(path.casefold())
            if path not in ('package.json', 'review.json', POLICY, SHARED):
                require(path.startswith((CORE + '/', VIEW + '/'))
                        and path.endswith(('.ts', '.tsx', '.css', '.json'))
                        and not path.endswith('.d.ts') and parts[-1].lower() != 'package.json',
                        '交付物越界 ' + path)
            files[path] = archive.extractfile(entry).read().decode('utf-8')
            require('\0' not in files[path], '非文本输入 ' + path)
    for name in ('package.json', 'review.json', CORE + '/manifest.json', CORE + '/index.ts',
                 CORE + '/check.json', VIEW + '/view.ts', POLICY):
        require(name in files, '缺少 ' + name)
    return files


def positive(n):
    return type(n) is int and 0 < n <= 9007199254740991


def sdk_ok(sdk):
    return (isinstance(sdk, dict) and set(sdk) == {'version', 'integrity'}
            and re.fullmatch(r'0\.0\.0-dev\.h[0-9a-f]{16}', sdk['version'])
            and re.fullmatch(r'sha512-[A-Za-z0-9+/]{86}==', sdk['integrity']))


def ledger():
    value = parse(LOCK.read_bytes())
    require(value['contract'] == 1 and positive(value['contract']), '不支持的开发契约')
    table = value['videopack']
    known = {}
    for row in table['releases']:
        n = row['release']
        require(positive(n) and n not in known and positive(row['minHost']) and sdk_ok(row['sdk'])
                and re.fullmatch('[a-f0-9]{64}', row['sha256']), '版本记录无效或重复')
        known[n] = row
    require(positive(table['active']) and table['active'] in known, '当前发布号未锁定')
    return value, known


def diff(path, before, after):
    if before != after:
        lines = difflib.unified_diff(before.splitlines(True), after.splitlines(True),
                                     'host/' + path, 'candidate/' + path)
        print(''.join(lines).replace('\x1b', r'\x1b'))


def source_diff(files):
    current = {}
    for name in SCOPES:
        base = ROOT / name
        for file in base.rglob('*') if base.is_dir() else [base]:
            if file.is_file():
                current[str(file.relative_to(ROOT))] = file.read_bytes().decode()
    for path in sorted(set(files) | set(current)):
        diff(path, current.get(path, ''), files.get(path, ''))


def inspect(files, checksum, show):
    meta = parse(files.pop('package.json'))
    request = parse(files.pop('review.json'))
    manifest = parse(files[CORE + '/manifest.json'])
    info = meta['studio']
    n = manifest['release']
    host = int(subprocess.check_output(
        ['node', '-p', "require('./scripts/bundle-actions.ts').studioHostVersion"], cwd=ROOT))
    require(positive(n) and positive(info['release']) and info['release'] == n
            and set(meta) == {'name', 'version', 'private', 'studio'}
            and meta['name'] == 'videopack' and meta['private'] is True
            and meta['version'] == '0.0.0-r.' + str(n), '包身份或发布号不符')
    require(set(info) == {'release', 'contract', 'host', 'sdk', 'dependencies'}
            and positive(info['contract']) and info['contract'] == 1 and positive(info['host'])
            and positive(manifest['minHost']) and manifest['minHost'] <= min(host, info['host'])
            and sdk_ok(info['sdk']), 'SDK、契约或最低宿主版本不符')
    fixed = {
        'id': 'videopack', 'action': 'video', 'kind': 'studio', 'api': 1, 'version': 1,
        'permission': 'project', 'input': 'document', 'output': 'media', 'requires': []
    }
    require(set(manifest) == set(fixed) | {'release', 'minHost', 'title', 'description'}
            and all(manifest[k] == v and type(manifest[k]) is type(v) for k, v in fixed.items())
            and all(isinstance(manifest[k], str) and manifest[k] for k in ('title', 'description')),
            'VideoPack 清单不符')
    approved = [r for r in parse((ROOT / REVIEW).read_bytes())
                if isinstance(r, dict) and r['id'] == 'videopack']
    require(len(approved) == 1 and approved[0]['feature'] == 'video', '缺少宿主审核声明')
    names = {'react', 'react-dom', 'lucide-react'}
    names.update(p for p in approved[0]['imports'] if not p.startswith('node:'))
    lock = parse((ROOT / 'package-lock.json').read_bytes())['packages']
    deps = {}
    for name in sorted(names):
        dep = lock.get('node_modules/' + name)
        require(dep and dep.get('integrity'), '宿主未锁定依赖 ' + name)
        deps[name] = {k: dep[k] for k in ('version', 'integrity')}
    row = dict(release=n, sha256=checksum, minHost=manifest['minHost'], sdk=info['sdk'])
    print('VideoPack', 'r' + str(n), 'Host', host, 'SDK', info['sdk']['version'], 'SHA-256', checksum)
    if show:
        source_diff(files)
        diff('review.json', encoded(approved).decode(), encoded(request).decode())
        diff('dependencies', encoded(deps).decode(), encoded(info['dependencies']).decode())
    require(json.dumps(request, sort_keys=True) == json.dumps(approved, sort_keys=True),
            '审核申请与宿主授权不符')
    require(info['dependencies'] == deps, '依赖与宿主锁文件不符')
    return row


def config(root):
    return {str(p): sha((root / p).read_bytes())
            for p in ('package.json', 'package-lock.json', REVIEW, 'scripts/bundle-actions.ts')}


def build(output, files, row, verify, expected):
    require(not output.is_relative_to(ROOT), '输出必须位于仓库外')
    output.mkdir(mode=0o700)
    def ignore(folder, names):
        return [name for name in names if str((Path(folder) / name).relative_to(ROOT)) in SCOPES]
    for name in HOST_FILES:
        src = ROOT / name
        if src.is_dir():
            shutil.copytree(src, output / name, ignore=ignore)
        else:
            shutil.copyfile(src, output / name)
    require(config(output) == expected, '组装期间宿主配置已变化')
    for path, text in files.items():
        dest = output / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open('xb') as file:
            file.write(text.encode())
    def run(*args):
        subprocess.run(args, cwd=output, check=True)

    run('npm', 'ci', '--no-audit', '--no-fund')
    run('npm', 'run', 'typecheck')
    run('npm', 'run', 'build')
    reviewed = [r for r in parse((output / REVIEW).read_bytes()) if isinstance(r, dict)]
    (output / 'studios.json').write_bytes(encoded(reviewed))
    run('node', 'scripts/studio-test.ts', '--saved')
    if verify:
        run('node', '-e', "require('electron')")
        with (output / 'verify.log').open('w') as log:
            subprocess.run(['npm', 'run', 'verify'], cwd=output, check=True,
                           stdout=log, stderr=subprocess.STDOUT)
        lines = (output / 'verify.log').read_text().splitlines()
        require(all('ℹ ' + key + ' 0' in lines for key in ('fail', 'cancelled', 'skipped', 'todo'))
                and any(re.fullmatch(r'ℹ pass [1-9]\d*', line) for line in lines)
                and any(re.fullmatch(r'Matched PNGs: [1-9]\d*', line) for line in lines),
                '回归不完整，请检查输出目录中的 verify.log')
    require(config(output) == expected, '构建期间副本配置已变化')
    return dict(videopack=row, inputs=expected, verify=verify)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['review', 'lock', 'rollback', 'integrate'])
    parser.add_argument('archive', type=Path)
    parser.add_argument('--sha256')
    parser.add_argument('--out', type=Path)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    with args.archive.open('rb') as file:
        data = file.read(LIMIT + 1)
    require(len(data) <= LIMIT, '压缩包过大')
    checksum = sha(data)
    change = args.action in ('lock', 'rollback')
    if change or args.sha256 is not None:
        require(args.sha256 == checksum, '请提供已审核的 --sha256，且文件内容须一致')
    lock, known = ledger()
    table = lock['videopack']
    active = table['active']
    if args.action == 'integrate':
        require(known[active]['sha256'] == checksum, '交付物与当前锁定摘要不符')
    expected = config(ROOT)
    files = unpack(data)
    row = inspect(files, checksum, args.action == 'review')
    n = row['release']
    if n in known:
        require(known[n] == row, '同一发布号内容冲突')
    else:
        require(n > max(known), '不能补登记旧发布号')
    for other in known.values():
        if other['sdk']['version'] == row['sdk']['version']:
            require(other['sdk'] == row['sdk'], '同一 SDK 版本摘要冲突')
    print('当前 r%d，候选 r%d' % (active, n), flush=True)
    if args.action == 'review':
        return
    if args.action == 'rollback':
        require(n in known and n < active, '只能回退到已锁定的较早版本')
    if args.action == 'lock':
        require(n >= active, '退版请使用 rollback')
    require(args.out, '请用 --out 指定仓库外的全新目录')
    output = args.out.resolve()
    receipt = build(output, files, row, args.verify, expected)
    with Path(__file__).open('rb') as guard:
        fcntl.flock(guard, fcntl.LOCK_EX)
        require(ledger()[0] == lock, '构建期间版本锁已变化')
        require(config(ROOT) == expected, '构建期间宿主配置已变化')
        if change and n != active:
            if n not in known:
                table['releases'].append(row)
            table['active'] = n
            with tempfile.NamedTemporaryFile(dir=LOCK.parent, delete=False) as temp:
                temp.write(encoded(lock))
            os.replace(temp.name, LOCK)
        (output / 'integration.json').write_bytes(encoded(receipt))
    print('已集成 VideoPack r%d' % n, output)


if __name__ == '__main__':
    try:
        main()
    except (KeyError, TypeError, ValueError, EOFError, OSError, tarfile.TarError, zlib.error,
            subprocess.CalledProcessError) as error:
        sys.exit('VideoPack 集成停止。' + str(error))
