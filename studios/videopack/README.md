# VideoPack 独立开发

以下命令在导出的 VideoPack 工程根目录运行。使用 macOS、Node 24.15+、npm 11、FFmpeg 和 ffprobe。首次安装依赖或启动 Electron 需要本机缓存或可访问的安装源。基础测试不需要模型。桌面测试默认隐藏窗口，调试时用 `TAICHU_TEST_WINDOW=visible npm run test:desktop`。

```sh
npm ci
npm run typecheck
npm test
npm run test:desktop
```

1. 编辑 `packs/videopack/`。类型检查直接读取可编辑源码。`npm run build` 重建 `.studio/`，执行层级、契约和审核检查，再编译桌面工作台。关闭上一次启动的应用后再构建。不要把工作区或手写文件放进 `.studio/`。
2. `npm run test:contract` 重新构建，启动临时 Core 和 CLI，保存 `check.json` 中的合成工程并实调工具。`npm test` 还运行 `test.mjs`，核对工具读数、重放、版本冲突、撤销与重做、草片和字幕。用有图形会话的终端运行 `npm run test:desktop`，检查创建工程、回读和重载。
3. 在已构建的目录运行下列命令。工作区放在工程外。再次调试时使用原工作区的绝对路径。

```sh
work=$(mktemp -d /tmp/videopack.XXXXXX)
export TAICHU_PI_DIR=disabled
npm run cli -- init "$work"
npm run dev -- "$work"
```

## 升级和回退 SDK

1. 关闭桌面和 Core，备份完整工作区。保留旧的 `package.json`、`package-lock.json` 和 `vendor/` 下的 SDK 压缩包。
2. 将新 SDK 放入 `vendor/`，执行 `npm install --save-dev ./vendor/新文件名.tgz`。核对锁文件的版本、来源和 SHA-512，再从 `npm ci` 重跑上面的检查。安装和构建都会核对压缩包摘要。
3. 在工程副本中核对历史版本、任务回执和另存文件。回退时恢复原来的两份 npm 文件和对应的 SDK 压缩包，重新执行 `npm ci` 和测试。切换前确认两个宿主都能读取工程格式并满足包的 `minHost`。

包内新增依赖用 `npm install --save-exact 包名@版本`。Core 直接导入的模块还需在本地 `review.json` 的 `imports` 登记。新增只读工具时同步更新工具声明、查询样例及业务断言。开发审核声明只影响本地组装。正式集成仍需太初维护者审核。

## 提交本地候选包

```sh
out=$(mktemp -d /tmp/videopack-candidate.XXXXXX)
npm run package -- --out "$out"
```

命令先执行 `npm test`，再从本次组装目录提取专业源码、审核申请和依赖记录，输出 `videopack-r<release>.tgz` 及 SHA-256。已有同名文件时停止。桌面测试另跑。旧工程升级 SDK 后，若没有 package 命令，可以直接执行 `node node_modules/taichu/scripts/studio-package.js --out "$out"`。

将候选包和核对过的摘要交给太初维护者。不要把它作为 SDK 安装。新版本交付前递增清单的 `release`。同一发布号不能对应两份不同内容。
