# 太初 Taichu

太初面向独立创作者和小团队。创作者在作品中指出需要打磨的细节，让 AI 调用工具制作候选结果，再亲自比较、精调和采纳。首个正式专业包 VideoPack 面向 AI 短剧制作。

> 本仓库提供太初 [v0.2.0](CHANGELOG.md) 的源码快照。文档中的历史提交和标签保留在原开发仓库。依赖这些版本的对照实验需要原仓库历史。

正式构建在持久工作区提供「短剧制作」。源码直接启动的 Core 与临时对话保持空基座。工作台和 CLI 复用同一个 Core。MCP 的两个方向默认关闭。

**[基座开发契约 v1](docs/Taichu-Studio-SDK.md) 已冻结**，独立标签为 `taichu-dev-contract-v1`。参考实现为 Studio Host 3。见[冻结决定、验收与回退](docs/Taichu-dev-contract-v1.md)。桌面应用单独版本化。历史 [M0 基座](docs/M0-testing.md) 使用 `taichu-foundation-v1.0`。

无需模型即可使用工作区、草稿和历史。配置可用的 Agent 和模型后可聊天。临时工作区在关闭窗口且最后一个客户端断开后清理。需要保留记录时请打开正式工作区。

## 用 VideoPack 制作短剧

1. 在 macOS 上准备 Node 24.15+、项目依赖、FFmpeg 和 ffprobe。执行 `npm ci`，再用 `npm start` 新建或打开正式工作区。如果已有工程，可用 `npm start -- "/完整工作区路径"`。不要只拷贝 workspace.taichu.json。
2. 点「短剧制作」。在左侧栏切换对话、素材或工作区。窗口宽度小于 980 像素时默认使用图标栏，也可以手动展开。点右上角「专注模式」隐藏侧栏，按 Esc 恢复。离开编辑器时暂停播放，回到同一工作区的短剧时保留编辑位置。写下梗概或粘贴剧本，也可从素材库导入图片、视频和声音。手工剪辑、系统配音和渲染无需模型。按 ⌘ S 保存。版本记录可对照并恢复旧稿。
3. 需要剧本分镜或导演建议时，在设置中选择本机直连 Pi。需要本机 Wan 生成时，按[运行环境](docs/VideoPack-M1.md#本机环境)配置项目外的服务，再用 `npm run video -- "/完整工作区路径"` 启动。普通启动不会自动下载权重或运行 ComfyUI。
4. 在「审片」中先看有声草片。核对镜头、对白和字幕后合成成片。检查选中的回放版本，再用「另存 MP4」和「另存 SRT」导出。不会覆盖已有文件。
5. 查看[产品与能力架构](docs/VideoPack-M1.md)、[验证记录](docs/VideoPack-validation.md)和[实验入口](experiments/README.md#videopack--m1)。

## 创建和管理能力包

上文的空基座指没有随构建加载的专业包。临时对话中也能使用内置入口，创建并试用本机组合。

1. 点首页或侧栏的「创建能力包」。在「手动选择模板」中选择空白、对话、文档、数据、画布或后台工具。使用直连本机 Pi 模型时，也可以描述需求，让模型推荐组件。只有你确认的声明可以生效。

   创建页和能力包对话面板共用主对话输入栏。按 Enter 发送，Shift+Enter 换行。「添加」可将文本文件插入草稿，发送前可编辑。创建页一次生成一份方案。助手回复期间按 Enter 可追加问题，按顺序处理。点击停止方块或按 Esc 停止，未完成的问题可恢复。模型选择器仅列出适用的本机直连模型。
2. 选择组件，点「先试用」。试用不保存内容。返回配置后确认名称和包标识，再选择是否在当前工作区启用。新项目位于 `~/Taichu/Packs/<标识>/`。不会安装依赖或覆盖同名目录。
3. 打开独立目录中的 `index.html` 预览界面。可以载入改过的 `pack.json`。运行 `npm test` 检查配置，运行 `npm start` 查看组合。独立预览不连接模型。正式工作台使用创建时的配置，永不导入本地项目脚本。新增实现需单独审核和构建。受信 Studio 继续使用[开发契约 v1](docs/Taichu-Studio-SDK.md)。
4. 在工作台点「保存内容」保留编辑。持久工作区可另行确认「保存到素材」，生成可核对的文本快照。组合助手只向直连本机模型发送当前问题、明确填写的助手说明、最近三轮和当前文档、可见任务或便签的前 4000 字。后台文本动作可手动执行。要交给 Agent，请先在「设置 → Agent」授权当前工作区，再选择 `/tools`。
5. 在「能力管理器」切换分类、搜索名称或标识。通用对话、设置、素材的入口开关影响本机所有工作区。其他包按工作区管理。停用通用对话不停止模型服务。全部停用后仍可恢复默认。自建包移入回收站会停用所有工作区的对应入口，保留源码和内容。恢复后须重新启用。

本机目录、启停偏好和组合内容保存在用户私有的 `~/.taichu/library.sqlite`。内容按工作区路径和身份隔离，复制或移动工作区不会携带这部分本机数据。需要带走的内容请先存到素材。临时会话的组合内容仅在该 Core 存活期间可用。生成的项目和应用级偏好会保留。

## 开发入口

[源码与回归](AGENTS.md#正式工程的按需入口) · [能力架构](docs/Taichu-capability-architecture.md) · [工作区架构](docs/Taichu-workspace-architecture.md) · [独立专业包开发指南](docs/Taichu-Studio-SDK.md)

1. 用 Node 24.15+ 和锁文件安装依赖。运行 `npm run test:fast` 检查依赖图、扩展代次、声明、RPC 和归档。无需构建界面。运行 `TAICHU_GRAPH=1 npm run test:architecture` 查看静态邻接表。运行 `npm run typecheck` 检查正式代码和测试。
2. 调试工作区时，先运行 `workspace=$(mktemp -d /tmp/taichu-debug.XXXXXX)`。可用 `node --inspect src/core/main.ts "$workspace" --init` 启动 Core。另开终端，将 workspace 设为同一路径，再运行 `npm run cli -- watch "$workspace"`。已构建时用 `TAICHU_PI_DIR=disabled node src/desktop/start.ts "$workspace"`。连接已启动的 Core 时以其模型和扩展为准。Electron 测试用 tests/support.ts 的 fixture 隔离 HOME、工作区和窗口数据。
3. 先运行目标用例，例如 `npm run build && node --test --test-name-pattern='archive' tests/chat.test.ts`。运行 `npm run test:visual` 对照首页、对话、归档、模型弹窗、项目和能力管理器的 5 档视口。使用[固定的 30 个 PNG 摘要](tests/fixtures/workbench-layout.json)。测试只在临时 Core 副本登记测试输入。可用 TAICHU_VISUAL_REF 对比协议兼容的其他桌面提交。
4. `npm run verify` 串行运行类型检查、构建、全部测试和视觉对照。需要 macOS 图形会话。Pi 相关测试需要下文的本机 Pi 与运行中的模型，短消息测试还要求 TAICHU_PI_MODEL_NAME 为 Qwen3-4B-Instruct-2507-4bit。模型切换用例需要本机两个权重目录。查看 skipped 数量，跳过不能算验收。不要用真实付费服务跑回归。
5. CLI 与桌面不一致时先核对目录、workspaceId、epoch、sequence、清单修订和原命令回执。禁止删除运行中的锁或盲重发写入。发布结果不明时先核对原命令。

### 本地版本预览

在保留完整历史和应用标签的本地 `main` 上运行。公开仓库只有脱敏快照，不能用它推算版本。

1. 首次使用或发布工具锁文件变化时，运行 `npm ci --prefix tools/release --ignore-scripts`。发布工具使用兼容 Node 24 的 semantic-release 25.0.9，独立安装，不进入桌面应用和 Studio SDK。
2. 运行 `npm run release:preview`。它读取当前提交可达的最高 `vX.Y.Z` 标签，仅分析此后的提交。基座、契约和预发布标签不参与计算。未提交的改动不计入预览。
3. 运行 `npm run release:changelog` 重新计算并覆盖本地 Markdown 草稿。命令打印文件位置，通常为 `.git/taichu-release/CHANGELOG.md`。草稿不会进入 Git。仅有文档等维护改动时会显示“无需发版”。
4. 人工核对版本建议、兼容性、变更摘要和 `npm run verify` 的结果及跳过项。审核后将需要的条目整理到 [更新日志](CHANGELOG.md) 的「未发布」区。提交发生变化后重新预览。版本号、标签和发布仍由维护者明确确认。

两个命令只在临时本地仓库运行分析与日志插件。运行时禁用 Git 网络协议，不继承远程地址和发布凭据。提交标题和 `BREAKING CHANGE` 说明可能含私人信息，公开前仍需审阅。不要从原始仓库推送到公开仓库。公开更新沿用独立脱敏快照。

原始仓库可安装 [pre-push 钩子](tools/release/pre-push) 拦截误推。当前为本地安装，克隆不会继承。没有自定义 `core.hooksPath` 或已有钩子时，在原始仓库根目录运行 `cp -n tools/release/pre-push "$(git rev-parse --git-path hooks/pre-push)"`。它仅放行本机绝对路径和 `file:///` 地址。钩子可被绕过，预览本身的离线限制独立生效。

### macOS 本地发版与打包

当前支持 Apple Silicon。使用 macOS 图形会话、Xcode 命令行工具、Python 3.10+ 和带 pip 的环境，以及官方 arm64 Node 24.15+ 发行版。安装包内置 Node。媒体处理仍需本机 FFmpeg 和 ffprobe。模型、Pi、凭据和用户工程不随包分发。

1. 首次运行需要已有依赖缓存或可访问安装源。脚本按锁文件在临时目录安装依赖，按[固定版本和摘要](tools/release/requirements.txt)安装 dmgbuild 及其依赖，结束后清理。完整回归还需[本机 Pi 与 MLX](#自动化回归)。
2. 确认新版本后，在干净的 `main` 上核对版本提交。检查 `package.json`、`package-lock.json` 和 `CHANGELOG.md` 的最新版本一致。运行 `npm run release:confirm -- vX.Y.Z <完整提交编号>`。用确认过的版本和 `git rev-parse HEAD` 对应的 40 位提交编号替换参数。
3. 命令从该提交取源码，执行 `npm run verify`。失败或跳过时停止。随后生成本地临时签名的应用和拖拽安装镜像，校验签名及镜像，挂载复制后卸载，再启动副本核对短剧工程保存、重载和 MP4、SRT 导出。全部通过后才创建本地附注标签。日志保存在 Git 私有目录下的 `taichu-delivery/release-verify.log`。
4. 仅重建已有标签时，例如 `npm run release:dmg -- v0.2.0`，使用本地标签的应用源码和当前打包工具。执行类型检查、构建、快速测试和镜像试装，保留原标签。公开脱敏副本不含原始标签。

默认输出到 `~/Downloads/`，文件名为 `Taichu-X.Y.Z-mac-arm64.dmg` 和同名的 `.dmg.sha256`。两个命令都可追加 `--out <仓库外目录>`，遇同名文件停止。在输出目录运行 `shasum -a 256 -c Taichu-X.Y.Z-mac-arm64.dmg.sha256` 核对镜像。

安装包供本机试用，未使用 Developer ID 签名或提交 Apple 公证。脚本不会上传安装包或创建 GitHub Release。上传前需单独确认。

### 状态与界面

- [Agent 回合](src/core/agent/turn.ts)按本轮请求和 Skill 筛选工具，调用 [Pi 适配器](src/core/agent/pi/rpc.ts)并汇总回执。Pi 的文本和工具事件在同目录分别解析。CLI、MCP 与 Agent 共用 [Core 工具目录](src/core/toolCatalog.ts)。[画布提案](src/core/canvasProposal.ts)单独校验模型输出。
- [会话列表](src/renderer/chat/ThreadList.tsx)负责侧栏会话行和选中项滚动。[会话操作](src/renderer/chat/useThreadActions.tsx)处理重命名、置顶、归档、恢复、删除与放弃草稿。
- Core 持有工作区真值。desktop/main.ts 负责窗口和最近工作区。desktop/workspaceConnection.ts 管理订阅和重连。desktop/extensionBridge.ts 管理挂载。desktop/chatEditorBridge.ts 负责原生确认及回读。归档只传摘要，恢复或删除时由 Core 在写入前核对原归档时间和末轮。renderer/main.tsx 只在切换工作区时重置导航。输入按工作区和线程隔离。
- renderer/ui/tokens.css 定义颜色、排版、尺寸、间距、阴影和圆角。base.css 提供原生表单、按钮、.primary、.outline、.icon、.danger、禁用、焦点和告警样式。Icons 与 Lucide 提供图标。ui/menus.css、dialog.css、tabs.css 与 EditorTab 负责共享表面。弹层复用 ui/motion.ts 的 useOverlay。motion.css 控制过渡和减少动态效果。
- 工作台壳层用 style.css，消息与输入用 conversation.css，设置用 settings.css，素材和面板用 workspace.css，能力视图用 extensions/studio.css。加载、重试、空列表和禁用条件由功能组件持有。沿用 role=status、role=alert、原生 disabled 和 aria-label。声明式 Control 仅用于能力参数。

### 独立专业包

维护者用 `npm run video:review -- <交付包.tgz>` 审查差异，用 `npm run video:integrate -- <交付包.tgz> --out <仓库外的新目录>` 组装[当前锁定版本](integration/packs.lock.json)。需要 Python 3.10+。升级、回退、完整回归和交付边界见[维护者流程](docs/Taichu-Studio-SDK.md#独立交付与回集成)。日常 `npm run build` 仍编译工作区源码。

用 `npm run studio:project -- videopack <全新目录>` 导出[独立 VideoPack 工程](studios/videopack/README.md)。工程自带 SDK 压缩包和 npm 锁文件。进入导出目录运行 `npm ci`、`npm test` 和 `npm run test:desktop`。见[交付方式](docs/Taichu-Studio-SDK.md#独立-npm-工程)。

用 `npm run studio:sdk -- <全新目录>` 生成不含专业包的开发套件、独立包源码和审核配置。团队用同一入口组装空宿主、单包或多包，运行临时 Core 和 CLI 检查。交接时在组装目录运行 `npm run test:saved`，按包内 check.json 保存工程并逐项核对工具。错误码、版本边界和回退见[开发指南](docs/Taichu-Studio-SDK.md)。仅检查基座类型时用 `npm run typecheck:host`。正式回归继续执行完整类型检查与视频专项测试。

### 声明式控件

按[构建名单](scripts/reviewed-actions.json)登记已审核的包。单值视图只需 manifest.json，kind 为 canvas，permission 为 preview，input 与 control.unit 一致，output 为 value。声明唯一 id 和 action、api 1、version 1、requires、整数范围和控件。宿主负责挂载、读数、撤销和提案确认。声明不可携带执行入口。见[控件约束](src/shared/controls.ts)和[注册校验](src/core/registry.ts)。

### 受信结构化动作

用 [Pack 类型](src/core/pack.ts) 接入短时、无外部副作用的计算。代码随宿主打包。Core 按需启动独立工作线程，执行完毕后回收。每次结构化计算限时 4 秒。同一包的计算、发布和建议参数校验共用 2 个执行名额，工作区合计最多 4 项。超时返回 TIMEOUT，达到并发上限返回 TASK_BUSY。只接受审核过的实现，不提供第三方沙箱、独立安装或热更新。当前正式名单没有 record 计算包。测试替身只在隔离副本启用。

1. 包内提供 manifest.json 和 index.ts。声明唯一 id、action、api 1、version 1、requires、kind 为 record、权限 publish-result，以及标题、描述和 JSON 示例。不要声明脚本路径。只从 core/pack.ts 导入类型。
2. 默认导出 valid、run、verify。valid 按动作检查完整字段和值域。run 接收输入和中止信号，返回非空文本。verify 根据原输入独立核验输出。可提供 bytes 在执行前计算输出字节数。输入最多 4000 个 UTF-16 代码单元，输出最多 65536 个 UTF-8 字节。超限返回 INPUT_LIMIT 或 OUTPUT_LIMIT，参数不符返回 ACTION_INPUT，结果不符返回 BAD_OUTPUT。
3. 用例通过 tests/support.ts 的 actionHost 把样例复制到临时 src/core/packs/ 下，按显式包名生成固定导入。维护者把审核过的包放在 src/core/packs/，在 [受信名单](scripts/reviewed-actions.json) 填写包名。运行 `npm run build` 校验名单并生成 dist/core/bundled.js。源码启动时清单为空。移除时从名单删去包名并重新构建。
4. 构建后用 `node dist/cli.js init <新目录>` 启动 Core，或运行 `npm start -- <目录>`。重建后须重启原 Core 才能切换清单。
5. 工作台通过「＋」选择动作。Pi 仅按用户要求生成待审参数。发布需要原生确认。命令行可在相同工作区执行 `node dist/cli.js run <目录> <动作> '<JSON>' --id <命令编号> --revision <修订>`。同命令须保留完全相同的参数文本。执行响应丢失时客户端会查询原命令。若结果仍不明，桌面主进程保留未决命令，渲染器重建后仍须点「核对发布结果」。Core 会重读文件并核验摘要。CLI 可用 open 查看命令记录，用 result 核对实际内容。核对前不要重新发布。
6. 编辑器只展示本窗口发布的结果。其他入口的版本仍在素材列表中。Core 发布格式 1 的 txt 引用。通过素材面板或 `node dist/cli.js result <目录> <产物编号>` 读取并核对摘要。停用撤销在途任务和票据，重启或缺包仍可查看结果。已有结果不会随停用删除。旧版宿主无法读取含 txt 的工作区，不能用旧版继续写入。

通信协议为 v5。请同步重启客户端和 Core。磁盘清单保持版本 1。旧产物记录和旧工具描述保留，缺少对应能力时不能继续执行。预览用 previewSeq 排序，命令编号不参与解析。

只验证这条路径时先运行 `npm run build`，再运行 `node --test --test-concurrency=1 tests/actions.test.ts tests/catalog.test.ts tests/architecture.test.ts`。Pi 提案用例需设置 TAICHU_PI_DIR 指向本机 Pi 1.10.0，模型服务由用例在回环地址提供。

## 运行工作台

首个运行环境为 macOS，使用 Node.js 24.15 或更新的 24.x 和 npm。首次在项目根目录运行 `npm ci`。首次启动桌面可能需要下载 Electron。之后运行 `npm start`。

1. 在首页直接开始对话。需要保存对话时，在首页选择工作区，新建或打开本地目录。点侧栏工作区名称展开或收起短剧工程、已发布产物和对话。空工作区没有展开箭头。点「能力」「工作区」「最近对话」标题独立折叠。直接在侧栏搜索并切换工作区。用「＋」在 `~/Taichu/Workspaces/` 新建，或另选本地目录。用文件夹按钮打开现有工作区，用「⋯」查看工作区记录或编辑指令。
2. 通过侧栏或 ⌘ K 查找对话和草稿。未连接模型时可以写草稿、查看历史。未发送的草稿只在本次运行中保留，按 Enter 不会写入工作区指令。
3. 如需长期保存受众、风格等要求，在正式工作区打开「设置 → 通用 → 工作区指令」，点击「保存指令」或按 ⌘ S。勾选「用于后续对话」并保存后才会附加指令。临时对话没有此设置。

也可以先在命令行创建一个工作区，再打开同一目录。

```sh
workspace=$(mktemp -d /tmp/taichu-demo.XXXXXX)
echo "$workspace"
npm run cli -- init "$workspace"
npm run cli -- save "$workspace" "用简洁的中文回答" --revision 0 --id first
npm start -- "$workspace"
```

另开终端，把下列命令里的目录换成上一步打印的路径。`watch` 会持续输出，按 Ctrl+C 退出。

```sh
npm run cli -- open /path/to/workspace
npm run cli -- save /path/to/workspace "输出可执行的步骤"
npm run cli -- watch /path/to/workspace
```

- [CLI](src/cli.ts) 和 [桌面](src/desktop/main.ts)按需启动或复用[独立 Core](src/core/main.ts)。自动启动的服务在没有客户端连接 3 秒后退出。需要持续运行时，可先用 `npm run core -- /path/to/workspace --init` 新建并启动，已有工作区去掉 `--init`。显式服务由启动者按 Ctrl+C 停止。
- 工作区的 `workspace.taichu.json` 沿用 `goal.text` 和 `useGoalInChat` 保存工作区指令和启用状态，同时保存修订和命令回执。保存记录不含历史正文。运行时不要移动或删除 `.taichu.lock`。它使用 Node 内置 SQLite 的写锁防止第二个写入者。连接端点和随机凭据仅存于当前用户的 `~/.taichu/`。同一系统用户下的程序仍须受信。
- 保存使用读到的基线修订。手动重发时保持命令 ID、指令与 `--revision` 一致。相同命令只生效一次，编号相同但输入不同会被拒绝。工作台检测到并发改动后保留本地输入并展示最新指令。
- 首次订阅和重连时发送完整快照。客户端可分别复用版本一致的能力目录和会话正文。增量断序时重新订阅。未保存的本地输入不会自动写回。进程中断后的单文件恢复不保证断电耐久或跨文件事务。


## 运行 M0.3 本地 Pi

### 选择和添加模型

在「设置 → 模型」添加服务。对话框底部的菜单可按 Agent、模型名、显示名称或来源搜索。当前模型的其他可用 Agent 优先显示，勾选表示当前组合。

1. 点击「添加模型」，选择 OpenAI、DeepSeek、本机服务或 OpenAI 兼容服务。填写 Base URL 和服务所需的 API Key。只在本机回环地址允许 HTTP，其他地址需要 HTTPS。Pi 使用 Chat Completions 流式接口。
2. 点击「获取列表」，搜索并勾选一个或多个模型。每个模型的显示名称都可留空。只能从服务返回的 `/models` 列表添加。未提供列表的服务不能新增模型，旧配置仍可使用。点击「管理模型」可以刷新列表或调整选择。
3. 添加或编辑时，可在「获取列表」旁点击「测试连接」。多选时可指定目标模型。太初会优先使用当前兼容的 Agent。只有一个可用时会直接显示，有多个时可以选择。测试只发送固定消息，不含工作区、附件或历史。可跳过测试。点击「保存」仅添加配置，点击「保存并启用」同时启用所选组合。编辑服务的连接信息会影响该组模型，移除正在使用的模型前请先切换。
4. 本地 MLX 权重可用「添加本地目录」登记受信的模型文件夹。移除目录引用不会删除权重。登记只检查文件结构，加载时才验证模型能否运行。默认目录 `~/.taichu/local-ai/` 下已有的模型在启动时自动发现。运行需要本机的 `pi/` 和 MLX LM 的 `python/` 环境，不会自动下载依赖。

桌面在用户数据目录的 `taichu-model.json` 中保存列表和选择。旧版单项配置可继续读取。密钥由 Electron safeStorage 加密并绑定服务地址，改地址时需重新输入或清除原密钥。同一服务换密钥后请重新获取列表。太初会恢复仍可用的原有选择。移除模型前请核对变更。Agent 通过本机转发进程连接自定义服务，真实密钥由桌面主进程添加。不要把密钥写进 URL、显示名称或模型 ID。

获取远程列表或手动测试远程模型前会请求确认。保存和切换只应用配置，不发测试消息，也无需弹窗确认。发送失败时，对话框会显示原因并保留草稿，可重试或切换模型。服务商可能收费。使用远程模型后，后续请求可能包含对话上下文、启用的工作区指令、所选文件、工具描述和已授权的画布读数。工作台重启会保留已选模型，发送前请核对输入框底部的数据去向。只有托管的 MLX 权重显示「本机推理」。回环地址只标识接口位置，「上游未知」表示内容仍可能转发至云端。

### 使用 Magpie 和切换 Agent

1. 在本机启动 Magpie 并配置所需的模型来源。在「设置 → 模型」点击「连接 Magpie」。默认连接 `http://127.0.0.1:3425/v1`。改过端口时更新地址并重新获取列表。桌面核对网关身份，使用本机应用标识 `magpie-taichu`。不用粘贴上游登录凭据。
2. 若未打开工作区，勾选模型后点击「保存并试用」。退出后清除临时对话，保留模型配置。要保留对话，请先新建或打开工作区。Magpie 显示「网关转发」。实际账号、路由和用量由 Magpie 管理。若只想使用订阅，请先在网关核对模型来源和回退规则。连接测试也可能消耗额度。
3. 在「设置 → Agent」查看已安装和可安装的 Agent。扫描检查太初的 Pi 目录、PATH 和已知安装位置。下载会打开官方页面，完成后请重新扫描。安装不代表太初已支持调用。Claude Code、Gemini CLI 和 OpenCode 目前只有发现和下载入口。
4. 选择 Pi 或通过签名校验的 macOS Codex CLI。Pi 可使用已有模型。Codex 通过独立的 app-server 进程使用 Magpie 的 `codex/` 模型，需要网关支持 Responses 流式接口。每轮使用临时目录和独立会话，不读取个人 Codex 登录文件。支持普通文本对话和停止，不支持中途引导和原生工具。使用 Pi 连接同一个模型不要求安装 Codex CLI。
5. 在对话框底部可直接切换组合。更换 Agent 会保留草稿并开始新对话。只更换同一 Agent 的模型时，后续请求可能带上当前对话的上下文。点击错误提示里的「模型设置」可定位出错模型。重新连接会发测试消息，服务恢复后也可直接重试。

### 手动配置本机服务

如需使用外部安装，请准备受信的 `@earendil-works/pi-coding-agent@1.10.0`。显式设置 `TAICHU_PI_DIR` 或 `TAICHU_PI_PORT` 后，启动器优先采用环境配置，此时界面切换仅在本次启动中生效。可用 `TAICHU_PI_MODEL_ID` 选择服务上的模型，默认值为 `default_model`。`TAICHU_PI_MODEL_NAME` 可指定显示名。

在安装了 mlx-lm 的环境启动服务。将权重路径替换为已有本地目录，仅在可信本机使用，结束后按 Ctrl+C 停止。

```sh
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 python -m mlx_lm.server \
  --model /path/to/weights --host 127.0.0.1 --port 19471 \
  --chat-template-args '{"enable_thinking":false}' --temp 0
```

在另一终端设置绝对路径和端口，再启动新工作区。环境变量由首次启动的 Core 读取。

```sh
export TAICHU_PI_DIR=/path/to/node_modules/@earendil-works/pi-coding-agent
export TAICHU_PI_PORT=19471
npm start
```

### AI 对话

1. 输入消息，按 Enter 发送，Shift + Enter 换行。输入框为空时，按 ↑ 逐条找回本会话的输入，按 ↓ 向后浏览，越过最新一条会回到空输入框。只恢复文字，保留当前选择，编辑后退出浏览。快捷菜单打开时方向键仍用于选项。短剧的导演对话和导演助手分别按集浏览。点击「新对话」开始独立会话。「＋」中的「计划模式」只对本轮生效，让模型给出步骤。
2. 用「＋」或 ⌘ U 引用 UTF-8 文本。支持 TXT、MD、CSV、JSON 和 SRT。每轮最多 5 个文件，合计 8 KiB。发送时读取，原文只随本轮请求交给当前模型服务。模型可能在回复中引用原文。
3. 发送箭头在回复中变为停止方块，点击即可停止。失败或中止时保留本轮输入，点击「重试」重新发送。回复中可继续打字、切换对话和使用工作台。回车发送引导，⌥ Enter 明确排队。同一会话的普通文字在流式输出中优先使用 Pi steer。Pi 在当前回复完成后处理引导。每个独立 Pi 进程最多接收一条追加引导，共用 90 秒时限。更早或更多的消息、附件、技能、指定引用和画布操作依序在独立进程处理。停止时保留已完成的回复，未完成内容可恢复成草稿，不自动重发。队列绑定发送时的模型代次。其他客户端切换模型后，旧请求会停止并退回草稿。
4. 在设置中取消勾选并保存可停用工作区指令。清空正文并确认可移除指令。停用和清空都不会改写历史对话。
5. 在侧栏切换会话，用 ⌘ K 搜索当前工作区的消息和回复。将指针移到会话上，点击右侧归档图标即可归档。在「设置 → 归档」中搜索最近打开过且仍可用的工作区，按工作区和会话类型筛选，取消归档或删除。确认删除会移除该会话的消息和本窗口的对应草稿，保留独立保存的工作区指令和产物。
6. 重新打开工作区可离线阅读。对话正文和文件名以明文保存在 `workspace.taichu.json` 的 `turns` 中，CLI 的工作区快照也包含这些记录。共享目录或快照前请检查内容。临时对话使用独立的系统临时目录，异常退出可能留下文件。

[Core](src/core/chat.ts) 只把同一对话的最近完整问答放入上下文，最多 6 轮，序列化后合计不超过 8,000 个 UTF-16 码元。未完成的回复不写入历史。聊天不会改变工作区指令的修订或自动应用提案。

输入框的圆环显示本会话上次完成的模型请求占用的上下文比例。悬停或用键盘聚焦可查看已用、剩余比例和 Token 数。用量达到 70% 时圆环变橙，达到 90% 时变红。点击圆环或输入 `/context` 打开面板。展开「查看上下文详情」可核对本轮预计带入的历史、资料和模型服务去向。

新对话从 0 Token 开始，未发送的草稿不计入用量。发送后显示 Codex 或 Pi 上次完成请求的用量，不累计。容量优先使用 Agent 报告的窗口，其次使用模型服务标注的容量或本机 MLX 模型配置。旧版 Magpie 配置缺少容量时，太初会从本机网关的模型列表补读，无需发送测试消息。读数仅在当前 Core 运行期间保留，切换模型后清除。历史对话缺少回执时显示「暂无用量记录」，已知的容量仍会列出。

点击「压缩对话」只添加摘要标签，发送后才会请求模型。上轮过长时没有可压缩的历史，请在草稿中补充要点。「新建对话」会保留原对话的草稿。

### 批准策略

点击输入框旁的盾牌切换策略。工作台、项目侧栏、导演对话和导演助手共用本窗口当前工作区的选择。切换工作区、重连或重启后恢复「请求批准」。更换模型会清除自动授权。新策略适用于后续请求，已启动的制作任务可单独停止。

| 策略 | 允许的操作 |
|---|---|
| 仅对话 | 工作台只回复文字，不调用工具，不自动读取画布，不接受 `@` 引用。仍可使用对话历史、启用的工作区指令、用户所选的技能和附件。导演只发送本条文字，不提交工程资料。 |
| 请求批准（默认） | 读取获准的状态。画布数值指令和工具预览需确认，提案由用户审阅。导演制作和改稿需用户批准。 |
| 帮我批准 | 自动应用当前画布的可撤销预览，允许本机导演拟案。涉及补读前集、导入原文、制作候选等操作仍需确认。 |
| 完全访问权限 | 还可自动启动本机默认制作。导演助手选择「当前镜头」的文字字段时，可自动应用本次建议并撤销。范围修改和时长调整仍需审阅。 |

工作区连接就绪且空闲时，四种策略均可选择，包括使用 Codex 或 Magpie 时。启用自动授权前有系统确认。执行时逐项检查模型能力、工作区权限和目标状态。策略不增加模型能力，不授予任意文件或网络访问。手工草稿保存、外部素材服务、费用、成片采纳、另存和发布保留独立确认。策略不改变 CLI 或 MCP 授权。

### 使用 Agent 工具

1. 在本机配置 Pi 1.10.0 和支持原生工具调用的直连模型（托管 MLX 或本机环境端点），启动与 Core 匹配的新工作台。输入 `/tools` 并按回车选中，或点「＋ → Agent 工具」。出现标签后填写本轮任务。
2. 例如选择工具模式后询问「查询当前工作区的修订号和已发布产物数量」。核对实际工具回执。没有调用时以未执行处理。
3. 每次发送只启用一轮。可以搭配 `$` 技能，不混用计划、附件或 `@` 引用。工具轮不带入历史消息和工作区指令。模型收到当轮消息、技能正文、工具声明和必要结果。工具回执写入本地对话，后续普通聊天可能带入历史。
4. 不选择工具模式时，保留明确数值的本地快捷路径、普通文字对话和画布提案。通过设置添加的自定义服务使用桌面中继。本机中继和远程模型都不开放原生工具。零调用时明确标注未执行。普通文字答案单独标明未经工具核验，明确编辑请求不会用模型文字冒充执行结果。仅工具模式下的 Pi 进程加载太初受信扩展，仍禁用默认工具和扩展发现。

用 `npm run cli -- tools <工作区>` 列出无界面操作。用 `npm run cli -- call <工作区> workspace_status '{}'` 核对工作区状态。受信计算工具只返回结果，发布需另行授权。见[工具与 MCP 配置](docs/Taichu-capability-architecture.md)。

### 快捷输入

首页和对话输入框固定在底部。输入以下符号后可继续键入关键词，或点「＋」在四个列表之间切换。上下键选项，回车或 Tab 确认，Esc 保留原文。光标在开头时可用退格移除最后一个标签。标签按工作区和对话保留在当前草稿中。

| 入口 | 行为 |
|---|---|
| `/` 命令 | 当前 Pi 接入支持 `/tools`（本机）、`/model`、`/plan`、`/compact`、`/new`、`/context`、`/settings`、`/help`。未配置 Agent 时只提供本地可用操作。太初按已接入的能力处理命令，不把输入框文字转发成任意终端或 RPC 命令 |
| `$` 技能 | 从[项目和个人技能目录](src/core/skills.ts)选择 SKILL.md。按需提供方法说明。搭配 `/tools` 时可限定本轮需要的工具，不能提升权限或执行附带脚本 |
| `@` 引用 | 可选工作区概况、工作区指令、已就绪的控件和已发布产物。读数变化后需重新选择。核验后的文本产物和附件共用 8 KiB。旧二进制产物只提供元数据 |
| `+` 添加 | 引用文本、切换计划模式或打开已启用的能力 |

技能来源为用户主目录和当前工作区下的 `.agents/skills`、`.codex/skills`、`.claude/skills`、`.dsh/skills`。Pi 使用个人 `~/.pi/agent/skills` 和项目 `.pi/skills`。列表按来源显示，内容一致的技能合并。通过 yaml 解析名称与描述，不加载未知插件。单文件最多 128 KiB，每轮正文总计最多 48 KiB。选择远程模型时，发送消息会将所选技能正文提供给该服务。只选择可信内容。读取技能不会切换当前 Agent。

技能和引用合计最多 8 个。选择不会发送。仅选择当前画布时，明确的编辑请求仍可生成待确认提案。普通对话中的技能、其他引用或多目标组合只用于讨论。记录保存标签名称，不保存标签中的授权或资料正文。模型回复仍可能包含引用的内容。有标签的记录需使用支持此格式的新版 Core 打开。

`/compact` 先加入待发送标签，允许补充整理重点。发送后根据最近可用上下文生成摘要，原有消息保留。后续请求从最新摘要开始，仍受 6 轮和 8,000 字符的历史预算限制。压缩不能与计划模式、附件或其他标签混用，失败不会切换上下文。

### 工作台与素材

- 首页和编辑器使用同一套对话布局。你的消息靠右，AI 回复靠左。进入项目后，左侧栏保持原宽，对话移到右侧。拖动左右侧栏与内容之间的分隔线可以调整宽度，双击还原。键盘聚焦分隔线后可用左右方向键调整，回车还原。当前窗口会保留调整结果。能力包和短剧制作中的并排侧栏也支持相同操作。系统启用减少动态效果时直接切换。
- 视图可提供操作控件、位置标注和关联对话。标注只把位置和说明带入草稿。预览不会自动保存。素材页列出当前工作区已发布的产物。
- 从侧栏会话的「…」重命名或置顶。消息悬停或键盘聚焦时可复制、编辑重发。最近一轮纯文本回复可重新生成，旧内容保留。Markdown 使用 react-markdown 渲染，禁用原始 HTML 和远程图片。
- 打开项目可同时查看画布和对话。已应用和撤销的结果写入关联对话。离开当前页面后才到达的提案需要点击「查看提案」。切换工作区保留本次运行的画布值和工具输入，不恢复旧授权。最近工作区索引保存在桌面用户数据目录。
- 本地 MLX 进程退出时在「设置 → 模型」点击「重新连接」，成功后使用新服务。

### 视图提案和撤销

只有当前挂载的兼容视图可以接收编辑。用户可拒绝、调整或批准提案。保存工具只保存描述与初值，下次使用仍需授权。停用、目标变更或撤权后，旧请求不能覆盖用户后续编辑。撤权后若读数未核实，视图暂停写入。反馈只供解释。

[Pi 适配器](src/core/agent/pi/rpc.ts)每轮启动一个受 macOS 沙箱限制的进程。提案路径禁用 Pi 工具。所有路径禁用 Pi 自带的会话保存。提案与反馈每轮限时 20 秒，提案自请求起 60 秒内有效。[Core](src/core/proposals.ts)在确认和派发时核对绑定。反馈仅用于解释。工作台只把当前选中的兼容画布作为该动作的提案目标。每个工作区同时只接受一个待审提案。模型服务独立运行，不在 Pi 沙箱内。未配置 Pi 时仍可手动操作。

## 自动化回归

`npm test` 通过 [Node 汇总报告](scripts/test-budget.mjs)限制总量为 90 项，包含跳过项和动态生成项。超出上限即失败。单独运行文件用于定位问题，不能代替整套校验。视觉对照单独统计。

按上文配置本机 Pi 和 MLX。完整回归设置 `TAICHU_PI_MODEL_NAME=Qwen3-4B-Instruct-2507-4bit`。桌面测试串行运行。默认隐藏真实 Electron 窗口并保留后台绘制，仍需 macOS 图形会话。要观察界面，运行 `TAICHU_TEST_WINDOW=visible npm run test:visual`，也可在单测或 `npm run verify` 前设置同一变量。正常启动不受影响。用 `TAICHU_VISUAL_REF` 对比旧版时，旧版窗口可能仍会显示。

配置上面的环境并启动模型后，`npm test` 会运行[模型切换与失败恢复](tests/models.test.ts)、[连续对话与附件隔离](tests/chat.test.ts)以及[提案联调和故障注入](tests/pi.test.ts)。未配置时跳过需要 Pi 的用例，仍检查上下文、输入与保存格式。故障注入使用本地固定回复，只验证协议和拦截行为。

运行 `npm run test:core` 检查无界面路径。运行 `npm test` 构建正式代码并测试真实 Node 服务、CLI 和 Electron 窗口，需要图形会话。测试使用临时工作区，故障注入仅在测试子进程加载。

[Core](tests/core.test.ts) 检查单写、冲突、重发与恢复。[工作台](tests/workbench.test.ts) 检查导航、素材、布局和对话。[独立任务](tests/actions.test.ts) 检查预算、取消和回执核对。[工具回合](tests/tools.test.ts) 和 [MCP](tests/mcp.test.ts) 分别检查授权、实际派发与结果。

[历史产品决策](docs/Taichu-Plan-v1.md) · [技术实验](experiments/README.md) · [研发验证方法](docs/PStack-adoption.md)
