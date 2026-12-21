# 太初技术实验

这里保存可复跑的技术验证代码。正式工程不引用、不打包这些文件。结果只说明实验条件下的行为，产品验收另见 [M0 测试与验收](../docs/M0-testing.md)。

## 组合能力包

在项目根目录运行 `npm run build`，再执行 `node --test --test-concurrency=1 --test-timeout=240000 experiments/framework/composition/{core,desktop,lists}.ts`。需要 macOS、Node 24.15+、锁定依赖、Chrome 与 Electron 图形会话。运行时使用临时 HOME 和自造工作区。实际模型复测另设 `TAICHU_TEST_COMPOSITION_MODEL=1`，并按主 README 配置本机 Pi 1.10.0 和直连 MLX 的 Qwen3-4B-Instruct-2507-4bit。未设置时只走手动路径。不要与其他桌面测试并行。

[Core 验证](framework/composition/core.ts)检查两个独立项目、拒绝非法声明、工具授权、原号回读、跨工作区撤权和冷启动。 [桌面验证](framework/composition/desktop.ts)从侧栏新建工作区，试用、创建、移走项目副本并在独立浏览器打开，核对保存、发布、回收站和只保留管理器。模型分支再验证向导推荐及助手实际答复，不代表其他模型或其他指令的准确率。

[构建替换验证](framework/composition/rebuild.ts)在独立桌面副本中移走创建页的旧分块，检查已启动的窗口仍能打开向导。构建后运行 `node --test experiments/framework/composition/rebuild.ts`，需要 Electron 图形会话。

[长列表](framework/composition/lists.ts)检查 40 个工作区、100 条对话、60 个测试能力和 57 个组合项目。运行 `TAICHU_PI_DIR="$HOME/.taichu/local-ai/pi" node --test experiments/framework/composition/composer.ts`，用真实 Pi 和本机模拟回复核对生成方案、排队、用量与停止。要独立验证工具回传，运行 `TAICHU_PI_DIR="$HOME/.taichu/local-ai/pi" node --test experiments/framework/composition/pi.ts`。[工具实验](framework/composition/pi.ts)使用真实 Pi 与受控回环服务，观察工具名、下一条请求中的去重结果和撤权后的目录。它不测试模型自主选工具的准确率。

## 当前基座

当前验收用 `npm run verify`。只复查三个独立副本时，可运行 [重复验证](engineering/repeat.sh) 的 `bash experiments/engineering/repeat.sh --working`。运行需要本机 macOS、图形会话、Node 24.15+ 和已安装的锁定依赖。能力声明只在测试副本中登记。完整 M0 验收驱动和专用样例保存在 `taichu-foundation-v1.0` 标签。历史驱动须在该标签的独立副本中使用。

[Pi 审计](pi/audit.mjs)用本机 Pi 1.10.0 和临时观测副本对照请求、文件访问及网络记录。与正式提案及撤权联调时可使用 [独立观察器](engineering/trace.mjs)，将 TAICHU_TEST_TRACE 指向私有临时目录中的新文件。只记录允许字段，不保存票据和模型正文。

配置本机 Pi 与本地模型后，从根目录运行以下额外检查。

```sh
trace=$(mktemp /tmp/taichu-trace.XXXXXX)
TAICHU_TEST_TRACE="$trace" node --import ./experiments/engineering/trace.mjs --test --test-timeout=45000 --test-concurrency=1 tests/consent.test.ts tests/pi.test.ts
node experiments/engineering/check-trace.mjs "$trace"
```

## 本地版本预览

使用 Node 24.15+ 和 Git，先按[开发入口](../README.md#本地版本预览)安装独立依赖。运行 `node experiments/engineering/release-preview.mjs`。临时仓库覆盖无基线、维护提交、三级版本建议、草稿重复生成、拒绝发布参数与误推拦截。接收端也是临时本地仓库。

## macOS 发版演练

按[打包环境](../README.md#macos-本地发版与打包)准备 Apple Silicon Mac。运行 `python3 experiments/engineering/mac-release.py`。该命令只在无远端的临时副本中演练已提交的 `main`，检查错误版本、提交不符、未提交文件、上传参数与同名安装包的拒绝路径。随后执行完整回归、构建、试装，核对临时标签和 SHA-256，再清理副本。不要与其他桌面回归并行。

## GamePack

[工作台三案对照](gamepack/workbench.html)用同一组弹板记录比较场景居中、左侧对话和对话为主。底栏或左右键切换，网址可加 `?variant=b`。调研依据与测量结果在“调研与取舍”中。回放、提问和保留只在本页演示。运行 `node experiments/gamepack/workbench-check.mjs` 复核五档桌面尺寸和窄屏交互，依赖项目的 playwright-core 和本机 Chrome。可以用 CHROME 指定浏览器路径，输出写入独立临时目录。

[研究拼图与回放](../docs/GamePack-map.html) · [双弹板样例](gamepack/arena.gd) · [断言与复跑](gamepack/run.mjs) · [模型对照](gamepack/judge.py)

从仓库根目录运行 `node experiments/gamepack/run.mjs`。需 Node 24.15+、项目锁定依赖与 Godot 4.7.2，默认使用 macOS 的 /Applications/Godot.app/Contents/MacOS/Godot，可用 GODOT 指定绝对路径。首行打印临时副本路径。用 `node experiments/gamepack/check.mjs <副本路径>` 在离线 Chrome 核对页面和轨迹，需要已有 playwright-core 与本机 Chrome，可用 CHROME 指定路径。

追加 `--model` 到 run.mjs 命令会用本机 MLX 和 Qwen3-4B-Instruct-2507-4bit 按正反顺序各跑一轮对照。LOCAL_AI 默认指向 ~/.taichu/local-ai，需有 python/bin/python、mlx_lm 和同名权重目录。逐步记录、场景快照和可选 model.jsonl 只保留在临时副本。仅复核受控样例、工具目录和离线选案，不接入正式游戏包，不调用 Pi 或外部服务。

## 工程边界与独立开发

### VideoPack 独立 npm 工程

从根目录运行 `node experiments/engineering/independence/video-project.mjs`。需要 macOS 的 `sandbox-exec`、Node 24.15+、npm 11、项目锁定依赖、FFmpeg 和 ffprobe。实验副本额外安装 `fraction.js@5.3.4` 验证包内新增依赖。已缓存全部依赖时可以设置 `npm_config_offline=true`。

[驱动](engineering/independence/video-project.mjs)用空 npm 缓存导出工程。消费端先确认读取仓库返回 EPERM，再安装、检查类型、构建和实调。核对压缩包改动、未登记导入均被拒绝。补登记后重新核对 35 帧为 7/5 秒、原业务断言和 SDK 摘要。首行是证据目录，末行应有 COMPLETE。该限制仅用于检查源码依赖。独立桌面创建与重载另按[工程说明](../studios/videopack/README.md)运行，需图形会话。

### VideoPack 升级、回退与回集成

沿用上一节环境，另需 unzip 和 tar。输入为首次独立开发交付的 `VideoPack.zip`，SHA-256 为 `7250b2a0fc1b8736f9cfdf5a7ccf0a4296c688fedc0c0dc39ee65549d6b3bf23`。原件保存在仓库外。两个 SDK 都是契约 v1、Host 3。该实验不改变正式名单。

1. 运行 `node experiments/engineering/independence/video-return.mjs "$zip"`。将首行目录记为 `team`。检查末行 COMPLETE。[升级驱动](engineering/independence/video-return.mjs)保持 r1 源码不变，按旧、新、旧、新切换 SDK。校验安装目录与锁文件不匹配时拒绝，核对两次 r1 打包摘要。实验 r2 额外申请 fraction.js，给镜头摘要增加精确秒数。它只在临时目录中使用。
2. 运行 `node experiments/engineering/independence/video-integrate.mjs "$team" "$r1"`，另需 Python 3.10+。`team` 为自己生成的受信目录，`r1` 指向[版本锁](../integration/packs.lock.json)对应的原始 `videopack-r1.tgz`。SDK 变化会改变重打包的摘要，驱动会验证同号异包被拒绝。将首行目录记为 `host`。[集成驱动](engineering/independence/video-integrate.mjs)从无视频实现的基座副本开始，直接调用[宿主审核、锁定、组装和回退命令](../docs/Taichu-Studio-SDK.md#宿主维护者命令)。以仓库锁定的 r1 为基线，仅在副本内演练 r2。检查审核、摘要、宿主版本、依赖和工具不符时锁文件未变。核对回退后仍保留两版历史及末行 COMPLETE。
3. [冷启动检查](engineering/independence/video-history.mjs)在同一工作区依次生成 50、75、100 帧三稿。第一稿来自旧 SDK，第二稿来自新 SDK，第三稿来自集成后的 r2。核对 `$team/history.json` 的工作区身份、不同 epoch、版本、任务和六份文件摘要。检查 `$host/revert.log` 与 `$host/restore.log` 的读数。r1 应能重开第三稿，精确秒数字段只在 r2 出现。
4. 按[开发入口](../README.md#开发入口)配置本机 Pi 与 MLX。在 `$host/r2` 先运行 `node -e "require('electron')"` 准备 Electron，再运行 `npm run verify`。与其他桌面回归串行执行。未运行此步时，前面三步仅证明构建、Core、CLI 和文件回读。

### 开发契约 v1 的跨宿主复验

[冻结记录与归档摘要](../docs/Taichu-dev-contract-v1.md) · [Studio 开发指南](../docs/Taichu-Studio-SDK.md)

先将外部验收归档 `Taichu-Contract-v1-evidence.zip` 解压到仓库外。将 `evidence` 设为解压后的 `Taichu-Contract-v1` 目录。两条命令使用 macOS、Node 24.15+、npm、unzip 和已安装的锁定依赖。驱动校验输入 ZIP 的 SHA-256，分别在独立临时目录运行，无需模型或图形会话。

```sh
node experiments/engineering/independence/v1/run.mjs "$evidence/inputs"
node experiments/engineering/independence/v1/teams.mjs "$evidence"
```

[跨版本驱动](engineering/independence/v1/run.mjs)先复现 Host 2 的校验错误和工具漏登记，再检查 Host 3 的声明差异、保存后逐项查询、最低版本拒绝、新旧任务回放、文件摘要和回退。最后运行[结构化错误用例](engineering/independence/v1/errors.mjs)。核对各次 epoch、拒绝原因、两份报告摘要和末行 COMPLETE。声明检查与已保存工程检查的范围见[开发指南](../docs/Taichu-Studio-SDK.md)。

[联合复验](engineering/independence/v1/teams.mjs)提取第二轮盲测包的专业源码和审核条目。用当前源码生成的套件重新组装，执行 `npm run test:saved` 和[联合检查](engineering/independence/v1/blind.mjs)。比对[独立预期](engineering/independence/v1/oracle.json)、原工程状态和另存文件，末行应有 `COMPLETE independently verified both extensions`。要复核各团队的原始用例，另解压各包并执行其 `verify.sh`。实验包不进入正式名单。

### 专业团队独立开发与回归

从根目录运行 `node experiments/engineering/independence/p0/run.mjs`。使用当前工作区源码生成开发套件，只在临时目录组装受信测试包。需要 macOS 图形会话、Node 24.15+、锁定依赖、FFmpeg、ffprobe、Godot 4.7.2 和本机 Pi 1.10.0。模型使用固定回环响应。可设 TAICHU_PI_DIR 和 GODOT 指向本机依赖。与其他桌面回归串行执行。

首行是临时目录。核对[验收记录](engineering/independence/p0/README.md)、[SDK 独立用例](engineering/independence/p0/contract.mjs)、[双包与故障实验](engineering/independence/p0/run.mjs)、[中断恢复](engineering/independence/p0/recovery.mjs)及末行 COMPLETE。故障仅注入临时包和测试子进程。下方锁定旧提交的入口用于重现改造前的失败。

### 冻结基座后的双专业包接入

[架构评估](../docs/Taichu-L2-assessment.md) · [实验判据、读数与接入成本](engineering/independence/README.md) · [GamePack 样例](engineering/independence/game/)

从仓库根运行 `bash experiments/engineering/independence/run.sh`。锁定 `e6f3b3a`，在临时副本重跑笔记和双弹板，验证专业委托、模型切换、移除与恢复、独立编译、同类操作及数据文件对照。依赖 macOS 图形会话、Node 24.15+、锁定依赖、本机 Pi 1.10.0、FFmpeg、ffprobe 和 Godot 4.7.2。默认用固定回环响应。加 `--model` 用已有 MLX 和 Qwen3-4B-Instruct-2507-4bit 实测。加 `--verify` 还先执行原版完整回归，需要第二套 Qwen3-0.6B-4bit 权重。首行是临时目录。与其他桌面检查串行运行。

### 可扩展底座的局部对照

从根目录执行 `bash experiments/engineering/access/growth/run.sh pack`。pack 从冻结提交 0b1ba11 导出源码，其余组从 taichu-foundation-v1.0 标签展开对应版本。使用本机 Node 24.15+ 和项目锁定依赖。可替换最后一个参数。

| 组名 | 观测与限制 |
|---|---|
| pack | 在 combined、acyclic 候选上加入独立字幕包。核对依赖图、模拟在途停用、拒绝与发布、结果超限、缺包重开和其他包继续工作。需 macOS 图形会话。原型只写临时记录。 |
| cold | 当前源码验证模式冷启新 Core，各跑六次。记录未挂载的画布声明数、就绪时间、首次 open 的实际响应字节及进程 RSS。 |
| scale | 需本机 Chrome。离线页分开改变登记、启用与激活数量。统计合成事件与下一帧、模块激活和回调次数。不是工作台帧率。 |
| release | 同一受信字幕模块采用绑定入口或独立文件。比较校验失败、换版、迟到返回和回退。只模拟发布边界，不安装插件。 |

### 平台接入与扩展性

[离线报告与证据索引](../docs/Taichu-platform-access-2026-12-15.html) · [固定样本和判据](engineering/access/cases.txt) · [隔离复跑入口](engineering/access/run.sh)

从仓库根目录运行 `bash experiments/engineering/access/run.sh edges`。用下表的组名替换 `edges`。每组从冻结提交 0b1ba11 导出源码、测试和构建输入到临时目录，只在副本应用实验补丁。首行打印目录。完成时输出 `complete`。没有新增 npm 依赖。基线为 0b1ba11。

| 组名 | 检查内容 |
|---|---|
| edges | 目标换代、重复派发、文件回执反序、迁移、无包重开、同名实例数据样本 |
| models | 旧项目调参、冻结和离线重开，兼容服务、外置协议映射、内置中继对照 |
| menu | 管理模型、搜索直连和白名单声明。保留原版缺入口断言 |
| agent | 同一回环模型上的 Pi 与 Direct、忙碌、取消、重试和像素核验 |
| packs | 织纹原版注册失败、独立印刷盲测、格子和共享状态。保留发现类型环前的版本 |
| merged | 类型环修正、绘制去重、三包共存、授权与移除后交接 |
| windows | 三种构建、五档 Electron 窗口、长草稿、流式与错误状态，移除后逐图比对 |
| verify | 原版、三包修正版、移除版依次执行完整回归和视觉对照 |

需要 macOS 图形会话、Node 24.15+、已安装的锁定依赖。models、agent、merged、windows、verify 使用已有的 Pi 1.10.0。verify 另需本地 baseline-m04 标签、MLX Python 和两套 Qwen 权重。默认根目录为 `~/.taichu/local-ai`，可用 `LOCAL_AI` 指向同结构的只读依赖。模型只用回环。媒体对照另跑 `bash experiments/run.sh media`。只使用受信实验样本。运行数据与日志留在项目外。

### 工程整理对照

[实验数据和判定](../docs/engineering-2026-12-15.md)。在本地 Git 仓库根目录使用 Node 24.15、已安装的锁定依赖和本地标签。后两项还需要 macOS 图形会话，均使用临时副本，不安装依赖。

1. `node experiments/engineering/compare.mjs` 从 baseline-m04 提取原函数。对照归档、只读入口、图标依赖和扩展断开时序。Node 可能提示 stripTypeScriptTypes 为实验 API。
2. `bash experiments/engineering/blind.sh` 准备前后各三份独立工程和一个合并副本。给每个全新智能体一份，只发 [任务](engineering/tasks.txt) 首行和相应字母两行。不要展示报告、补丁或其他组结果。各自用 git add -A 和 git diff --cached --binary 导出到副本外。在同版本合并副本用 git apply --index 逐一应用，再 npm test。真实 Pi 组需要 README 的本机环境。目录隔离不等于安全沙箱。
3. `bash experiments/engineering/repeat.sh architecture-frozen` 从同一提交分别展开三次，复用本机依赖，运行类型、构建和 42 个不需要 Pi 的测试。首行为证据目录。

## 桌面界面复核

### 短剧编辑器的返回入口

[桌面复查](conversation-ui/studio-navigation/return-desktop.mjs)在两个独立工作区比较「工作台」、首页 Logo、新对话、搜索和退出专注。先运行 `npm run build`，再运行 `node experiments/conversation-ui/studio-navigation/return-desktop.mjs`。需要 macOS 图形会话、项目依赖和本机 Electron，不调用模型。

[三案对照](conversation-ui/studio-navigation/return-build.mjs)复用短剧导航样例，用 Git 从 `afaf798` 提取渲染组件。用底栏或左右键切换 A 保留、B 移除、C 按需。切换方案保留当前状态，切换场景或重置会清空页面内的模拟修改。默认进入第二集第三镜。加 `?variant=c&scene=chat&start=home` 可从对话开始。

```sh
lab=$(node experiments/conversation-ui/studio-navigation/return-build.mjs)
node experiments/conversation-ui/studio-navigation/return-check.mjs "$lab/index.html"
```

单文件页面在 `$lab/index.html`。对照脚本使用项目 Playwright 和本机 Chrome，可用 `CHROME` 指定路径。底栏另占 48 像素。脚本首行输出临时证据目录。

### 工作台与短剧编辑器导航

[正式桌面走查](conversation-ui/studio-navigation/desktop.mjs)用独立 HOME、两个自造工作区和回环视频测试服务，核对五档布局、980 像素边界、图标栏、专注模式、会话与素材往返、工作区切换、播放位置和生成任务。需 macOS 图形会话、FFmpeg 和 ffprobe。服务返回测试图，不执行模型推理。加 `--boards` 可用同一套车站分镜图和静帧视频复核正式编辑器。

[离线导航对照](conversation-ui/studio-navigation/build.mjs)通过 Git 将 7772a36 的渲染组件提取到临时目录，用 Vite 在内存中组合三种布局与模拟数据。首行输出临时目录，内含单文件 `index.html`。用底栏或方向键比较三种方案。默认打开第二集第三镜，`?variant=c&start=home` 从工作台开始。模拟保存、任务和草稿只在本页有效。

```sh
npm run build
node experiments/conversation-ui/studio-navigation/desktop.mjs
lab=$(node experiments/conversation-ui/studio-navigation/build.mjs)
node experiments/conversation-ui/studio-navigation/check.mjs "$lab/index.html"
node experiments/conversation-ui/studio-navigation/boundary.mjs "$lab/index.html"
```

两项离线走查使用项目 Playwright 和本机 Chrome，可用 `CHROME` 指定路径。结果各自写入首行所示临时目录。主对照给底栏额外留 48 像素，另测底栏占用编辑区的情况。边界对照仅移除原型样式与切换条，保留常驻侧栏来检查窄窗口。

### 工作台导航与能力归属

[离线对照原型](conversation-ui/navigation/index.html)可分别切换顶部、创作入口和管理界面。选「同名面板」再切换面板位置。左右键切换高亮方案，网址保留方案与样例，重置只清空演示状态。游戏制作等为模拟输入。

在项目根目录执行以下命令。桌面走查使用构建后的 Electron、独立 HOME 和工作区，混合目录与同名控件只在临时 Core 副本登记。原型走查使用项目的 Playwright 和本机 Chrome，可用 `CHROME` 指定可执行文件。两者首行分别输出临时证据目录。

```sh
npm run build
node experiments/conversation-ui/navigation/desktop.mjs
node experiments/conversation-ui/navigation/check.mjs
```

### 工作区入口与内容

[工作区交互对照](conversation-ui/workspace/index.html)是离线单文件。底栏可选「环境切换」「目录展开」「分开操作」，左右键循环切换。「并排看」对比同一份内容。「重置」清空本页模拟状态。新建、打开和保存均为内存演示。示例入口可用 `?variant=c&sample=many`。

在项目根目录用 `node experiments/conversation-ui/workspace/check.mjs` 运行三档 Chrome 对照。依赖项目 Playwright 和本机 Chrome，可用 `CHROME` 指定可执行文件。脚本另测隐藏原型底栏后的可见行数。执行 `npm run build` 后，用 `node experiments/conversation-ui/workspace/desktop.mjs` 复查正式 Electron 的目录菜单、会话、短剧和素材。该脚本需要 FFmpeg 和 ffprobe，在独立工作区导入本机生成的静音样本，模拟文件选择，不调用模型。脚本首行分别输出临时证据目录。

### 基础走查

先运行 `npm run build`。从项目根目录运行 `node experiments/conversation-ui/desktop/walk.mjs --empty` 检查空工作区。去掉 `--empty` 检查会话、搜索、归档和素材列表。有本机 Pi 环境变量时会发送合成请求。只在已配置的免费本机端点复跑。

### 流式回复与连续操作

完成构建后，设置本机 `TAICHU_PI_DIR`。[对话走查](conversation-ui/desktop/reply.mjs) 启动正式 Electron 和 Pi，用独立工作区与本机回环服务控制文本分段及 HTTP 400。它不调用真实推理模型。首行输出临时目录。

```sh
node experiments/conversation-ui/desktop/reply.mjs --record
node experiments/conversation-ui/desktop/reply.mjs --reduce
node experiments/conversation-ui/desktop/reply.mjs --lab
```

检查停止、失败、重试后的焦点，以及 40 轮历史中发送、上翻 42 像素、恢复跟随和完成时的滚动位置。`--record` 保存 JPEG 帧和 FFmpeg concat 时间表 `times.txt`。`--reduce` 另查减少动态效果模式。`--lab` 从当前构建导出离线 `reply.html`，供切换等待、停止和跟随方案，跳过正式结果断言。对照数据随构建变化。脚本耗时和帧间隔只适用于本次采样。

### 长列表与窄窗口

[长列表走查](conversation-ui/desktop/crowded.mjs)新建 120 个会话并检查搜索、切换与当前项定位。加 `--attachments` 检查多附件和长草稿。早期界面方案与专用样例见冻结标签内的实验索引。

## 历史交互原型

[空白工作台](conversation-ui/base.html)和[三种布局](conversation-ui/base-variants.html)可直接离线打开。`conversation-ui/` 下的早期设计稿独立运行，不代表正式工作台已接入相关能力。历史设计的完整复跑环境和材料见冻结标签。

## 先看双入口实验

1. [核心服务](m0-reconnect/lab/core.cjs)负责工作区快照、订阅、命令去重和任务状态。
2. [客户端](m0-reconnect/lab/client.cjs)分别运行在 Node 命令行与 Electron 桌面。桌面从渲染后的页面读回结果。
3. [文件任务](m0-reconnect/lab/worker.cjs)执行压缩，也能模拟中断和迟到写入。
4. [实验驱动](m0-reconnect/lab/run.cjs)设置故障时点。[独占写入实验](m0-reconnect/lab/owners.cjs)单独验证启动竞争。[离线检查](m0-reconnect/verify.py)复核两端记录与实际文件。

以下命令在 Taichu 根目录运行。桌面实验需 macOS 图形会话。复跑环境使用 Node.js 24.15、Python 3.10 和 Electron 43.8.3。把示例路径替换为已有的 Electron 可执行文件。

```sh
export ELECTRON="/path/to/Electron.app/Contents/MacOS/Electron"
bash experiments/run.sh m0-reconnect
```

这会运行三轮主流程、三轮反向重连、四组故障对照和独占写入实验，并自动复核结果。脚本会终止本轮创建的测试进程。末行 `complete` 后为证据目录。复查已有结果时，运行 `python3 experiments/m0-reconnect/verify.py <证据目录>`，也可指定原证据包解压后的 `observations`。详见[重连、取消与重试报告](../docs/M0-reconnect-cancel-retry-2026-12-14.md)。

## Pi 接入对照

运行 `bash experiments/run.sh pi`，对照 Pi 1.10.0 的 SDK 和 RPC。[驱动](pi/probe.py)使用本地回环服务、临时目录和自造输入。[用例](pi/cases.py)覆盖工具授权、队列、进程中断、旧请求和启动计时。默认不调用模型，故障注入只终止本轮创建的测试进程。用 `python3 experiments/pi/verify.py <证据目录>` [复查事件](pi/verify.py)。详见[实验报告](../docs/Pi-SDK-vs-RPC-2026-12-14.md)。

需要 Node.js 22.19+、npm 和 Python 3.10+，实测 macOS。默认只向临时目录安装指定版本的 Pi。离线可将 `PI_MODULES` 设为已安装该版本的 `node_modules` 绝对路径。可选模型组需 Apple Silicon、含 MLX LM 的 Python 环境和本地 Qwen3-0.6B-4bit 权重目录。将 `PI_WEIGHTS` 指向其绝对路径后运行同一命令。脚本不下载模型或读取个人 Pi 配置。

### Pi RPC 纯提案与真实视图

在上面的本机推理环境中设置 `PI_MODULES`、`PI_WEIGHTS` 和 `ELECTRON` 三个绝对路径，运行 `bash experiments/pi/e2e/run.sh`。需要 macOS 图形会话。入口在临时副本中组合 Pi、重连实验的 Node Core 和框架实验的 Electron 画布，不安装依赖。详见[用例](pi/e2e/run.py)、[离线复核](pi/e2e/verify.py)和[端到端实验报告](../docs/Pi-RPC-Core-view-2026-12-14.md)。

## 其他实验

统一使用 `bash experiments/run.sh <组名>`。入口会为需要落盘的旧脚本准备临时副本。不要直接在项目根运行会移动样例、写文件或中断进程的内部脚本。

| 组名 | 源码与用途 | 运行条件 |
|---|---|---|
| `m0-view-race` | [授权后取消与旧恢复](m0-view-race/driver.cjs)，对照[渲染端检查](m0-view-race/hooks.js)与真实画布。[实验报告](../docs/M0-view-race-2026-12-14.md) | Node.js、Python 3、`ELECTRON` 和 macOS 图形会话。使用固定提案 |
| `m0-open-file` | [文件发布对照](m0-open-file/run.py)与[旧写入者](m0-open-file/writer.cjs)复现句柄污染。[历史实验报告](../docs/M0-open-file-2026-12-14.md) | macOS 非 root 用户、Python 3.10+、Node.js 24.15+。只使用临时样本 |
| `m0-process-tree` | [取消与崩溃恢复](m0-process-tree/run.py)控制[真实文件进程](m0-process-tree/job.cjs)，复测停止、限写和重复派发。[实验结果](../docs/M0-process-tree-2026-12-14.md) | macOS、Python 3.10+、Node.js 24。只在自造目录运行，会强制终止本轮测试进程 |
| `skill-trials` | [技能试用](skill-trials/)中的重连、取消、并发、文件版本和等量工作对照。含故意错误的实现 | Node.js。最快的离线入口 |
| `preflight` | [开工前实验](preflight/)覆盖多文件中断、模块重载、写入限制、视频裁切和双入口。见[第一轮审查](../docs/Taichu-preflight-review-2026-12-14.md)的 X2、X3、X5、X7 | Node.js、Python、FFmpeg、ffprobe 和 `ELECTRON` |
| `framework` | [短连接](framework/ipc/)、[视图与文件处理器](framework/lab/)、[跨扩展交接](framework/hand/)、[固定失败复查](framework/compare-repair.py)。见[框架评审](../docs/Taichu-framework-M0-review-2026-12-14.md)的 E1–E4、E7 | Node.js、Python 和 `ELECTRON`。使用固定提案，无需模型 |
| `engine` | [Creator 序列化与恢复](framework/engine/mapping.test.js)合并了 X1 和 E8 的五个测试 | `ENG` 指向已配置 Jest 的 Creator 开发树 `resources/3d/engine` |
| `media` | [逐帧、时长与音轨对照](skill-trials/media/run.py) | Python、FFmpeg、ffprobe |
| `doc-preview` | [架构演示页检查](doc-preview/check.cjs)检查当前架构拼图、对话路径、文件链接与窄屏布局 | 已有 Chrome 和 playwright-core。可用 `CHROME` 与 `PLAYWRIGHT_CORE` 指定可执行文件和模块绝对路径 |

其他只读入口按需调用。运行 `python3 experiments/skill-trials/discover.py .` 检查本机 Codex 能否发现项目技能。运行 `node experiments/preflight/view.cjs` 对比 v1.0 归档页面与 Ajv 6 校验，需要本机能解析 ajv。运行 `node experiments/framework/three.cjs` 检查 Three.js 的对象身份和材质共享，可通过 `THREE_ENTRY` 指定已有 three 模块入口。无需向产品添加这些依赖。

## 历史与维护

- [旧执行器协议](preflight/historical-agent/)和[本地模型试验](framework/historical-agent/)保留了 X4、E5–E7 的历史脚本。它们不参与上述复跑，也不作为 Pi 的验证结果。原环境依赖 Codex、DSH 或 MLX 与本地 Qwen 权重。复查时在临时目录展开对应脚本，后者还需要同级的 `lab/`、`agent/` 和本机 `weights/`。不可把缺少本地权重当成联网调用授权。
- 新实验优先复用已有主题。新增主题时把源码、最小输入和复跑命令放在 `experiments/<主题>/`，在本页登记入口、依赖和对应结论。保留能揭示问题的失败对照。
- 运行数据、日志、缓存、模型权重和第三方安装包留在项目外。实验报告放在 `docs/`。转入正式开发时按已采纳的契约单独实现和验收。

## Pi 原生调用与能力复用

从工程根目录运行。使用 Node 24.15+、macOS、已安装的锁定依赖、本机 Pi 1.10.0 与 MLX 服务，按 [README 的本机配置](../README.md) 设置 `TAICHU_PI_DIR`、`TAICHU_PI_PORT` 和 `TAICHU_PI_MODEL_NAME`。真实推理只连接本机回环，不使用远程模型或付费接口。桌面组要有图形会话，串行运行。每个实验打印独立临时证据目录。

```sh
npm run build
node experiments/pi/native.mjs
node experiments/pi/native.mjs --model
node --test --test-timeout=240000 experiments/pi/handoff.ts
node --test --test-concurrency=1 tests/tools.test.ts tests/mcp.test.ts
```

- [协议对照](pi/native.mjs)在独立沙箱中只提供一个读取工具。固定回环、真实推理各对照工具关闭、读数 2、读数 3。核对派发数和下一次模型请求的工具结果。此组自身不验证编辑器。
- [人工接管与交回](pi/handoff.ts)用本机 Qwen3-4B-Instruct-2507-4bit、温度 0、关闭思考和真实桌面。临时登记数值与色调控件，检查两个手调起点、只读问句、选项修改和撤销。脚本代点预览确认。另用正式构建的 VideoPack 和受控模型，在工具返回后通过 CLI 保存新稿，检查旧解读失效和下轮回读。结果打印到终端，工作区随测试清理。
- [工具测试](../tests/tools.test.ts)使用可控模型流，覆盖回执身份、拒绝、过期、取消、画面不符及技能缺失。[MCP 测试](../tests/mcp.test.ts)启用临时策略，以独立本机 HTTP 对端和 stdio 客户端核对导入、导出、掉线及撤权。测试不访问外部账号。

## 首页自然语言发现与新建工程

[实验驱动](pi/discovery/run.mjs)在空白持久工作区输入「帮我创建一个双鱼男与天秤女的爱情故事短剧」。先跑未改动的单包首页，再在独立的双包副本比较直接给动作和先选能力。适用范围为本机 Pi、无选区、无附件、无显式工具和非计划模式。实验会代点确认或拒绝。不要连接个人工作区。

沿用上节的本机环境。用 Qwen3-4B-Instruct-2507-4bit、温度 0，关闭思考，准备好锁定依赖和 FFmpeg。设置 TAICHU_PI_DIR、TAICHU_PI_PORT、TAICHU_PI_MODEL_NAME 后，在仓库根目录执行。与其他桌面回归串行运行。

```sh
set -eo pipefail
lab=$(mktemp -d /private/tmp/taichu-discovery.XXXXXX)
git archive 53c6040 | tar -x -C "$lab"
ln -s "$PWD/node_modules" "$lab/node_modules"
cd "$lab"
npm run build
npm run studio:sdk -- "$lab/pilot"
ln -s "$lab/node_modules" pilot/kit/node_modules
cp -R experiments/engineering/independence/podcast/packs/podcast pilot/packs/
node -e "console.log(JSON.stringify([...require('./pilot/review.json'),...require('./experiments/engineering/independence/podcast/review.json')]))" > pilot/both.json
(cd pilot && node kit/scripts/team.js both.json packs app)
node --test experiments/pi/discovery/run.mjs
PILOT_CLARIFY=1 node --test --test-name-pattern='^(direct|staged)' experiments/pi/discovery/run.mjs
```

每次首行打印证据目录。分别将两个目录传给下列命令，核对模型请求、调用编号、下一次请求携带的回执、桌面答复和重启后的工程。输入 Token 按 MLX 报告逐次相加，含缓存和生成分镜。耗时从按下回车计至显示答复，多轮相加，不含重启。测试进程退出成功仅说明走查结束。

```sh
node experiments/pi/discovery/empty.mjs "$first" > "$lab/empty.json"
node experiments/pi/discovery/score.mjs "$first" > "$lab/comparison.json"
PILOT_CLARIFY=1 node experiments/pi/discovery/score.mjs "$second" > "$lab/clarification.json"
```

[固定样例](pi/discovery/cases.mjs)按正反顺序各跑一轮。补测在多候选追问组只替换播客动作说明。在单候选的短剧停用和已有工程组，把询问类型的 ask_goal 换成返回实际原因的 explain_unavailable。全部停用时，仅在原有文字回复前显示当前状态。用户按预设回答，即使上一问失败也继续记录。选对最终动作、重开符合要求的工程和全程完成分别计数。全程完成要求追问正确、一次确认、派发与回执对应、冷启读数符合预期。角色关系、回答是否误导和画面仍需人工复核。

[临时装配](pi/discovery/assemble.mjs)只修改实验副本。[短剧](pi/discovery/adapters/videopack.mjs)和[播客](pi/discovery/adapters/podcast.mjs)各自的动作声明与实现由[静态清单](pi/discovery/offers.mjs)登记，复用手动入口的数据结构与 save。[发现与确认](pi/discovery/pilot.mjs)复用 Core 的 operation、scopedTools、studioCall 和 studioRead。正式 SDK 的全局工具审核只接受读取。本实验未改变这个边界，未对 CLI 或 MCP 增加写工具，也不证明第三方包可自行声明写权限。

在 0e74fdc 上，原版首页收到 0 个工具。无参工具初测两路都被模型添加了额外字段。改成严格校验固定的 `source=user`，业务输入取用户原文。主实验两路各跑 24 组，均选对并重开 10/10 个目标工程，全程完成 6/10，有效追问 2/8。直接给动作共 58 次模型请求、31,123 输入 Token，先选能力共 94 次、46,372 Token。这两个包的规模下优先直接给动作。部分时段另有桌面回归，耗时仅供参考。

补测两路各跑 14 组，有效追问均为 8/8，涉及创建的 4/4 全程完成。仅短剧停用或已有工程时，模型直接说明原因，未调用解释工具。全部停用时，界面前置说明正确，但模型仍承诺稍后创作。[纯文字对照](pi/discovery/empty.mjs)只跑 Pi 请求，替换系统提示后两次都生成故事，仍未稳定说明停用原因。保存状态应直接取自框架。

## Host 8 首页新建与草片续做

使用同一台机器上的 Pi 1.10.0、Qwen3-4B-Instruct-2507-4bit、温度 0 和关闭思考。沿用[本机模型配置](../README.md#选择和添加模型)并设置 TAICHU_PI_DIR、TAICHU_PI_PORT、TAICHU_PI_MODEL_NAME。串行执行桌面用例。

```sh
lab=$(mktemp -d /private/tmp/taichu-creation.XXXXXX)
npm run build
node --test --test-name-pattern='^(video|rough from|decline rough)' experiments/pi/creation/desktop.mjs
node experiments/pi/creation/assemble.mjs "$lab/sdk"
npm --prefix "$lab/sdk/app" test
npm --prefix "$lab/sdk/app" run test:saved
TAICHU_CREATION_APP="$lab/sdk/app" node --test experiments/pi/creation/desktop.mjs
```

[桌面驱动](pi/creation/desktop.mjs)使用正式首页和临时工作区，通过实际确认控件创建工程。VideoPack 使用正式构建。播客在未修改宿主的 SDK 中与 VideoPack 一同组装，复用原包和业务保存方法。新建走查核对首次保存、冷启动回读、取消、拒绝和并发防覆盖。证据目录由运行时打印。草片走查在创建确认后模拟选择原生制作对话框，核对取消及换区后不派发，并用 FFprobe 检查草片的音画流、在桌面播放。随后在原对话按手调读数调整时长并撤销。使用绘本静帧和系统旁白。

改前在 `cc84014` 发同一条新建加制作请求，工程保存后没有制作确认或任务。真实小模型曾把原文填入选择工具的 `source`，工具现在只取对话中的用户原文。草片首轮试音长于原镜头，使用测得的旁白长度延长候选镜头。复测生成 35.24 秒、540 × 960、25 fps 的 MP4，独立读取音画流。原工程仍为修订 1。同一对话内手调到 6 秒，AI 调整到 5 秒，撤销读回 6 秒。制作确认被拒绝或切换工作区后，原工程的任务列表为空。

## Host 9 统一导演委托复跑

沿用上一节的本机 Pi、MLX 和构建命令，运行 `node --test --test-name-pattern='^rough from the same conversation$' experiments/pi/creation/desktop.mjs`。实际操作首页、确认、播放器和统一输入框。核对原会话的任务卡、独立读取的草片音画流、镜头目标、导演改名候选、助手只读分析和时长调整撤销。

窄屏视觉对照的两处变化来自 AppKit 滚动条模式。同一环境下从 `156e4ba` 及候选各采集 30 张，摘要逐张一致。给测试窗口单独指定始终显示滚动条后，30 张均与既有基线匹配。

## Studio 草稿交接

使用上节本机 Pi、MLX 和桌面环境，以及 FFmpeg 和 ffprobe。用 Qwen3-4B-Instruct-2507-4bit，温度 0，关闭思考。只使用临时 HOME、合成工程和本机回环。串行运行，脚本在统一对话里代点确认和拒绝。

1. 执行 `npm run build` 和 `node --test --test-timeout=240000 experiments/pi/studio-draft.ts`。VideoPack 从 4 秒手调至 6 秒，在统一对话说「再缩短一秒」。检查差异、实际 5 秒、未落盘、撤销回 6、再次调整后手动保存、重开和第二镜不变。
2. 受控模型检查只读、越界、半帧、设为 3 秒却试图减少 3 秒、无原声时拒绝音量参数、移除选区、拒绝、手调后改回同值、换镜头和并发保存。导入临时有声视频，手调时长和原声，再调整音量。检查模型收到的两项读数、最近手调属性、实际界面、撤销和磁盘内容。
3. 执行 `npm run studio:sdk -- "$out/release"`，其中 out 指向新建的项目外临时目录。给 kit 安装锁定依赖。把[播客包](engineering/independence/podcast/README.md)的 packs/podcast 复制到 release/packs/。把播客 review.json 数组条目追加到 release/review.json，保留短剧条目。在 release 运行 `node kit/scripts/team.js review.json packs app`，再按播客说明运行两项 SDK 测试和独立断言。双包仅用于实验。
4. 在仓库根目录用 `TAICHU_PODCAST_APP="$out/release/app" node --test --test-timeout=240000 experiments/pi/studio-draft.ts` 增测 75 → 60 → 50 点、撤销和保存。双包组装时还验证同一会话从播客切到短剧、保留未发送内容，再切回播客使原请求失效。可将 `TAICHU_PREVIOUS_APP` 指向独立目录构建的 Host 5（073a0d2）、Host 4（f00ca8b）或 Host 3（2c787f0）。旧宿主创建视频工程，新宿主按原号重放并保存，最后退回旧宿主回读。不要用生产工程。

## Studio 多属性意图与主动澄清

沿用上节的 Electron、Pi、MLX 和 FFmpeg 环境。运行前按 README 设置 TAICHU_PI_DIR、TAICHU_PI_PORT 和 TAICHU_PI_MODEL_NAME，端口指向本机真实模型。使用 Qwen3-4B-Instruct-2507-4bit，关闭思考，温度 0。串行运行，勿使用真实工程。脚本使用合成有声视频，在本机回环转发原始模型请求和响应，复用 [Core 与 Pi 观察器](videopack/trace.mjs)。临时证据目录保留请求、模型输出、调用事件和截图，包含本地临时路径，不随源码交付。

1. 执行 `npm run build` 和 `node --test --test-timeout=1200000 experiments/pi/studio-intent.ts`。每条使用新会话，按[固定的 18 组输入](pi/studio-intent.ts)正反各跑一次。只自动确认属性和前后值都准确的明确指令，核对另一属性、撤销和已保存工程。其余提议一律拒绝。
2. 将首行打印的目录传给 `node experiments/pi/intent-results.mjs "$evidence" --current`。核对工具清单、起始读数、最近手调属性、原始调用和派发、回执与下一次模型请求。两轮首个请求只忽略随机临时目录差异。按返回记录逐条检查文字答复。Host 6 的缺项追问直接由 Core 处理。这些回合不得有模型请求、派发或写入。单独统计模型自主追问。确认卡片、拒绝、参数错误、无操作均不能代替澄清。
3. 另跑 `TAICHU_INTENT_HANDOFF=1 node --test --test-timeout=260000 experiments/pi/studio-intent.ts`。同一会话连续交接三次，分别在确认前和工具回执送达后插入手调，核对旧请求失效、下一次起点和撤销。不并入上述 36 次。

### Host 6 的连续对话与改口

用上面的正式构建。不要设置 TAICHU_INTENT_ARM。运行下列两次桌面验证，分别用首行证据目录作为 dialogue 和 change。

```sh
TAICHU_INTENT_DIALOGUE=1 node --test --test-timeout=850000 experiments/pi/studio-intent.ts
node experiments/pi/intent-results.mjs "$dialogue" --current --dialogue
TAICHU_INTENT_CHANGE=1 node --test --test-timeout=650000 experiments/pi/studio-intent.ts
node experiments/pi/intent-results.mjs "$change" --change
```

1. 复用 12 组连续对话，分别核对补充缺项、改口、取消、切镜再返回、手调后调回原值。发给模型的完整要求必须符合最新指令，不能包含已丢弃的原话或旧消息。按每次调用核对属性、方式、数值和执行后回读。
2. 新增 7 组改口与中断场景。起点为 8 秒、80%。「再减 1」后改口「把时长改成 3 秒」只接受 set 3 和 3 秒读数。另测增减反转、设置转相对调整、新命令仍需澄清、先查询、显式改口和丢弃旧幅度。短答只补缺项，撤销恢复起点。按实际请求和界面判定，实验运行成功本身不代表模型正确。

**Host 6 实测记录**　正式构建使用本机 Qwen3-4B-Instruct-2507-4bit。原 36 条中，16 次调整均按指定方式应用并撤销，14 次目标或幅度不清由 Core 直接追问，4 次查询读数正确，2 次不支持的指令未执行。第一次复跑时有两次联合查询漏读。在只读工具说明中列出本轮可读属性与单位后，重新执行完整样例。12 组连续对话和 7 组改口与中断场景均符合预期。另用受控模型故意把 set 3 返回成 subtract 3，Core 在预览前拒绝。结果仅适用于所测中文表达和模型。

**Host 5 首轮记录**　在 31a6b29 上，明确给出目标或指代最近手调属性且给定幅度的 16 次均正确。只说「再少一点」且有最近手调线索时，4 次均选对属性与方向，幅度由模型猜测。没有手调线索且目标不明时，10 次中仅 2 次主动澄清，7 次错误提议被拒，另 1 次因 0.5 秒不能对应 25 fps 下的整帧被拦截。只问时长的 2 次读数正确，要求同时报告两项的 2 次都未调用读取工具。要求调整亮度的 2 次都说明了能力限制。实验通过表示证据与副作用检查通过。模型理解与回答质量按各组分别判断，不能外推到其他模型或作品。

### 提示词与框架约束的隔离对照

这是 Host 5 的历史对照。请在项目外展开提交 `073a0d2`，使用该版本的源码、实验入口和锁定依赖重新构建。不要将历史拦截器注入已启用正式规则的新宿主。复用上面的模型与 [测试输入](pi/studio-intent.ts)。[构建脚本](pi/intent-variant.ts)仅在临时目录复制 dist，给同一选区的存续期分配标识并重新打包工作台。[实验策略](pi/intent-policy.mjs)不读取测试预期。两组都由真实模型选择和请求工具，沿用原来的用户确认、回读与撤销。

- A 组 `prompt` 只替换系统提示词。B 组 `guard` 使用原提示词。在模型请求预览时，B 根据当前可用属性、最近手调、单位、方向和数值复核请求。匹配失败时返回 CLARIFY，记录 clarify 事件，显示框架追问，不派发修改。区分模型自主提问和框架提问。
- 两组均仅在追问后为同一选区的下一条短答附上待补充的用户原话，最多两段。只在内存中保留一条待答请求。核对父消息、会话、工作区、进程代次、模型、批准版本、包代次、选区和工程修订。工具回执、助手回答和批准均不继承。只适用于本次单客户端、两个属性的中文实验。属性别称和数字识别有限。
- 单轮测试按 A、B 串行。每组仍用原 18 个场景正反各一次。连续对话另按 B、A 执行。每组 12 个新会话，共 26 条消息。8 组补充信息，1 组用户改口，3 组检查取消、切出再切回、手调再改回。使用相同的固定回答，不根据模型回答临时改写用户意图。信息补全后必须出现正确的确认卡，确认后实际读数、另一属性、撤销和磁盘内容都符合预期。文字计算或再次请求确认不算完成。
- B 组补测 `TAICHU_INTENT_RESOLVE=1` 仅改变短答处理。在已有待答请求且信息完整时，将解析出的属性、方式和数值组合成一句要求送给模型，同时保留用户原话。模型仍需自己请求工具。只复跑连续对话，单独报告，不计入 36 条原始对照。

在仓库根目录串行执行。每次用首行打印的目录复核。单轮核验可加 `--against=原版证据目录`，比较原始测试、读数和模型首个请求。两组均忽略随机临时目录，A 另排除系统提示词正文。用对应的参数核验连续对话。

```sh
TAICHU_INTENT_ARM=prompt node --test --test-timeout=1200000 experiments/pi/studio-intent.ts
TAICHU_INTENT_ARM=guard node --test --test-timeout=1200000 experiments/pi/studio-intent.ts
node experiments/pi/intent-results.mjs "$prompt"
node experiments/pi/intent-results.mjs "$guard" --guard
TAICHU_INTENT_DIALOGUE=1 TAICHU_INTENT_ARM=guard node --test --test-timeout=1200000 experiments/pi/studio-intent.ts
TAICHU_INTENT_DIALOGUE=1 TAICHU_INTENT_ARM=prompt node --test --test-timeout=1200000 experiments/pi/studio-intent.ts
TAICHU_INTENT_RESOLVE=1 TAICHU_INTENT_DIALOGUE=1 TAICHU_INTENT_ARM=guard node --test --test-timeout=1200000 experiments/pi/studio-intent.ts
node experiments/pi/intent-results.mjs "$guard_dialog" --dialogue --guard
node experiments/pi/intent-results.mjs "$prompt_dialog" --dialogue
node experiments/pi/intent-results.mjs "$resolved_dialog" --dialogue --guard --resolve
```

**隔离实测记录**　在 8396a66 的桌面构建上，A 的 16 次明确修改完成 7 次，其余 9 次仅文字确认。10 次目标不明时有 9 次中性追问，1 次先假定时长再求证。B 完成 16 次明确修改。10 次目标不明时模型自行追问 2 次，框架拦截并追问 8 次。只读查询 A 答对 4/4，B 答对 2/4。A、B 均未将缺失目标或幅度的指令送到确认卡。

8 组补充原请求的对话中，A 完成 0 组，B 完成 6 组，B 补全要求后完成 8 组。另 1 组中途改口，三次均未完成。B 补测时模型仍将「设为 3 秒」解释为「减少 3 秒」，被拦截。三种中断各组均未续用旧请求。原始 A、B 与 B 补测分别保留，补测属于观察问题后的探索。首个临时构建曾遇到路径别名问题，首次 B 运行因拦截器误读工具声明而中止。修正后完整重跑，未将故障批次混入统计。这里只评估这一版提示词、这两个属性和所测样例，未修改正式应用。

## 工作区端到端性能对照

先在临时目录展开基准提交并链接同一份 node_modules。两边分别运行 npm run build。在工程根目录运行 `node experiments/engineering/performance.mjs /绝对路径/基准 . 4`。需要 macOS、Node 24、Electron 和图形会话。指定本机 Pi 1.10.0 的 TAICHU_PI_DIR 时也测聊天。驱动只使用临时工作区、合成消息和本机固定回包，不测模型推理速度。

默认四轮交替版本顺序。每轮分别使用空历史和 1200 个会话，每个会话一轮 2000 字答复。独立计时 Core 打开、保存、CLI 查询与调用、桌面连接、键入和可选的固定回复对话。两边都应使用空能力清单。核对回执、磁盘记录和原历史。首行是临时目录，成功退出后检查 samples.json、中位数和第 95 百分位。

## VideoPack · M1

依赖旧「导演消息」输入框、导演侧栏或旧窗口尺寸的页面实验使用 `156e4ba` 的隔离构建复跑。当前统一输入、制作记录和候选播放走查见[Host 9 复跑](#host-9-统一导演委托复跑)。

在仓库根目录运行以下独立对照。使用 Node 24、已安装的锁定依赖、macOS 图形会话与 Python 3，媒体实验需要 FFmpeg 和 ffprobe。首行打印项目外的临时目录。每次保存输入版本、日志和失败现场。正式工程不得引用实验代码。

| 命令 | 检查内容 |
|---|---|
| `node experiments/videopack/storage.mjs` | 相同的 6、60、600 镜样本。整份 JSON、分块与 SQLite 修改单镜，比较打开、提交、文件数和内存。模拟提交前退出，新进程拒绝旧版本 |
| `node experiments/videopack/playback.mjs` | Electron 用同一条 25 fps 基线做 12 次跳转，比较原生播放、Canvas、WebGL 纹理上传与 WebCodecs 解码。先用 ffprobe 取得帧边界。若出现 decodeError，该组无效 |
| `bash experiments/run.sh media` | 独立检查裁切、音轨和首末帧。准确结果应覆盖第 50–174 帧，静音对照必须被区分 |
| `node experiments/videopack/speech.mjs` | 用已有中文系统语音，对照 3 档语速与 4 句对白。测量波形有效范围和时长，保留超长反例 |
| `python3 experiments/videopack/rough.py 素材绝对目录` | 以自有竖版 01.png 至 06.png 作独立粗剪。替换中间 150 帧并撤销。核对所有帧及源文件 |
| `node experiments/videopack/layout.mjs 素材绝对目录` | 相同六镜、三种布局，3 档宽度。依赖 Chrome，可用 CHROME 指定。打开临时 index.html 可用方向键或底栏切换 |
| `node experiments/videopack/replay.mjs` | 本机回环对端丢弃回执，比较盲重试、按号查询和暂停。控制早到、迟到和过期版本 |

### 本机视频生成对照

仅用可向已审核本机进程提交的素材。新版 [ComfyUI 路由](https://docs.comfy.org/development/comfyui-server/comms_routes)和[官方 Wan 工作流](https://docs.comfy.org/tutorials/video/wan/wan2_2)是接入依据。将 [Wan2.2 TI2V 5B](https://huggingface.co/Comfy-Org/Wan-2.2) 的三个权重放入项目外的 ComfyUI 模型目录。可用 `python3 experiments/videopack/wan-weights.py 模型目录` 下载并核对固定版本约 23 GB 的文件。只在本机隔离环境测试，关闭第三方节点和付费接口。

1. 配置 TAICHU_COMFY_PORT 为本机服务端口。先运行 `node experiments/videopack/wan.mjs 素材绝对目录 02 io` 检查上传、缩放、保存和回读。此模式不执行推理。
2. `node experiments/videopack/wan.mjs 素材绝对目录 02 i2v 288 49 20 2807` 生成参考帧条件的样片。依次替换镜号或改用 t2v。固定其余参数，比较画面、动作、时间、错误和可用时长。只有查到原任务结果并独立解码才能计为生成完成。
3. 传入的整数依次为宽度、帧数、采样步数和随机种子。使用独立临时输入输出目录保留工作流及原始结果。断线后先按 request.json 中的任务号查历史，避免重复提交。

### 首个剪辑工程

先运行 `npm run build`。以下入口使用正式 Core 和临时用户目录，需要 macOS、FFmpeg、Node 24.15+、中文系统语音。准备 01.png 至 06.png 六张自有参考帧，依次放在项目外的 `$source/stills`。

1. 运行 `python3 experiments/videopack/score.py "$source/score"` 生成原创环境音、时钟音效和配乐。依赖 NumPy，目标目录中不能已有同名文件。
2. 运行 `node experiments/videopack/drama.mjs "$new" "$source" "$destination.mp4"` 建立独立短剧工程并导出 30 秒有声分镜。使用空的绝对目录和未占用的目标文件名。脚本通过 [control.mjs](videopack/control.mjs) 走公开客户端。
3. 运行 `node experiments/videopack/walk.mjs "$new"`。用独立副本核对真实窗口的镜头定位、音视频回放、保存、撤销与三档尺寸。画面和声音仍需创作者评审。

### 正式工程复核

以下入口先执行 `npm run build`，仅在新建或已关闭的样例副本中复跑。运行目录、模型和输出都在仓库外。试片脚本不改变当前采用版本。

1. 在前述 `drama.mjs` 命令前设置 `TAICHU_TTS_DIR` 可将示例切换到本机 Qwen3-TTS。运行 `node experiments/videopack/light.mjs "$new"` 为《留灯》草片补充分镜导演提示。只用一次。
2. `node experiments/videopack/takes.mjs "$new" "$results" 2 448 49 20 2807 shot` 通过正式 Core 生成一个候选。后六项依次为首集的一基镜号（可用逗号分隔）、宽度、帧数（0 跟随镜长）、步数、种子和参考方式（shot / cast / location / none）。输出任务记录和 MP4，核对独立摘要和原稿。此命令会实际占用本机算力。设置 `TAICHU_COMFY_PORT` 指向禁用自定义节点的离线服务。
3. E4 直接对照只改实验入口 `wan.mjs` 的变量。`TAICHU_WAN_DECODE=full` 取消分块解码。`TAICHU_WAN_SHIFT` 改变采样偏移。`TAICHU_WAN_ENGLISH=0` 切换到第二镜中文提示。依次固定其余条件。用 `python3 experiments/videopack/audit.py rushes 路径1.mp4 路径2.mp4` 查看逐帧亮度变化。是否合用要回看画面。
4. `node experiments/videopack/edits.mjs "$new"` 复制《留灯》工程，分别编辑对白、配乐、字幕颜色、服装与顺序。比较保存前后的字段、镜头标识、任务和原件，再撤销。E8 的视频重做由正式生成和采纳单独验证。
5. `node experiments/videopack/finish.mjs "$new" "$results" 样片 rough` 渲染有字、无字两份草片和 SRT。移除 rough 生成成片。输出目录中不能存在同名文件。
6. `python3 experiments/videopack/audit.py film "$new" "$results/样片.mp4" "$results/样片.srt" "$results/样片-无字.mp4"` 使用 Python 3.10+、NumPy、ffprobe 和 FFmpeg。独立读取第一集工程、核对 25 fps 各帧时间、竖版素材和剪辑的画面、48 kHz 干声相关峰、SRT 与两版字幕区。该入口检验本样例，未覆盖任意横竖比、特效或第三方工程。

### 播放、Agent 和权限

- 加上 `TAICHU_VIDEO_LOOPS=3` 运行 walk.mjs。观察 Electron 中真实工程的完整播放、解码帧、掉帧、10 次展示帧定位和离开播放器后的进程工作集。该读数不等于独显显存，也不能证明长期没有内存泄漏。保持同一播放和后台负载时，用 TAICHU_VIDEO_BACKEND 分别选择 full（默认）、decode（关闭硬解）、composite（仅用 CPU 合成）、software（关闭 GPU）。验证正式启动开关时只设 TAICHU_CPU_COMPOSITING=1。
- 设定 `TAICHU_PI_DIR` 后运行 `node experiments/videopack/agent.mjs 已关闭的短剧工程`。隔离副本只用受控回环回复，通过真实 Pi 进程检查工具声明、派发标识、下一轮模型请求与 CLI 回执。另用独立 stdio 客户端验证 MCP 授权和撤权，不改常用配置。加 `--model` 时要求已有 `TAICHU_PI_PORT` 直连的本机模型。此时工具选择由模型决定，核对 report.json 中的实际调用。两种模式分别记录。

### 整机复测与反例

| 入口 | 条件与断言 |
|---|---|
| `node experiments/videopack/scale.mjs "$closed"` | 6、60、600 镜实际保存、重启、冲突和撤销。可选传入关闭的工程，副本含视频时再检查未知库版本拒绝写入、恢复和摘要。含文字候选时另测损坏结果隔离 |
| `node experiments/videopack/timeout.mjs` | 故意不回执，等待正式的 45 秒传输时限，再关闭测试端口。查看 POST 次数、未知与未提交的区别 |
| `node experiments/videopack/editor.mjs "$image" "$video" "$sound"` | Electron 在空白工程中一次导入三份媒体。视频须至少 64 个 25 fps 剪辑帧、音频至少 6.4 秒。仅自动选择测试文件，实际拆分、排序、混音和导出。核对 160 帧、SRT、原件与重开 |
| `node experiments/videopack/effort.mjs "$closed"` | 需要本机直连模型和 4、5、4、6、5、6 秒的六镜样本。按照手动、AI、AI、手动的顺序操作四份副本。只接受第 1、4 镜变成 5 秒，其余文档与所有资产完全不变 |
| `node experiments/videopack/pick.mjs "$copy" 4 "$job" stretch` | 在明确选定的样例副本采纳已审核候选，核对其他镜头和音轨，撤销再重做。参数 cut、hold、stretch、loop 对应时长处理 |
| `node experiments/videopack/pick.mjs "$copy" 4 speech voice '新台词' '表演提示'` | 只改选定对白，实际合成并采纳新录音，核对未触碰的镜头与原任务。可在最后指定已安装的声音，仅限单一镜头引用的角色 |
| `node experiments/videopack/segments.mjs "$closed"` | 对关闭的试剪副本调用已编译的渲染器，保留中间段和 FFmpeg 调用记录。只查渲染，不验证宿主授权。加 --clean 去掉烧录字幕 |
| `"$video/venv/bin/python" -I experiments/videopack/attention.py "$video/ComfyUI" sdpa 448 800 73 1` | 本机 MPS、受信 ComfyUI 和 PyTorch。分别替换 sdpa、quad、split。独立 CPU 参考检查，记录本层耗时与保留分配。另用同图、同种子整段对照决定服务配置 |

运行 `node experiments/videopack/story.mjs` 在空工程内填写一句《一滴》梗概，调用本机直连 Pi。检查候选完成前后没有自动改稿，采纳四镜后正文包含原动作和台词，再撤销回空稿。另检查结尾是否多写了对白。这里的文字试验独立于三维成片的导演稿。

另用 `node experiments/videopack/refine.mjs "$closed"` 检查真实本机模型对指定范围、单句对白、只读服装核对和含糊要求的处理。选择《留灯》的六镜副本，要求镜长为 4、5、4、6、5、6 秒。只有候选完全符合独立预期才在临时副本应用并撤销。检查 checks.json 的内容与实际采纳字段，不能仅看退出码。

### 第二个故事《一滴》

用外部 3D 镜头进入正式工程，独立检查竖版视频、原声与配音的时序。原始片不经过 Wan。使用 Blender 5.4、Python 3.10+、NumPy、FFmpeg 和空的项目外目录。渲染器在 CPU 上运行。将 frames、source、new、results 分别设为帧、素材、工程和输出目录。

1. `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -t 3 --python-exit-code 1 -P experiments/videopack/sprout.py -- "$frames" 1-450 720 9`。用单个 3D 场景生成 4 个机位。可先用独立目录试渲染 1,156,231,247,385,447 帧。已存在的同名帧会跳过。
2. `python3 experiments/videopack/dew.py "$source"` 生成风声、原创配乐和同步音效。渲染结束后执行 `python3 experiments/videopack/dew.py "$source" "$frames"` 编码四段有声视频。每段额外保留 8 帧片头。
3. `node experiments/videopack/drop.mjs "$new" "$source"` 导入并裁去片头，生成配音和草片。需要先做声音时可先加 voice 参数，仅编排文字与声音。待视频就绪后去掉 voice，再执行同一命令。可用 pick.mjs 重配超时对白。TAICHU_TTS_DIR 决定是否使用 Qwen3-TTS。
4. 用 finish.mjs 和 audit.py 核对。若有跨镜提示，先确认听感，再给 finish.mjs 的最后一个参数传 reviewed。脚本不会消除超出片尾、字幕重叠等阻断错误。

### 对话导演台与候选制作

在项目根目录构建，按 README 配置本机直连 Pi。所有入口写独立临时目录，首行给出位置。Electron 使用单独的 HOME，自动确认只针对本机实验。需要 Node 24、项目依赖、FFmpeg 和 ffprobe。不要提交私人原文或配置远程服务。

- `node experiments/videopack/decide.mjs` 比较相同工具和输入下的提示差异，只核对原生选择。
- `node experiments/videopack/production.mjs edit "$断雨目录"` 在副本请求第 8 段配乐减半，核对候选、采用、撤销、重做和重启。再用 `python3 experiments/videopack/mix-check.py "$输出目录/cut"` 核对音频和画面。需要 NumPy。给 production.mjs 命令追加 `--record` 可保存测试窗口操作录屏。
- `node experiments/videopack/interrupt.mjs "$断雨目录"` 在独立副本用公共客户端测试命令去重、取消、暂停、重开、复用草片、拒绝及手工锁镜后的旧请求。
- `node experiments/videopack/recordings.mjs "$三镜工程"` 用第三镜为 75 帧、已有短旁白的工程。分别更换为长短两句，核对录音实长、模型剪辑决定、拒绝候选与原版保护。
- `node experiments/videopack/production.mjs local - '拍三镜剪纸短剧，红帆船出海，飞鸟掠过，黄昏归航。最后一句旁白“到岸啦。”'`。改为 wan 前要启动本机 ComfyUI 并配置 TAICHU_COMFY_PORT。生成时间较长。两者分开评价。
- `node experiments/videopack/production.mjs book "$原文" '按原文分两集，每集两个镜头，每镜3秒，剪纸动画。保留倒叙和换装，按原文标记发声者。最后一句旁白“我就知道。”'`。分章以独立行“第一章”等为界。
- `node experiments/videopack/production.mjs assets "$四段视频目录" '按导入顺序剪辑这四段已有视频，每段去掉开头8帧，保留其余画面和原声。不生成新镜头。'` 使用四段各 100 帧的 25 fps 有声 MP4。
- `observe.mjs` 仅在上述临时副本记录工具目录、请求摘要与下一请求中的回执标识。与 trace.jsonl 对照。脚本退出码不能证明作品质量。
- `node experiments/videopack/services.mjs` 在隔离窗口用受控本机模型与媒体服务验证费用门槛、首帧、视频、视听载荷、更新及移除后的媒体保留。只验证协议。

### 跨页、视听和局部返工

在项目根目录构建后，使用本机直连 Pi 和上文的隔离环境。正式模型目录见 [VideoPack](../docs/VideoPack-M1.md#本机视听审片)。每条命令使用独立临时目录。只使用已授权作品副本。下列 Electron 入口会在该进程内模拟批准本机委托或采用候选。不要配置外部端点。多个窗口测试串行运行。

- `node experiments/videopack/pages.mjs "$小小航程工程" pages` 核对三个窗口宽度、六页对话、目标与草稿，以及剧名、风格、景别、分析、合成和冷重开。layout 仅测布局。
- `node experiments/videopack/production.mjs boards "$首帧目录" "$简报"` 用本机 Wan 生成，图片按文件名顺序导入。需先启动离线服务并设置 TAICHU_COMFY_PORT。
- `node experiments/videopack/production.mjs book "$原文" "$要求" --foley` 用三章《雾里的信》核对两集、红蓝换装、拆信和挥手及独立拟音。可加 --observe 复核视听。用 `node experiments/videopack/shot-restore.mjs "$两集工程"` 测局部恢复。
- `node experiments/videopack/pages.mjs "$旧小说工程" novel "$审片委托"` 对旧第二集漏动作做一次返工。whale 用《归潮》重复录音副本。check 只审片。三种模式均要求安装本机视听模型。
- `node experiments/videopack/production.mjs assembly "$输入目录" "$要求"` 使用 01 至 04 的 MP4 文件，分别为 120、120、121、121 帧和一份 27 帧 AIFF。各去 8 帧，第五份录音从第一镜第 92 帧开始，字幕为“到岸啦。”。用 `python3 experiments/videopack/assembly-check.py "$输入目录" "$输出目录"` 比对原件、逐帧画面、音频、字幕和剪点。依赖 NumPy。
- `node experiments/videopack/remix.mjs "$小小航程工程"` 对照仅改配乐后的完整渲染和画面复用。另改烧录字幕检查失效。
- `node experiments/videopack/extend.mjs "$归潮工程"` 提交一次本机第二镜尾帧续拍并保留原版。完成后用 `node experiments/videopack/pages.mjs "$续拍工程" finish "$调色要求"` 核对续接、采用、冷蓝调色和另存。
- `node experiments/videopack/observe-cut.mjs "$成片" "$候选JSON" 2` 单独核对第二集的本机审片。用 `node experiments/videopack/blocking.mjs "$候选JSON"` 隔离复核双人动作归属。
- 使用审片环境的 python 运行 `vision.py 成片 起始帧 帧数 目标动作` 比较盲读与提供目标的画面证据。运行 `hearing.py 成片 每段秒数` 比较同段混音的识别结果。后者单独需要 mlx-whisper 0.4.3 和 review/whisper-small-mlx 权重。正式工程不依赖 Whisper。

### 导演自主制作与回读对照

先执行 `npm run build`。按上文准备本机 Pi、MLX、FFmpeg、系统语音和离线审片环境。设定 TAICHU_REVIEW_DIR 为审片目录的绝对路径，TAICHU_PI_PORT 指向仅本机的 MLX。下文 python 使用审片环境，需有 NumPy、Pillow。每个入口首行打印独立目录。只在自造输入及副本上运行，单个桌面窗口串行执行。不要配置第三方服务。不要向这些原型提供用户资料。

1. `python policy.py` 在 videopack 目录运行。用同一模型和 18 组预置事件比较固定流程、提前规划、逐步选择、选择后拦截。加 `--scoped` 测先限制可行动作。只做决策回放，不执行媒体动作。按首选动作打分，区分保守停下和危险操作。
2. 从项目根目录运行 `node experiments/videopack/review-fixtures.mjs` 制作六个隔离的动作反例与对照。对其输出目录运行 `python experiments/videopack/sight.py "$样片目录"`。比较同三帧的盲问与带目标提问，再按运动峰值补两帧。按首字评分并复读全文，遮挡须答未知。
3. 用 `node experiments/videopack/production.mjs local - --study` 从空工程测试固定原创简报《迟到的合照》。仅此自造故事实验记录完整本机请求。单加 --positive 改成肯定式末句，也可同时加 --source 导入相同故事原文。去掉 --positive，保留 --source，依次叠加 --guided（约束提示）、--keyed（具名分镜适配）、--scoped（只看本镜演员）、--resolve-pair（用两位出镜人展开“两人”）、--vocabulary（限制别名与站姿）。这些是实验层干预，不属于正式模型能力。失败输出要保留。全选时运行以下命令，加 --holdout 改为新的《最后一班渡船》。

```sh
v=experiments/videopack
node "$v/production.mjs" local - --study --source --guided --keyed --scoped --resolve-pair --vocabulary
node "$v/production.mjs" local - --study --source --guided --keyed --scoped --resolve-pair --vocabulary --holdout
```

4. 对《合照》成功运行目录 A 执行 `node "$v/study-edit.mjs" "$A/cut"` 得到 B。用 `python -B "$v/study-check.py" "$A" "$B"` 验证原生回执、字幕、像素、混音和解码。用 `python -B "$v/study-faults.py" "$A" "$B"` 在解码数据副本注入错剪、停帧、字幕缺失、静音和重复录音。另用 `node "$v/recordings.mjs" "$A/cut" --six` 比较两句实测录音，检查拒绝与超时长停止。
5. 用 `node "$v/prop-repair.mjs" "$A/cut"` 测首镜道具替换，输出 C。对《渡船》输出 D，运行 `node "$v/prop-repair.mjs" "$D/cut" --boat`，再加 --target 比较要求当前状态或目标值的效果。只允许一镜一个属性，未变则停止。生成片段由手动指定范围的实验驱动导入副本。检查模型的字段选择及原始理由。
6. `python -B "$v/repair-check.py" "$A" "$C" 1` 逐帧检查修正版。换为《渡船》原版、修正版与镜号 4，先测完整重渲，再加 --splice 测关键帧对齐的拼接。只有前后段、目标镜、音轨、字幕和时间戳都符合预期才接受。此处限两次初始自动重试均未改变输出且每镜 125 帧的样本。另用 vision.py 复读返工镜头。首个失败与后续复跑分开记录。

### 正式导演记忆、审片和单镜返工

在项目根目录执行 `npm run build`。需要本机直连 Pi、系统语音、FFmpeg、ffprobe 和本机视听审片模型。隔离测试要把 `TAICHU_REVIEW_DIR` 指向已有审片目录的绝对路径。仅使用有权操作的副本，关闭外部服务。脚本仅在测试窗口模拟批准、采用、撤销、重做和冷启动。

1. [正式桌面入口](videopack/production.mjs)使用以下六镜简报。--release 跳过请求代理和 RPC 注入，使用真实模型和正式任务。首行是独立临时目录，文件包含原始简报、版本、任务、成片、字幕及两页读数截图。发生有效重做时另存 before.mp4。

```sh
node experiments/videopack/production.mjs local - '请自动制作有配乐、拟音和字幕的剪纸动画短剧《风停以后》。一集，6个镜头，每镜5秒。雨后的草地上，穿金色外套、扎着头发的林青独自捧着一封没有寄出的信。她在草地上来回踱步，终于停下，拆开信封，展开信纸，默读自己当年的愿望。风停了，她仍拿着展开的信纸，抬起头笑了。全片只有林青一个人。全片配音仅一句，最后一句台词“我还是想去看极光。”' --release
```

2. [旧片反例](videopack/recheck.mjs)用 `node experiments/videopack/recheck.mjs "$最后一班渡船初版工程"` 操作副本。要求第 4 镜白衣人在岸上、原分镜要求在船上。只授权第 4 镜，检查采用前后完整文档、生成次数、两版媒体和复审。
3. 分别运行 `"$TAICHU_REVIEW_DIR/env/bin/python" -B experiments/videopack/director-audit.py "$输出目录"`。独立读取 SQLite、FFmpeg 解码帧、音频和字幕。若有返工，要求所有镜外帧与原版一致。仅用成片存在或脚本正常结束不能证明叙事、表情和画面质量。
4. 若需将界面操作与业务执行分开检查，把上面的同一份简报写入临时文本。运行 `node experiments/videopack/recheck.mjs --brief "$简报"`，用编译后的公开客户端从空目录执行同一委托。再用 `node experiments/videopack/pages.mjs "$输出目录/cut" memory`，在禁用模型的隔离桌面重开副本，核对六镜场记、审片和定位。此场景检查《风停以后》的固定人物、造型和道具状态。

### 导演判断的模型与机制对照

在项目根运行，用上节《风停以后》交付目录作为 ARCHIVE，需有「核验」下的 candidate.json、story3/candidate.json 和 recheck3/candidate.json。仅使用自造场景与批准的作品副本。固定模型和标签，不写生产项目。需要项目依赖、FFmpeg、本机审片与文字环境。沿用上文 MLX 直连服务，以 Qwen3-4B-Instruct-2507-4bit、温度 0 启动。用 TAICHU_PI_PORT 指定端口。脚本读取当前工作区的正式实现，复测前应记录版本。

```sh
export AI="$HOME/.taichu/local-ai" TAICHU_REVIEW_DIR="$HOME/.taichu/video-local/review"
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
R=$(mktemp -d /tmp/judgement.XXXXXX)
J=experiments/videopack/judgement
PY="$TAICHU_REVIEW_DIR/env/bin/python"
node "$J/shots.mjs" "$R/shots"
node "$J/shots.mjs" "$R/challenge" --challenge
"$PY" "$J/replay.py" "$R" "$ARCHIVE" vl
"$PY" "$J/replay.py" "$R" "$ARCHIVE" vl --challenge
"$AI/python/bin/python" "$J/replay.py" "$R" "$ARCHIVE" 4b
"$AI/python/bin/python" "$J/replay.py" "$R" "$ARCHIVE" small
"$PY" "$J/blind.py" "$R"
node "$J/repair.mjs" "$R"
node "$J/intent.mjs" "$R"
node "$J/intent.mjs" "$R" --compact
"$PY" "$J/score.py" "$R"
```

shots 用正式 observeCut 对六组满足、反例与遮挡取证，challenge 把同一块遮挡改成渐变。replay 只重放文字裁决的首字，核对 VL 原提示与正式回执是否吻合。blind 直接看原 JPEG。repair 调正式 proposeScene 和绘制函数，按单镜重放，不提交制作或采纳。intent 只读要求，score 对同一批提案加目标约束，另计无法修复、错误改动和拒绝。要复查回答原文与实际取帧。动作合法、观察正确、改动有效须分开评估。原始样本中的灰幕阈值属于反例，不能用于正式放行。

### 逐镜验收前后对照

沿用「导演判断的模型与机制对照」的本机依赖，另准备上次保存的原始读数 REF 和历史作品 ARCHIVE。历史对照保留上次的 18 条控制片、6 条渐变遮挡、9 条作品记录以及 18 份单镜决策。保持相同 MP4、分镜、镜序、帧号和标注。不要用重绘片段替换输入。

1. 在改造前后分别用 [compare.mjs](videopack/judgement/compare.mjs) 重新解码，首轮输出 before，改造后输出 current。脚本比对输入摘要、帧号及 JPEG 字节。没有旧构建时可用 REF 下的 shots 和 challenge 作为 before，须标记为归档而非复跑。
2. 用 [repair.mjs](videopack/judgement/repair.mjs) 在新结果上复跑提案与取帧。旧提案用归档。用 [result.mjs](videopack/judgement/result.mjs) 对比二者，并将同一批旧提案交给新条件复核。历史观察只重放文本，不把原模型的结论当成新判据。自动拆分与手工指定目标分别列在 historic 的 auto 与 manual 中。

```sh
J=experiments/videopack/judgement
R=$(mktemp -d /tmp/goal-check.XXXXXX)
# 改造前运行，或将已有归档复制到 "$R/before"。
node "$J/compare.mjs" "$REF" "$R/before"
# 在当前版本运行以下步骤。
node "$J/compare.mjs" "$REF" "$R/current"
cp "$REF/shots/truth.json" "$R/current/shots/"
node "$J/repair.mjs" "$R/current"
node "$J/result.mjs" "$R" "$REF" "$ARCHIVE"
```

3. 正式新作另走上节的 Electron --release，原始简报为「拍一部有配乐、拟音和字幕的剪纸短剧《第一位听众》。一集，6个镜头，每镜5秒。清晨的草地上，穿红衣的短发女孩乔安捧着一本书练习讲故事。乔安独自抱着书走了几步，停了下来，担心根本没人愿意听。远处出现穿蓝衣的长发女孩苏晴，苏晴向乔安挥手。乔安看见了她，抱着书微笑，决定重新开始。全片配音仅一句，最后一句台词“那我就从第一页开始。”」。使用 `"$PY" -B experiments/videopack/director-audit.py "$输出目录" --listener` 和 `node experiments/videopack/pages.mjs "$输出目录/cut" criteria` 复查媒体与标准的保存重开。窗口测试需串行。旧片仍用 recheck.mjs 的第四镜对照。

### 同一影片的 4B 与 8B 视觉对照

沿用上两节的 REF、ARCHIVE、Pi 和离线环境。按[本机审片说明](../docs/VideoPack-M1.md#本机视听审片)准备两个独立审片根目录 REVIEW4、REVIEW8，各自只放对应视觉模型，复用相同的 Python 环境和语音模型。E 指向本次交付的「实测记录」。LOST 是 story3 最后一次审片对应的 MP4。下文用正式窗口在空工程制作一次，之后始终审查同一个工程的副本。只复核已存结果时，复制 E 到临时目录 R，设 D4="$R/4B"、D8="$R/8B"。运行代码块最后一条计分命令，无需模型。

```sh
J=experiments/videopack/judgement
R=$(mktemp -d /tmp/vision.XXXXXX)
export TAICHU_REVIEW_DIR="$REVIEW4"
node experiments/videopack/production.mjs local - "$(cat "$E/brief")" --release > "$R/story.log"
CUT="$(head -1 "$R/story.log")/cut"
for size in 4 8; do
  if [ "$size" = 4 ]; then group=base; export TAICHU_REVIEW_DIR="$REVIEW4"
  else group=larger; export TAICHU_REVIEW_DIR="$REVIEW8"; fi
  PY="$TAICHU_REVIEW_DIR/env/bin/python"
  node experiments/videopack/pages.mjs "$CUT" vision "$(cat "$E/ask")" > "$R/screen$size.log"
  node "$J/compare.mjs" "$REF" "$R/$group"
  cp "$REF/shots/truth.json" "$R/$group/shots/"
  "$PY" "$J/vision-read.py" "$R" "$ARCHIVE" "$LOST" "$TAICHU_REVIEW_DIR/Qwen3-VL-${size}B-Instruct-4bit"
  node "$J/repair.mjs" "$R/$group"
done
D4=$(head -1 "$R/screen4.log")
D8=$(head -1 "$R/screen8.log")
node "$J/vision-result.mjs" "$R" "$REF" "$ARCHIVE" "$D4" "$D8"
```

核对任务选中的模型、原片摘要、帧号、验收目标和逐镜证据。旧片用 [vision-read.py](videopack/judgement/vision-read.py) 重读九组图像，再用相同规则分别对单项目标和自动目标计分。控制片走完整审片，返工只重放提案与绘制，检查补丁和解码像素。正式窗口另查实际返工、采用与重开。

补充复测时新建 "$R/reverse"。令 WEIGHTS 指向对应权重目录。先 8B 后 4B 分别执行 `"$PY" "$J/vision-read.py" "$R/reverse" "$D8/审片.json" "$D8/film.mp4" "${WEIGHTS}"`，按 3、2、1 镜重读，不含分镜目标。另跑 blind.py 对比固定选项的首字，4B 用 "$R/base"，8B 用 "$R/larger" 并加 --8b。选项首字与说明可能冲突，单列结果。

### 制作清单与审片意见

复用上节直连配置、FFmpeg 和 Electron。先构建，解压《逆着人流》原始六镜工程到临时目录 WORK。运行 `node experiments/videopack/pages.mjs "$WORK/cut" workflow`。首次读取输出目录，窗口仅对独立副本模拟本机授权和采用。核对改稿前后镜头、指定角色、其他镜头和音轨引用、窄窗、按帧意见和重开。新片另用 FFmpeg 抽帧核对，不能从场记推断动作已经正确。完成后清理本次产生的临时目录。

同一份六镜工程还可运行 `node experiments/videopack/workflow-long.mjs "$WORK/cut"`。需要本机视听模型和系统语音。脚本在独立副本拆成九镜，去掉第九镜的录音关联，再委托补制。检查两批观察、全片帧号、末句转写、第五镜动作归属以及采用、撤销、重做后成片归属。核对后删除脚本输出的临时目录。

1. 同一份输入运行 `node experiments/videopack/workflow-edit.mjs "$WORK/cut"`，核对真实 Pi 在一次委托中改两个指定镜名，采用后对照完整文档，再撤销。
2. 运行 `node experiments/videopack/pages.mjs "$WORK/cut" library-flow`，关闭模型，在测试副本预置一份场记，独立恢复角色设定、编辑集末状态、反序选两项素材追加，重开核对。原工程和本机素材保持不变。

### Video 产品完整性核对

运行 `npm run build` 后，执行 `node experiments/videopack/product.mjs`。需 FFmpeg、ffprobe 和本机工程依赖。入口新建隔离工作区，关闭 Pi 和视频服务，从空库建立角色、场地和逐镜样张。核对采用前后、开场黑帧和入点、开关声的采样位置、三镜成片尺寸预览、跨集换版、独立导出与冷启动。选片与自报用时均为测试输入，不计作创作者实测。首行是临时目录，取证后清理。实际对话、审片与手工操作另走上节的三个入口。

在同一构建下，以下入口按验证对象复跑。不要把脚本模拟选片的用时混入正式创作者数据。

1. **样张与记录**。用上一步输出根目录作为 R，运行 `node experiments/videopack/pages.mjs "$R/cut" assessment`。核对双样张、退回限制、同帧切换、选片分组、状态和重开。
2. **分集与范围**。运行 `node experiments/videopack/product-story.mjs`。固定结构化回复验证三章两别名、续卷和 200 段上限。另查第 120 镜、角色换装、实际生成请求中的单张参考与停帧提示。没有连接生成服务。
3. **真实简报**。按上文配置本机直连 Pi 和文字模型，运行 `node experiments/videopack/product-brief.mjs`。保存一句话，生成 750 帧分镜提案，冷启动后只申请修改最后一镜。
4. **四段入剪**。运行 `node experiments/videopack/product-cut.mjs`。设 X 为输出首行目录。再用含 NumPy 的 Python 运行 `python3 -B experiments/videopack/assembly-check.py "$X/raw" "$X"`，用源文件和解码采样核对结果。测试音频为合成信号，不代表表演质量。
5. **观察重放**。运行 `node experiments/videopack/product-review.mjs "$E"`。E 是 4B 与 8B 对照的「实测记录」。只重放 8B 历史观察。新模型或新取样须另跑正式审片。
6. **回执与中断**。运行 `node experiments/videopack/services.mjs` 验证受控回环服务。用 `node experiments/videopack/interrupt.mjs "$原九段工程"` 验证《断雨》的隔离副本。另按上节跑真实两镜改稿、九镜审片、定向重制和停用模型后的手工接管。

窗口和真机推理依次运行。核对输出后只删除这些入口打印的本次隔离目录、测试进程的空白 HOME 和本轮截图。不要删除原输入、正式模型或用户工作区。

### 四项补验与空房子的回信

先构建正式桌面。沿用本机 Pi、MLX、FFmpeg、系统语音和本机视听环境。固定相同的本机文字和视觉模型，使用本机零费用路径。将 TAICHU_TTS_DIR 设为含 speech 和 Qwen3-TTS 权重的原有根目录。窗口驱动只模拟隔离工程的本机操作和确认。

1. 运行 `node experiments/videopack/return-light.mjs`。把首行目录记为 FILM。使用全新四镜故事，从空素材库拟方案，在桌面批准后制作，导出 MP4 和字幕，冷重开。保留原始运行记录后再比较修正结果。
2. 运行 `node experiments/videopack/return-audit.mjs "$FILM"`。从成片独立取亮度，重读剧本和分镜，在副本移除起因后复核，再撤销。
3. 运行 `node experiments/videopack/repair-mix.mjs "$FILM/film"`，把输出首行目录记为 MIX。只在副本将末句音量降到 8%。另加 --too-quiet 时检查一次修正仍不够的反例。两次均不改原片。
4. 运行 `node experiments/videopack/replan.mjs`。仅在测试 Core 的独立环境中隐藏语音模型，核对第二句是否完成，冷启动恢复已有语音环境后核对是否重复发起。
5. REF 指向历史「导演判断实验/原始读数」。RESULT 指向尚不存在的输出目录。运行 `node experiments/videopack/judgement/compare.mjs "$REF" "$RESULT"`，或在末尾指定原有批次名改变顺序。运行 `node experiments/videopack/verify-four.mjs "$FILM" "$MIX" "$REF" "$RESULT"`。核对原片摘要、JPEG 字节、帧号、独立标签、实际音量变化和画面差异。仅核对本轮影片与声音时可省略最后两个目录。
6. 验收后清理本次临时目录、故障副本、运行日志、截帧和测试进程。保留最终交付的影片、源码、原始样本与复跑方法。真人验收单独进行。

### Video 编辑器界面与任务复测

使用正式构建、Playwright Core、macOS 桌面和 FFmpeg。短剧工程取自已关闭的《逆着人流》六镜副本。先按上节启动本机模型，执行 `npm run build`。所有脚本均操作独立副本。保留输入工程，核验后清理打印的临时目录。

1. 用 `node experiments/videopack/ux.mjs "$WORK/cut" "$OUTPUT" after` 走查 25 种界面状态和五档窗口。OUTPUT 必须是新目录。检查 result.json 中的播放头、属性页、滚轮事件、点击与计时，以及 60 镜末镜定位。仅在旧版构建上用 before 参数采集原版，附带 ux-variants.mjs 的三种对话布局实验。
2. 用 `node experiments/videopack/ux-edit.mjs "$WORK/cut"` 复测附件、分集输入、输入法确认、零帧定位、审片版本和帧号、导出文件摘要、手工改稿、共享风格、撤销与重做。加 `--proposal` 后使用本机模型在空工程拟案，检查未采用的新增镜头不能精调。测试进程只模拟自身的系统对话框。
3. 用 `node experiments/videopack/return-light.mjs --ux` 从空库制作《海风带来的照片》。把打印目录记为 FILM。运行 `node experiments/videopack/repair-mix.mjs "$FILM/film" --ux --too-quiet`，核对一次返工仍偏低时保留原版。分集、已有素材、指定段落改稿与中断恢复分别复用 production.mjs book、product-cut.mjs、production.mjs edit 和 interrupt.mjs，输入见各节。桌面操作与自动化点击不能替代 H4 真人验收。

### 改稿、验收与工具归属对照

[架构改造评审稿](../docs/Taichu-VideoPack-refactor.md)中的 X1–X10 使用 Node 24.15+ 和项目已有依赖。前两条在根目录直接运行。前者只模拟工具选择，后者用临时 SQLite 和自造字节。均不连接模型。

```sh
node experiments/engineering/receipts.mjs
node experiments/engineering/studio-evidence.mjs
node experiments/videopack/coverage.mjs
```

四镜实验需要 macOS、FFmpeg、ffprobe 及当前工作副本的构建输入。以下命令只在临时目录构建，使用现有依赖。保留输出，按首行定位本轮临时目录。字幕外的帧散列差异单独报告，不因字幕区亮度断言通过而算作镜外一致。

```sh
D=$(mktemp -d /tmp/taichu-revision.XXXXXX)
mkdir "$D/repo" "$D/home"
cp -R src scripts experiments package*.json tsconfig*.json "$D/repo/"
ln -s "$PWD/node_modules" "$D/repo/node_modules"
cd "$D/repo"
unset TAICHU_PI_PORT TAICHU_COMFY_PORT TAICHU_MCP_CONFIG TAICHU_VIDEO_TRACE
export TAICHU_PI_DIR=disabled
npm run build && node experiments/videopack/product.mjs > "$D/product.log"
R=$(head -1 "$D/product.log")
node experiments/videopack/revision.mjs "$R"
```

可选真实观察需要 [VideoPack 本机视听模型](../docs/VideoPack-M1.md#本机视听审片)。在同一临时副本执行。基线从实际成片重新解码推理。候选策略只回放第二镜的分项，不自动生成分项。

```sh
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
HOME="$D/home" node dist/cli.js studio "$R/cut" videopack '{"method":"state"}' > "$D/state.json"
node --input-type=module <<'JS'
import fs from 'node:fs'
const { project } = JSON.parse(fs.readFileSync('../state.json'))
project.episodes[0].shots[1].acceptance = { required: '绿衣女孩把钥匙放在桌上' }
fs.writeFileSync('../compound.json', JSON.stringify({ output: { candidate: project } }))
JS
node experiments/videopack/observe-cut.mjs "$R/film.mp4" "$D/compound.json" > "$D/observe.log"
O=$(head -1 "$D/observe.log")
node experiments/videopack/coverage.mjs "$O/review.json"
```

只使用本轮新建目录。不要传入真实工程。复核后清理本轮副本、临时工作区及观察目录。未跑真实观察时，固定判据结果不能作为模型验收。

### 从帧意见到改稿恢复

在同一工作副本构建。依赖与「四项补验与空房子的回信」相同。用本机直连 Pi、系统语音、FFmpeg、Qwen3-VL 8B 与 ASR，关闭外部媒体服务。Electron 入口串行运行，只在测试副本模拟本机批准、拒绝、采用和评审决定。

1. 运行 `node experiments/videopack/return-light.mjs`。把首行输出目录记作 FILM。等它完成并关闭工作区。
2. 运行 `node experiments/videopack/revision-flow.mjs "$FILM/film"`。驱动复制原片工程，在第 57 帧记录意见，锁定第 3 镜，只重做第 1 镜。核对错误关联、拒绝后重提、实际抽样与混音、候选采用、重新定位、独立关闭、撤销、重做和冷重开。
3. 首行目录保存 before.mp4、after.mp4、after.srt、audit.json 和 cut 工程。对照两版解码帧、PCM、灯光变化帧与字幕摘要。手工选择和耗时仅用于测试，不纳入 H4。

工具作用域和各阶段的正反断言见 `tests/studio.test.ts`。用 `npm run build && node --test tests/studio.test.ts` 复跑。真实模型所见工具与回执另用 `node experiments/videopack/agent.mjs "$FILM/film" --model` 核对。

### 第四阶段与三集短剧《退潮之前》

在仓库根目录用 Node 24.15+、已有依赖、macOS 图形会话、FFmpeg、ffprobe、系统普通话语音及本机直连 Pi 1.10.0。按 README 配置回环 MLX 与 Qwen3-4B-Instruct-2507-4bit。先运行 `npm run build`。不配置外部服务。桌面驱动只在独立副本模拟本机操作和授权，串行运行。

1. `node experiments/videopack/phase4-options.mjs` 对照同名道具、身份、故事顺序、120 镜预算和文件读数。改造前不认识 storyOrder，改造后可读。另用 `node experiments/videopack/replay.mjs` 对照盲重试和按号查询。
2. `node experiments/videopack/context-pages.mjs` 使用真实 Pi 和受控回环回复，核对末镜定位、分页、未授权、锁、八次预算和旧修订。另用 `node experiments/videopack/product-story.mjs` 校验改编边界。
3. `node experiments/videopack/services.mjs` 验证零费服务、配置换代、移除和冷读。追加 `--drop` 让受控端点受理视频后丢回执，核对未重投、人工关联、重复拒绝及重开文件。另用 `--late` 在回执返回前更换服务配置，核对旧结果被隔离。
4. `node experiments/videopack/series.mjs` 以固定原创剧本、调度、系统语音和本机绘本生成三个独立 MP4 与 SRT。首行目录记作 R。完成后用 `node experiments/videopack/series-context.mjs "$R/series"` 在副本添加首集约定，验证真实模型跨集读取和下一次请求。
5. `node experiments/videopack/series-edit.mjs "$R"` 验证真实改名候选、他集改稿、冲突、锁定、离线重提、重制末镜与恢复。首行目录记作 E。以解码帧、音频、文件和工作区读数为准。
6. `node experiments/videopack/media-check.mjs "$E/series"` 在另一个副本验证实际桌面媒体协议、范围、定位、等长损坏、失焦恢复与撤权。脚本只改自己复制的测试文件。

脚本使用全新临时目录，复核后只清理本次输出。不要将真实用户工程传给这些入口。

### 第五阶段工具隔离和第二个编辑器

在仓库根目录使用 Node 24.15+ 和项目已有依赖。先运行 `npm run build`。桌面检查需要 macOS 图形会话，请串行执行。

1. `node experiments/engineering/receipts.mjs` 回放导演结果，比较未分组的工具与正式目录。验证保留名称、跨包重名、组内重名、字节超限、误列预览、版本不符、交换顺序、移除原包和迟到回执。
2. `node experiments/engineering/studio-mount.mjs` 在临时源码副本登记 [笔记样例](../tests/fixtures/notes)。构建后检查模块依赖，启动真实 Core、CLI 和 Electron。脚本拦截原生确认，分别检查两个包的 `produce` 内容。核对取消、保存、两次查询、撤销、撤权、换区、缺模块和缺包重开。首行打印隔离构建目录，临时工作区在退出时清理。
3. 按[视频工具实验](videopack/agent.mjs)用已关闭、至少两镜的测试工程复核 CLI、Pi 和 stdio MCP。设置本机 Pi 后运行 `node experiments/videopack/agent.mjs "$R"`。追加 `--model` 走 README 配置的本机直连模型。另用 `node --test tests/mcp.test.ts` 核对授权错配和导入断线不重放。

### 第六阶段 · 大工程和多集交付

需要 Node 24.15+、已安装的项目依赖、macOS 桌面、FFmpeg 和 ffprobe。先运行 `npm run build`，串行执行桌面组。所有入口都使用私有临时目录。合成样例需要本机普通话语音。

1. `node experiments/engineering/studio-scale.mjs` 在 1、10、40 集工程上测工作区标题、编辑器、末镜定位、保存、真实导入任务刷新、断线恢复和 Electron 进程组内存。每集 30 镜，另外填入 10 条模拟失败任务。可传入含 dist、package.json 和 node_modules 的编译副本根目录，对调版本顺序复测。SQLite 只读分页与完整工程逐项对比，检查保存后的旧页和重连时的撤销冲突。
2. `node experiments/videopack/series.mjs` 创建《退潮之前》，将首行路径记为 R。运行 `node experiments/videopack/batch-delivery.mjs "$R"`，在副本为前两集分别制作第二版。检查选片、字幕错配、取消、第二项提交后断线、同名文件、补做、替换后重验和独立解码。追加 `--before-receipt` 验证文件存在但无回执时停止。故障注入只改临时 Core 副本。原生窗口的选择和确认由脚本模拟。
3. `node experiments/videopack/author-pair.mjs "$R"` 生成两份相同工程、固定简报与空白记录表。供真人完成两轮后，主持人运行 `node experiments/videopack/author-pair.mjs --blind 手工成片.mp4 导演辅助成片.mp4`。只把「给选片人」中的匿名片和记录表给独立选片人。两份成片须为原简报指定的 720p、25 fps、300 帧，且各含音轨。脚本去除文件元数据，核对解码后的视听流，不处理画面里的署名。来源映射单独留给主持人。
