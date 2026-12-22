# 太初基座开发契约 v1 · 受信 Studio 开发指南

**2026-12-17 已冻结**　Git 附注标签 `taichu-dev-contract-v1`，参考实现为 Studio Host 3。开发套件含预编译的 Core、CLI、Electron 启动入口、工作台及类型声明。每个团队只需自己的包、套件和审核配置。正式接入沿用受信源码审核与静态构建。

## 冻结边界

本契约面向同一组织内经审核的专业包团队。v1 固定以下入口的公开类型和可观察行为。开发者可以独立编译、调试、测试和演进专业包。正式构建名单、信任配置和发布由维护者掌握。

| 入口 | v1 承诺 |
|---|---|
| 静态组装 | 清单和审核声明、依赖与类型归属、包内源码入口、最低宿主版本检查。受审声明生成 Core、桌面和视图绑定。 |
| `taichu/studio` | 包的解析与计划、任务 IO、状态和版本引用、视图生命周期、原生确认策略、只读工具和错误码。包定义领域对象、业务参数和专业验收。 |
| `window.taichu.studio` | 以工作区、进程、包代次和工程修订绑定读写。相同命令按原号核对。保存、候选、采纳和另存各自有独立结果。 |
| CLI 与 `taichu/testing` | 单次命令的结构化回执、测试宿主、`StudioError.code`、工具登记及保存后检查。异步任务另查终态。 |
| 工程与交付 | 同格式历史重开、版本回读、撤销与重做、按摘要核对及单文件不覆盖。按类别区分媒体和 JSON 权限。 |

冻结不覆盖宿主内部模块路径、数据库表、Pi 私有事件、完整应用状态、界面布局、专业包的具体业务工具和创作效果。第三方安装、动态加载、全局聊天直接修改专业选区、跨格式迁移和多文件原子交付均不在 v1 内。

后续兼容扩展应允许现有包按原声明运行，不扩大既有授权。删除或收窄已承诺的输入、改变结果含义、提高必需权限或破坏既有工程回读时，先提出新契约版本和迁移办法。保留 v1 标签及原验收样例，禁止用新预期覆盖旧基线。

## Host 12 的需求确认

受审新建入口可在 `scripts/reviewed-actions.json` 设置 `create.confirmBrief: true`。模型选中入口后，宿主展示原始需求。用户确认后才调用包准备提案，保存仍需要确认提案。退出或编辑需求时保留原工程状态。VideoPack release 12 使用这条路径。核对见[首次短剧流程实验](../experiments/pi/creation/flow.html)和[真实桌面走查](../experiments/pi/creation/series.mjs)。

## Host 11 的多工程

VideoPack 的审核项 `create.multiple` 开放同一工作区的新建入口。首次保存沿用原工程库，新增短剧使用宿主生成的 `projectId`。工程模型和业务动作沿用各包实现。新增工程各自保存版本、素材、任务和创建会话。

桌面动作、读取和回执查询用 `StudioScope.projectId` 指定新增工程。CLI 使用 `taichu studio <目录> <包名> '<操作 JSON>' --project <工程 ID>`。包清单的 `projects` 列出新增工程 ID，旧调用省略 ID 时仍指向原工程。旧 CLI 或 MCP 的只读工具名称也继续指向原工程。新增工程从 Host 11 读取。回退到旧宿主时使用对应旧版包，通过原工程路径检查数据和回执。

## Host 10 的文字提案与视频模型配置

首页把当前工作区已审核的新建入口交给模型。经 Magpie 等文字路线时，模型根据用户消息的目的选择入口，也可以直接继续普通对话。引号或措辞不决定是否触发。模型提案仍由宿主核对，原用户请求由包解析。保存与制作分别确认。

Studio 可在首份提案读取 `create` 上下文中的 `remote` 和 `services`。可选的 `checkServices` 接收宿主提供的本机视频就绪检查，用于反映当前依赖状态。它不会执行生成。任务可用 `StudioIO.checkLocalVideo` 在实际提交前复核宿主绑定的端口并取得服务版本。既有任务与存储契约可继续使用。

桌面专项可运行 `npm run build` 后执行 `node --test experiments/pi/creation/remote.mjs`。默认使用本机 Pi 和受控回环模型，检查普通对话、拒绝、两次确认、工程修订、原会话任务卡、FFmpeg 合成和播放。设置 `TAICHU_CREATION_SOL=1` 时经本机 Magpie 发送一条合成短剧请求给 Sol 6.2，测试工作区与输出均在临时目录。

## Host 9 的 Studio 对话与制作任务

Studio 可通过 `StudioProps.conversation.register` 把操作范围、发送回调和任务卡接到统一对话。注销函数随挂载和可见性清理。发送回调沿用桌面 Studio 方法和批准策略。`StudioCall.conversation` 可以把任务关联到一条会话，以及已有消息的位置。引用随任务记录回读，实际执行仍以方法参数、工作区和工程修订为准。使用此接口的包设置 `minHost: 9` 并递增 release。

## Host 8 的新建后继续制作

受信包可以在 `create.next` 登记一个已有的制作方法。`StudioPack.create` 可随工程和摘要返回 `next: { method, args }`。方法必须与审核项一致，参数只描述业务目标。使用该扩展的包设置 `minHost: 8` 并递增 release。

Core 首次保存并回读后，工作台按原工作区、宿主代次、包代次和实存修订请求该方法。方法必须已有桌面制作策略并提供确认说明。桌面在实际派发前另行确认，不沿用新建批准。切换工作区、模型或批准策略会使未派发的旧请求失效。拒绝制作时可以保留刚保存的工程。任务走已有的 Studio 回执、查看和采纳入口。

## Host 7 的首页新建工程

受信包可在审核声明增加 `create: { description }`，并在 `StudioPack` 实现可选的 `create(text, context)`。增加声明时递增包 release，设置 `minHost: 7`。旧包沿用原声明。契约 v1 的已保存查询、手动入口、票据和工程格式继续使用原约定。

1. 描述哪些创作请求适用，及必要信息和默认值。只在有持久工作区、包已启用并就绪、允许写入且无已有工程时提供动作。
2. `create` 收到用户原文。缺项时返回 `{ question }`，信息充足时返回 `{ project, summary }`。摘要要展示默认值和将保存的内容。可通过 `context.ask(system, prompt)` 拟稿。准备过程不写文件或调用外部服务。
3. Core 发起逐次确认，随后复用 `save`，固定首次保存修订为 0。打开 Studio 前回读验证保存内容。取消、拒绝或目标变化会挡住旧确认。
4. 新建动作只向本机 Pi 的首页对话提供。CLI、MCP、已有工程只读工具与选区预览沿用原有范围。搭接第二个包和真实桌面验收见[实验索引](../experiments/README.md#host-8-首页新建与草片续做)。

## Host 6 的草稿澄清与改口

Host 6 增加可选的属性别名 `aliases` 和增减单位 `deltaUnit`。声明新字段时需要 `minHost: 6`。参见[独立开发指南](Studio-START.md)。旧包可沿用原有声明。工具第 2 版、存储格式和冻结契约 v1 均保持不变。回退到 Host 5 时使用原包和原审核声明。

当前选区内，Core 只保留尚未完成的属性、操作方式和数值。下一条消息只有补充缺项才沿用它们。新的完整命令单独解析。即使两个算法最终值相同，模型请求的属性、方式和数值仍须全部匹配。只有在用户确认后才应用。选区重新注册时旧问题失效，即使回到相同读数也不能继续。跨宿主重开只保留正常的会话记录，不恢复待答状态。

## Host 5 的统一对话与选区

受信 Studio 契约 v1 仍以 Host 3 为冻结基线。Host 5 将冻结范围外的草稿扩展升级到第 2 版。删除 Host 4 的 `StudioProps.draft` 和独立输入框。未使用草稿扩展的包无需迁移。原工程格式、命令回执和已保存查询保持不变。

1. 迁移 VideoPack、播客样例和其他使用旧扩展的包时，递增包的 release，标注 `minHost: 5`。将 `draft` 对象改为带唯一属性 id 的数组。读权限数据包不能声明草稿修改。
2. 通过 `StudioProps.registerSelection` 注册可编辑对象。返回的注销函数随选区、本地修订和授权变化执行。见[独立开发指南](Studio-START.md)。在 kit 父目录执行 `node kit/scripts/team.js --inspect` 查看工具版本和接入入口。创建 Skill 随套件和独立 npm 工程交付。
3. 关联选区的本机工具轮只开放 `read_draft` 和 `adjust_draft`。只读轮去掉后者。模型用 property 选择一个当前可用属性，按显示单位传值。工作台在对话中显示差异并等待确认。桌面按原请求和变更内容核对，Core 回读全部绑定值。试调不触发保存。CLI 和 MCP 不开放草稿工具。
4. 继续用 `tools` 与 `check.json` 检查已保存查询。用[真实桌面](../experiments/README.md#studio-草稿交接)验收修改、拒绝、失效和保存。回退时关闭现有进程，换回原宿主及对应的旧版包，核对旧工程与原号回执。

## 独立 npm 工程

基座团队在安装锁定依赖后，从太初根目录执行下列命令。当前提供 VideoPack 模板。开发团队只需收到生成的整个 `VideoPack/`，可将它移动到其他目录。不要分发本地的 `node_modules/`、`.studio/` 或工作区。

```sh
out=$(mktemp -d /tmp/taichu-project.XXXXXX)
npm run studio:project -- videopack "$out/VideoPack"
cd "$out/VideoPack"
npm ci
npm run typecheck
npm test
npm run test:desktop
```

1. [工程说明](../studios/videopack/README.md)随包交付，包含 CLI、桌面调试、依赖变更和回退方法。只编辑 `packs/videopack/` 和工程根目录的声明、测试。每次构建重新生成 `.studio/`。工作区另存。
2. `vendor/taichu-*.tgz` 是本地开发依赖。它包含预编译宿主、类型、资源、组装器和测试接口。开发标识 `0.0.0-dev.h<内容摘要前缀>` 用于区分构建，不能据此判断兼容性或发布顺序。契约 v1、Host 3、应用版本和包 release 分开管理。
3. SDK 通过 `peerDependencies` 约束共享运行环境。VideoPack 自行声明画布库等直接依赖。导出时复用太初的锁定版本，随后在独立工程维护自己的锁文件。安装和构建检查压缩包与锁文件的 SHA-512 是否一致。该检查依赖可信的锁文件，不能认证分发者。
4. 仅本地审核配置参与开发组装。回到太初集成前，要单独复核代码、依赖、审核声明和版本。正式名单、正式源码和应用构建流程保持独立。当前没有自动回灌或发布。

## 独立交付与回集成

1. 专业团队按[升级与打包说明](../studios/videopack/README.md)生成候选包。SDK 升级时保留原包源码，使用同一工程副本检查升级和回退。切换前关闭旧进程，不跨格式退版。
2. 候选包包含 `src/` 下的专业源码、`review.json` 和描述文件 `package.json`。其中 `studio` 记录 release、契约版本、构建宿主、SDK 版本及摘要和直接依赖的版本及摘要。npm 打包使用的 `0.0.0-r.<release>` 只用于满足工具格式。业务发布号仍由清单决定。
3. 太初维护者核对来源和 SHA-256，按包 ID 和 release 检查是否已有不同摘要。审核源码、权限、工具与新增依赖。用宿主自己的锁文件核对直接依赖，用自己的审核声明对照申请。不要让交付物覆盖宿主的配置、脚本或审核记录。
4. 从干净副本静态组装。切换前后检查工具目录、工程历史、任务重放及媒体摘要。回退时整体换回上一组源码、审核声明及锁文件。运行完整桌面回归。

### 宿主维护者命令

在太初仓库根目录运行。需要 Python 3.10+、Node 24.15+、npm 和项目构建环境。交付包放在仓库外。`pkg` 指向收到的 tgz，`expected` 是维护者通过可信渠道核对过的 SHA-256。不要直接采信包内声明或把命令输出自动传给锁定命令。

| 操作 | 命令 | 影响 |
|---|---|---|
| 只读审核 | `npm run video:review -- "$pkg"` | 对照本地源码、宿主审核项和依赖，显示差异、发布号、SDK 和摘要。不执行包代码，不改锁。 |
| 重建当前版本 | `npm run video:integrate -- "$pkg" --out "$out"` | 只接受当前锁定的摘要，输出新副本。 |
| 锁定或恢复较新版本 | `npm run video:lock -- "$pkg" --sha256 "$expected" --out "$out"` | 重新检查、构建、实调成功后更新当前发布号，并保留历史记录。 |
| 回退 | `npm run video:rollback -- "$pkg" --sha256 "$expected" --out "$out"` | 只接受历史中已登记的较早版本，重新验证后切换。 |

1. 先检查来源、代码和变更范围。审核对照的是当前检出源码。若本地源码已变化，另与上一份可信交付包比对。新增导入或工具时由维护者修改 [reviewed-actions.json](../scripts/reviewed-actions.json)。用太初的 npm 配置独立锁定所需依赖，再次审核。宿主不会从交付包自动授予权限或安装它指定的依赖。
2. 构建操作前执行 `out=$(mktemp -d /tmp/taichu-video.XXXXXX)/app`，每次使用新目录。命令排除本地四处视频实现，写入核对过的专业源码，执行 npm ci、类型检查、静态构建和真实 Core、CLI 实存检查。供团队使用的 SDK 和实验驱动都不参与应用运行。
3. 正式交接时，先按[开发入口](../README.md#开发入口)准备图形会话、本机 Pi 和 MLX，给构建命令追加 `--verify`。它还会准备 Electron 并执行完整回归。失败或跳过时停止。以退出码和输出目录的 `integration.json` 确认成功。只有回执中的 `verify` 为 true 时才完成了完整回归。失败副本仅供排查。
4. [版本锁](../integration/packs.lock.json)按发布号保留交付包摘要、最低宿主版本和构建 SDK 身份。同号不同内容及向历史空档补登记都会被拒绝。保存各版原始 tgz、审核声明与宿主 npm 配置。回退前先恢复对应审核声明和依赖配置，保留完整版本锁。关闭旧进程，用工作区副本检查历史及交付回执。

命令约束本地交付流程，日常源码开发和构建不需要 tgz。它们不会覆盖仓库中的视频实现、在线安装、发布或认证发布者。交付包限受信团队，压缩文件和展开后的 tar 各限 32 MiB，最多 2048 个普通文件。只接受规定目录中的文本源码和清单。见[隔离复跑入口](../experiments/README.md#videopack-升级回退与回集成)。

## 从交接包开始

在解压后的根目录执行。需要 macOS、Node 24.15+ 和 npm。Electron 首次使用需要已有二进制缓存或可访问安装源。视频制作还需要 FFmpeg、ffprobe 和所选制作工具。验证基本读写不需要模型或付费服务。

```sh
(cd kit && npm ci)
out=$(mktemp -d /tmp/taichu-team.XXXXXX)
node kit/scripts/team.js review.json packs "$out/app"
npm --prefix "$out/app" test
npm --prefix "$out/app" run test:saved
```

1. `kit/` 是开发套件。`packs/<id>/` 下是可编辑源码。`review.json` 是这次本地构建用的审核声明。组装时父目录必须存在，输出目录必须尚未创建。输出通过符号链接引用本机套件依赖。不要把输出当作独立安装包。改包后重新组装到新目录。
2. `npm test` 在组装目录运行。它检查空工程及审核声明。有 check.json 且允许写入时还做实存实调。交接时运行 `npm run test:saved`，缺少样例或没有写权限会明确失败。两者均启动临时 HOME、真实 Core 和 CLI，完成后关闭。工作区目录或模型输出不能提供代码。只组装可信任的开发输入。
3. 交接包附带 `contract.mjs` 时，执行下列检查，随后启动桌面。选择新工作区。重复使用同一工作区前，先关闭上一版桌面和 Core。

```sh
cp contract.mjs "$out/app/"
(cd "$out/app" && node contract.mjs)
npm --prefix "$out/app" run cli -- init "$out/work"
TAICHU_PI_DIR=disabled npm --prefix "$out/app" start -- "$out/work"
```

若从未初始化的目录直接启动，先执行 `npm --prefix "$out/app" run cli -- init "$out/work"` 或在桌面内新建工作区。调试 CLI 可进入组装目录执行 `node --inspect dist/cli.js tools "$out/work"`。包内委托需配置本机直连 Pi 1.10.0 及本地模型端口，不要设置 disabled。

## 基座团队生成套件

在太初仓库根执行 `out=$(mktemp -d /tmp/taichu-kit.XXXXXX)`，再执行 `npm run studio:sdk -- "$out/release"`。生成目录必须尚不存在。`release/kit` 只含宿主与工具，`release/packs` 含已登记的专业源码，`release/review.json` 可取对应条目组成单包名单。分发时只提供目标包及获准依赖，保留原有锁文件。可用空数组构建空宿主。

开发包的相对目录与正式 `src/` 对齐。集成时把经过审核的文件归入对应目录，在 `scripts/reviewed-actions.json` 登记，重新构建并重启。团队测试不能自动改变正式名单。无需修改工作台主路由、通用提示词或 Pi 适配器。

## 契约

| 包内路径 | 责任 |
|---|---|
| `core/packs/<id>/manifest.json` | id、action、api、version、release、minHost、requires、kind=studio、permission=project、input=document、output、标题和描述。不可含脚本入口。 |
| `core/packs/<id>/index.ts` | 默认导出 StudioPack。parse 校验完整工程，plan 按方法和参数返回工程变更、追加记录或异步任务，tools 返回有界只读操作。 |
| `core/packs/<id>/check.json` | 开发验收使用。project 是可直接传给 save 的完整测试文档，queries 是所有公开工具名到一份合法参数对象的映射。只放合成数据。 |
| `shared/<feature>.ts` | 可选的包内共享类型。默认只限同包 `import type`。运行时函数须单独审核。 |
| `renderer/<feature>/view.ts` | 默认导出 StudioView，提供标签、图标、标题提取与编辑器。按工作区、epoch、包代次和工程修订绑定请求，切页处理 visible，释放监听，报告脏状态。 |
| `desktop/<feature>Policy.ts` | 默认导出 StudioPolicy。按方法说明影响、目标和批准内容。真实路径与凭据留在宿主。 |

使用 `import type { StudioPack, StudioView, StudioPolicy, StudioState } from 'taichu/studio'`。同入口导出 `activeJob`、`assetUrl` 和 `jsonAssetLimit`。编辑器通过 `window.taichu.studio(scope, call?)` 提交请求。宿主只向视图的 `s` 提供 workspaceId 和 epoch。当前 VideoPack 的既有相对导入由套件的同层声明和编译模块解析。不要依赖其他宿主内部文件。

`review.json` 为数组。`id` 和 `action` 与 manifest 一致。新包用包 ID 作为 action，视频的历史前缀受保护。`feature` 决定策略、共享文件和视图路径。`imports` 列出允许 Core 包直接引用的外部模块。`sharedRuntime: true` 仅供已审核的跨层纯逻辑。`tools` 必须列出全部公开工具的 name、version 和 read 效果。漏登记会令整组在运行时失效。建议每项查询均核对实际工具清单、正常读数和越界输入。

- `api` 与 `version` 当前均为 1，保持已有命令去重语义。`release` 是独立递增的正整数发布号。`minHost` 是最低运行宿主版本。以交付套件的 `studioHostVersion` 为准。未支持的版本在组装时拒绝。改变工具语义另行更新工具版本并复审。
- 模型仅填写业务参数。Studio 在已确认的任务中调用 `io.ask` 或 `io.consult`。模型代次从排队开始计算，子步骤共享。模型切换后，旧结果不能继续提交。`provider` 用于标注来源。按原号核对外部结果未知的任务，禁止自动重发。
- `ready` 表示任务有结果。采纳前由包复核对象、输入版本、结果和业务条件。宿主检查授权、来源、修订及命令身份。保留工作区级与工程级修订的区别。相同命令号重放时必须保留原方法、参数、基线及文件目标。
- 媒体包声明 `output: "media"`。媒体服务、原生选择和流播受 StudioPolicy.media 控制。数据包声明 `output: "data"`，并在审核配置指定 `data` 为 `read`、`write` 或 `export`。read 只读已有工程和版本，write 增加工程及产物写入，export 再允许单文件另存。任何一档都不开放媒体配置、导入、流播和批量交付。
- 数据任务在 `io.dir` 写入一份 UTF-8 JSON，最多 65,536 字节。用 `io.put(path, { kind: 'data', ext: 'json', name: 'scene.json', origin: 'Arena' })` 取得摘要，作为 `{media: id}` 返回。业务格式、对象和单位由包验证。宿主核对语法、摘要、授权、不可覆盖和原号回执。`checkDelivery` 缺少回执时先核对目的文件。
- 媒体工程使用分包库格式 1，数据工程使用格式 2。一个包只选择一种产物类别。已有工程换类别会收到 VERSION。没有自动迁移或降级。不要删除或覆盖原目录。回退前关闭进程并保留整份工程副本，必要时用同一格式的只读构建核对。

## 版本和支持边界

包清单的 api 和 version 仍为 1。Host 版本从 kit/package.json 的 studioHostVersion 读取。开发契约版本、桌面应用版本、宿主版本、包 release、公开工具版本和磁盘格式分别管理。声明 minHost 超出当前宿主会在组装阶段被拒绝。历史标签 `taichu-foundation-v1.0` 仅指 M0 基座。

开发副本可沿用原包 release。新包发布前须与上次发布的 manifest 对照，递增 release。组装器只检查正整数，不掌握发布历史。功能测试通过不代表发布号已经获准。仅测试代码调用新版 SDK 不要求提高运行时 minHost。

| 组合 | 支持范围 |
|---|---|
| Host 12 | 支持审核项选择需求确认。VideoPack release 12 使用该扩展。 |
| Host 11 | 支持显式工程 ID 和按审核项创建多部作品。VideoPack release 11 使用该扩展。 |
| Host 10 | 支持文字路线的新建提案和本机视频模型设置。VideoPack release 8 使用该扩展。 |
| Host 9 | 可在统一对话中提交 Studio 委托并阅读关联任务。VideoPack release 7 使用该扩展。 |
| Host 8 | 允许在新建确认后请求独立制作确认。VideoPack release 6 使用该扩展。 |
| Host 7 | 首页可确认并首次保存 Studio 工程。VideoPack release 5 使用该扩展。 |
| Host 6 | 允许属性别名与增减单位。VideoPack release 4 需要 Host 6。 |
| Host 5 | 统一对话草稿扩展第 2 版。VideoPack release 3 和播客样例 release 2 需要 Host 5。 |
| Host 4 | 历史单属性入口。VideoPack 开发版 release 2 需要 Host 4。原媒体工程库格式 1、数据工程库格式 2 和保存回执不变。回退时使用旧宿主对应的包。 |
| Host 3 + minHost 2 的包 | 支持现有类型、只读工具、Studio 任务、媒体或 JSON 交付。缺 check.json 仍可组装及检查声明，须补样例才能通过交接。 |
| Host 3 + minHost 3 | 可使用新宿主行为。依赖新运行时导出或规划校验语义的包应声明 3。 |
| Host 2 | 只作为上一代运行宿主和同格式回退目标。只运行兼容 Host 2 的包。没有 Host 3 的测试接口与统一错误保证。Host 1 和未来版本未列入支持范围。 |

同一工作区切换宿主前关闭上一版 Core、桌面和客户端，保留完整工程副本。新进程须核对工作区身份及新的 epoch。新旧宿主都必须支持所用包和磁盘格式。回退时若包已要求 Host 3，同时换回经过验证的旧包。没有跨格式迁移或降级保证。当前支持范围不包含动态安装、任意引擎工程写回或不受信扩展。

## 工具验收和回执

1. `tools(read, define)` 声明工具，业务读数放在执行回调内。工具在保存后才进入公开目录。新增查询时同步更新 review.json 的 name、version、effect 和 check.json 的 queries。新 Studio 内部方法不能自动成为公开工具。不要在样例中填密钥、真实工程或需外发的操作。
2. 开发套件核对编译产物的工具声明及审核清单，顺序可不同，名称、版本、效果必须逐项相等。缺项或不匹配会拒绝验收。实存检查先以修订 0 保存样例，再从真实 CLI 读目录，逐项调用，检查回执和前后状态。测试套件不判定业务答案，包团队须自行断言结果。只读部署使用同一包的获准临时可写构建做交接。
3. 在测试中先 `await host.call(id, 'save', project)`，再 `await host.checkTools(id)` 获取已核对的本包 `OperationSpec[]`。通过 `host.cli('call', name, JSON.stringify(args))` 得到 `{tool,version,effect,result,outcome?}`。result 的结构归包定义，outcome 仅在包提供分类时存在。工具目录上限 48,000 字节，回执上限 8,192 字节。
4. Studio 方法成功回执含 command、base 及方法对应字段。异步受理先返回 job，使用 `host.job(id, job)` 等待并检查 phase。failed、cancelled、unknown 是任务终态，不保证抛异常。测试辅助最多轮询 120 次，间隔 50 毫秒。超时不能推断任务失败。未知副作用先查原号。

## 参数与失败

Host 3 的单次 CLI 调用失败时以非零状态退出，stderr 为单个 JSON 对象。字段为 error、message，以及已确定的 command 与 base 等上下文。错误文案不稳定。测试辅助将业务回执转换成 `taichu/testing` 导出的 `StudioError`，读取 `code`、`detail` 和可选的 `command`、`base`。不要匹配 message、stderr 的行号或进程退出码。进程崩溃和通信超时不一定有业务回执。

| 情况 | 处理 |
|---|---|
| 业务参数非法 | 工具用严格 schema。Studio 的 plan 可直接用 Zod parse，或通过 `import { fail } from 'taichu/studio'` 调用 `fail('ACTION_INPUT')`。规划阶段冒出的 ZodError 归 ACTION_INPUT。持久数据解析与异步执行不套用此规则。 |
| 资源不存在或未获授权 | 资源缺失用 MISSING，拒绝用 DENIED。旧目标或撤权另见 CHANGED、DISABLED。 |
| 修订、重放、文件冲突 | CONFLICT 表示基线过期，ID_MISMATCH 表示同号异参，EXISTS 表示目标已存在。不要盲目重试。 |
| 文件或意外异常 | IO 是未分类故障的兜底。保留失败现场，不能推断一定是磁盘故障。业务错误应主动给出明确代码。 |

```js
// 在已创建的测试宿主上核对失败，不依赖文案。
import { StudioError } from 'taichu/testing'
await assert.rejects(
  host.cli('call', 'workspace_status', '{"unexpected":true}'),
  e => e instanceof StudioError && e.code === 'ACTION_INPUT',
)
```

## 编写自己的检查

把以下内容保存为组装目录的 `check.mjs` 并执行 `node check.mjs`。仅在开发套件提供测试入口。可在临时工作区使用 `call(id, method, args, ...cliFlags)`、`job(id, jobId)` 和 `cli(op, ...args)`。涉及真实模型、费用、文件选择和人工采纳时单独验收。

```js
import assert from 'node:assert/strict'
import { testHost } from 'taichu/testing'
const host = await testHost()
try {
  const [pack] = (await host.cli('open')).studios
  assert.equal((await host.read(pack.id)).revision, 0)
} finally {
  await host.close()
}
```

只支持受信开发团队。类型与静态导入检查不能隔离恶意代码。不得把外部来源的任意脚本放入受信宿主。
