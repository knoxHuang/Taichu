"""Local Apple Silicon release and DMG rebuild. No publishing credentials or remote operations."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from deliver import git, require, verify_checkout

# Neither npm lifecycle configuration nor signing / upload credentials are inherited.
ENV = dict(PATH=os.environ['PATH'], HOME=str(Path.home()), npm_config_userconfig=os.devnull,
           npm_config_audit='false', npm_config_fund='false', npm_config_update_notifier='false')
VERSION = re.compile(r'v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}')
BUNDLE_ID = 'com.knoxhuang.taichu'


def run(*args, cwd=ROOT, capture=False):
    result = subprocess.run(args, cwd=cwd, env=ENV, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None)
    if capture:
        return result.stdout.strip()


def sha256(file):
    digest = hashlib.sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def source(tag, commit):
    require(VERSION.fullmatch(tag), '版本应为 vX.Y.Z。')
    ref = 'refs/tags/' + tag
    if commit is None:
        require(git('tag', '--list', tag) == tag, '没有此本地标签，不能从工作区重打包。')
        return git('rev-parse', ref + '^{commit}')
    require(re.fullmatch('[0-9a-f]{40}', commit) and git('rev-parse', 'HEAD') == commit,
            '请指定已核对的完整 HEAD 提交编号。')
    require(git('branch', '--show-current') == 'main' and not git('status', '--porcelain'),
            '确认发版需要干净的 main 分支。')
    versions = git('tag', '--list', 'v*').splitlines()
    number = lambda name: tuple(map(int, name[1:].split('.')))
    require(all(number(tag) > number(v) for v in versions if VERSION.fullmatch(v)),
            '确认版本必须高于已有应用标签。已有标签请使用 release:dmg。')
    return commit


def validate(commit, version, confirm):
    pkg = json.loads(git('show', commit + ':package.json'))
    lock = json.loads(git('show', commit + ':package-lock.json'))
    require(pkg['name'] == 'taichu' and pkg['private'] is True and
            pkg['version'] == lock['version'] == lock['packages']['']['version'] == version,
            '应用清单、锁文件和目标版本不一致。')
    if confirm:
        titles = re.findall(r'^## (v[0-9.]+)(?:\s|$)', git('show', commit + ':CHANGELOG.md'), re.M)
        require(titles and titles[0] == 'v' + version, '更新日志的最新版本不匹配。')


def build(tmp, commit, verify_log):
    src = tmp / 'src'
    src.mkdir()
    archive = tmp / 'source.tar'
    git('archive', '--output=' + str(archive), commit)
    run('tar', '-xf', archive, '-C', src)
    run('npm', 'ci', '--ignore-scripts', '--prefer-offline', cwd=src)
    # Electron's installer checks the platform archive against its packaged SHA-256 list.
    run('node', 'node_modules/electron/install.js', cwd=src)
    if verify_log:
        verify_checkout(src, verify_log, native_mlx=True)
    else:
        for step in ('typecheck', 'build', 'test:fast'):
            run('npm', 'run', step, cwd=src)
    return src


def icon(src, tmp):
    icons = tmp / 'Taichu.iconset'
    icons.mkdir()
    for size in (16, 32, 128, 256, 512):
        for scale, suffix in ((1, ''), (2, '@2x')):
            px = str(size * scale)
            run('sips', '-z', px, px, src / 'dist/ui/taichu.png', '--out',
                icons / f'icon_{size}x{size}{suffix}.png', capture=True)
    result = tmp / 'Taichu.icns'
    run('iconutil', '-c', 'icns', '-o', result, icons)
    return result


def brand(bundle, version, name, identifier):
    info = bundle / 'Contents/Info.plist'
    values = plistlib.loads(info.read_bytes())
    executable = bundle / 'Contents/MacOS' / bundle.stem
    executable.rename(executable.with_name(name))
    values.update(CFBundleExecutable=name, CFBundleName=name, CFBundleIdentifier=identifier,
                  CFBundleVersion=version, CFBundleShortVersionString=version)
    if name == 'Taichu':
        values.pop('ElectronAsarIntegrity', None)  # default_app.asar is not shipped
        values.update(CFBundleDisplayName='太初', CFBundleIconFile='Taichu.icns',
                      LSApplicationCategoryType='public.app-category.video')
    info.write_bytes(plistlib.dumps(values))


def assemble(src, tmp, version, icns):
    electron = src / 'node_modules/electron/dist'
    bundle = tmp / 'Electron.app'
    run('ditto', '--noextattr', '--noqtn', electron / 'Electron.app', bundle)
    brand(bundle, version, 'Taichu', BUNDLE_ID)
    app = tmp / '太初.app'
    bundle.rename(app)
    contents = app / 'Contents'
    for helper in (contents / 'Frameworks').glob('Electron Helper*.app'):
        name = helper.stem.replace('Electron', 'Taichu', 1)
        suffix = re.sub('[^a-zA-Z]', '', helper.stem.removeprefix('Electron Helper')).lower()
        brand(helper, version, name, BUNDLE_ID + '.helper' + ('.' + suffix if suffix else ''))
        helper.rename(helper.with_name(name + '.app'))

    node = Path(run('node', '-p', 'process.execPath', capture=True))
    for binary in (node, contents / 'MacOS/Taichu'):
        run('lipo', '-verify_arch', 'arm64', binary)
    libs = run('otool', '-L', node, capture=True).splitlines()[1:]
    require(all(line.strip().startswith(('/usr/lib/', '/System/Library/')) for line in libs),
            'Node 依赖外部动态库，请用官方 Apple Silicon 独立发行版。')
    (contents / 'Helpers').mkdir(exist_ok=True)
    shutil.copy2(node, contents / 'Helpers/node')
    res = contents / 'Resources'
    (res / 'default_app.asar').unlink()
    (res / 'electron.icns').unlink()
    shutil.copy2(icns, res / icns.name)
    notices = res / 'Notices'
    notices.mkdir()
    shutil.copy2(node.parents[1] / 'LICENSE', notices / 'Node.LICENSE')
    shutil.copy2(electron / 'LICENSE', notices / 'Electron.LICENSE')
    shutil.copy2(electron / 'LICENSES.chromium.html', notices)
    modules = src / 'node_modules'
    for path in list(modules.glob('*/*')) + list(modules.glob('@*/*/*')):
        if path.name.lower().startswith(('license', 'notice', 'copying')) and path.is_file():
            shutil.copyfile(path, notices / '--'.join(path.relative_to(modules).parts))

    # The renderer is bundled by Vite. Keep only runtime modules and compiled entry points.
    runtime = res / 'app'
    runtime.mkdir()
    pkg = json.loads((src / 'package.json').read_text())
    manifest = {key: pkg[key] for key in ('name', 'version', 'private', 'type', 'engines', 'dependencies')}
    manifest.update(productName='太初', main='boot.mjs', exports={'./studio': './dist/studio.js'})
    for name in ('lucide-react', 'react-markdown'):
        manifest['dependencies'].pop(name, None)
    (runtime / 'package.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    shutil.copy2(src / 'package-lock.json', runtime)
    run('npm', 'ci', '--omit=dev', '--ignore-scripts', '--offline', cwd=runtime)
    (runtime / 'package-lock.json').unlink()
    shutil.copy2(HERE / 'boot.mjs', runtime)
    dist = runtime / 'dist'
    for name in ('desktop', 'core', 'shared', 'ui'):
        shutil.copytree(src / 'dist' / name, dist / name)
    for name in ('cli.js', 'studio.js', 'mcp.js'):
        shutil.copy2(src / 'dist' / name, dist)
    return app


def check_signature(bundle):
    run('codesign', '--verify', '--deep', '--strict', bundle)


def sign(app):
    contents = app / 'Contents'
    frameworks = contents / 'Frameworks'
    engine = frameworks / 'Electron Framework.framework/Versions/A'
    nested = [*(engine / 'Libraries').glob('*.dylib'), engine / 'Helpers/chrome_crashpad_handler',
              *frameworks.glob('*.framework'), *frameworks.glob('*.app'),
              *(contents / 'Resources/app/node_modules').rglob('*.node')]
    run('codesign', '--verify', '--strict', contents / 'Helpers/node')
    for item in [*nested, app]:
        run('codesign', '--force', '--sign', '-', '--timestamp=none', item)
    check_signature(app)


def image(src, tmp, file, version):
    deps = tmp / 'python'
    run(sys.executable, '-m', 'pip', '--disable-pip-version-check', 'install', '--no-input',
        '--ignore-installed', '--no-deps', '--only-binary=:all:', '--require-hashes',
        '--target', deps, '-r', HERE / 'requirements.txt')
    sys.path.insert(0, str(deps))
    from dmgbuild import build_dmg
    icns = icon(src, tmp)
    app = assemble(src, tmp, version, icns)
    sign(app)
    run('node', HERE / 'installer.mjs', version, tmp / 'installer', cwd=src)
    # SetFile on the app itself would invalidate strict code-signing verification.
    build_dmg(str(file), '太初 ' + version, settings=dict(
        format='UDZO', compression_level=7, files=[str(app)], icon=str(icns),
        symlinks={'Applications': '/Applications'}, background=str(tmp / 'installer.png'),
        window_rect=((160, 120), (660, 388)), icon_size=128, text_size=15,
        icon_locations={app.name: (165, 200), 'Applications': (495, 200)}))
    run('hdiutil', 'verify', file)
    mount = tmp / 'volume'
    mount.mkdir()
    installed = tmp / '试装' / app.name
    run('hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, file)
    try:
        require(os.readlink(mount / 'Applications') == '/Applications', '安装入口不符。')
        check_signature(mount / app.name)
        run('ditto', mount / app.name, installed)
    finally:
        run('hdiutil', 'detach', mount)
    check_signature(installed)
    run('node', HERE / 'smoke.mjs', installed, version, tmp / 'test-home-app', cwd=src)


def main():
    parser = argparse.ArgumentParser(description='太初本地发版与 Apple Silicon 安装包')
    parser.add_argument('mode', choices=['confirm', 'rebuild'])
    parser.add_argument('tag')
    parser.add_argument('commit', nargs='?')
    parser.add_argument('--out', type=Path, default=Path.home() / 'Downloads')
    args = parser.parse_args()
    require(Path.cwd().resolve() == ROOT, '请从项目根目录运行。')
    confirm = args.mode == 'confirm'
    require(confirm == bool(args.commit), '确认发版需要给出提交编号，重打包只接受标签。')
    require(platform.system() == 'Darwin' and platform.machine() == 'arm64', '需要 Apple Silicon Mac。')
    out = args.out.resolve()
    require(not out.is_relative_to(ROOT), '请将安装包保存到仓库外。')
    tag = args.tag
    version = tag[1:]
    commit = source(tag, args.commit)
    validate(commit, version, confirm)
    name = f'Taichu-{version}-mac-arm64.dmg'
    dest = out / name
    checksum = out / (name + '.sha256')
    require(not os.path.lexists(dest) and not os.path.lexists(checksum), '目标已存在，请用 --out 指定新目录。')
    out.mkdir(parents=True, exist_ok=True)
    lock = Path(git('rev-parse', '--absolute-git-dir')) / 'taichu-delivery'
    lock.mkdir(exist_ok=True)
    # A short, canonical HOME also keeps Core's Unix socket within the macOS length limit.
    with (
        (lock / 'lock').open('a') as guard,
        tempfile.TemporaryDirectory(dir='/private/tmp', prefix='tc-dmg-') as work,
        tempfile.TemporaryDirectory(prefix='.taichu-', dir=out) as stage,
    ):
        fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
        tmp = Path(work)
        print('本地打包', tag, commit, flush=True)
        src = build(tmp, commit, lock / 'release-verify.log' if confirm else None)
        file = Path(stage) / name
        image(src, tmp, file, version)
        digest = sha256(file)
        receipt = Path(stage) / checksum.name
        receipt.write_text(f'{digest}  {name}\n')
        require(source(tag, args.commit) == commit, '打包期间版本指向发生变化。')
        # Publish complete files without replacing existing downloads, even on a race.
        os.link(file, dest)
        try:
            os.link(receipt, checksum)
            if confirm:
                run('git', 'tag', '-a', tag, commit, '-m', f'太初桌面应用 {tag}',
                    '-m', '完整回归与 macOS 安装包试装通过。')
        except BaseException:
            for staged, target in ((file, dest), (receipt, checksum)):
                if target.exists() and target.samefile(staged):
                    target.unlink()
            raise
        print('安装包', dest, '\nSHA-256', digest, '\n本地标签', tag, commit)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f'本地打包失败。{error}')
