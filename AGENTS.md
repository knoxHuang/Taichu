# 太初

- 涉及范围或架构时，先核对本轮要求和相关决策。区分已确认的约束、历史基线与待评审提案。说明差异，避免把示例接口、技术候选或旧里程碑当成当前承诺。
- 给出验证结论时，写明实际跑到哪一层。隔离实验只能支持该条件下的结论。工具执行、框架行为和作品验收分开判断。
- 技术验证的源码、最小样例和复跑入口统一放在 `experiments/<主题>/`。优先复用同主题实验，在 [实验索引](experiments/README.md) 记录入口和依赖。运行时用独立临时工作区，生成物、凭据和本机依赖留在项目外。正式工程不得依赖、构建或打包实验代码。
- 未点名技能时，审查代码变更、排查故障、制作原型分别优先用 `taichu-code-review`、`taichu-diagnosing-bugs`、`taichu-prototype`。判断验收证据、评估 Agent 或 Skill 效果、核对验证资料时用 [taichu-verify](.agents/skills/taichu-verify/SKILL.md)。按任务选用，避免重复执行全局流程。

## Git 提交与版本管理

- 新提交遵循 Conventional Commits。标题写成 `类型(范围): 中文摘要`。类型和范围用小写英文，冒号后留一个空格。范围指受影响的模块，跨模块时可省略。每次提交围绕一个目的，摘要说明具体变化。保留既有提交历史。
- 按实际影响选类型。新增功能用 `feat(video): 支持逐集选择导出版本`，修复缺陷用 `fix(chat): 修复切换会话后草稿丢失`，性能优化用 `perf(core): 减少打开工作区时的重复读取`。仅改文档、测试、内部结构或构建时分别用 `docs`、`test`、`refactor`、`build`。其他维护用 `chore`。
- 任何类型的提交若破坏公开接口、命令或工作区格式的向后兼容性，须空一行，在提交尾部用 `BREAKING CHANGE: ` 说明影响和迁移办法。
- 桌面应用使用 `主版本.次版本.修订号`，发布标签为 `vX.Y.Z`。从上一个应用发布标签起汇总变更，按最高影响建议升版。稳定版遇到不兼容变更升主版本，兼容的 `feat` 升次版本，`fix` 和 `perf` 升修订号。其余兼容改动默认不发版。首次发布及 `0.x` 阶段由维护者明确版本号。
- 保留 M0 基座标签 `taichu-foundation-v1.0` 和[受信 Studio 开发契约 v1](docs/Taichu-Studio-SDK.md) 的独立标签 `taichu-dev-contract-v1`。不得移动或复用冻结标签。计算桌面应用版本时排除这些标签。契约 v1 的参考宿主为 Host 3。专业包的 `release` 按包独立递增。包的 `api`、`version`、`minHost`、工具版本和工作区格式版本按各自兼容性要求维护，不随应用升版。Studio SDK 独立分发时再确定其版本策略。
- 现阶段人工发版。用 [本地版本预览](README.md#本地版本预览) 的 `npm run release:preview` 查看建议，`npm run release:changelog` 生成私有草稿。日常提交不改应用版本号、不打发布标签。准备发版时核对目标提交、变更摘要、兼容性影响及 `npm run verify` 结果，列出跳过项。仅按维护者明确授权的版本和范围更新版本号、打标签或发布。公开仓库只接收独立脱敏快照，不推送原始历史、标签或私有草稿。

### 确认发版后自动生成 macOS 安装包

- 维护者明确确认桌面版本后，由 AI 更新应用版本、锁文件和更新日志，核对范围后单独在本地提交。对该提交执行 `npm run release:confirm -- vX.Y.Z <完整提交编号>`，由同一入口完成完整回归、DMG 打包、试装和本地打标签。不要单独调用 `git tag` 跳过打包。普通需求提交、预览和生成草稿不触发发版。
- 已有版本用 `npm run release:dmg -- vX.Y.Z` 从原标签重建。失败先排查，不移动标签，不覆盖已有安装包。交付时报告版本、提交、验证结果、DMG 路径、SHA-256 和签名范围。见[macOS 发版步骤](README.md#macos-本地发版与打包)。
- 发版流程默认只在本地执行。上传 DMG、校验文件或创建 GitHub Release 都需维护者另行确认具体版本和目标。脱敏源码同步授权不包含这些操作。不要把安装包、原始历史或本地标签推入公开仓库。

## AI 自动提交与公开同步

维护者已授权已绑定的原始仓库在每个独立需求验证通过后，自动创建一次本地提交，并向 GitHub 的 `knoxHuang/Taichu` 同步一次脱敏快照。由 AI 在任务内执行，无需逐次询问。用户本轮的范围和限制优先。纯咨询、评审、无改动或未完成的任务不触发。正式发版、创建或移动标签、发布安装包仍须单独确认。

1. 修改前从原始仓库根目录运行 `python3 tools/deliver.py start`，保存本会话的任务号。先查已有改动。每个需求使用独立任务号，禁止复用其他会话的任务号。用户限定不提交或仅本地时，不走自动同步流程。
2. 完成需求和专项验证后，运行 `python3 tools/deliver.py review <任务号> '类型(范围): 中文摘要' <文件> ...`。只列本任务的具体相对路径，包括新增和删除的文件。禁止批量暂存。逐行核对本地差异、新文件及脚本输出的公开补丁，检查他人改动、隐私、凭据和不可公开材料。脚本无法判断每一行的作者。归属不清时暂停交付，不清空暂存区，不覆盖他人工作。
3. AI 核对无误后运行 `python3 tools/deliver.py finish <任务号> <核对摘要>`。脚本在隔离目录执行 `npm run verify`，校验跳过项，重新核对变更，再提交本地、预览版本并从独立副本同步公开分支。不要并行跑其他桌面回归。内容变化后重新核对。验证、扫描或远端基线检查失败时先排查，不绕过检查。
4. 本地提交已生成而同步中断时，先检查待同步记录。用 `python3 tools/deliver.py retry` 核对远端并补做，不重复提交。远端分叉时停止，不强推、不合并私有历史。交付时报告本地与公开提交、验证结果和仍未同步的内容。

使用 Python 3.10+、Git、GitHub CLI、Gitleaks 8.30.1、本机 Pi 与 MLX，以及 [本地预览依赖](README.md#本地版本预览)。修改交付脚本时运行 `python3 experiments/engineering/delivery.py` 检查[本地模拟交付](experiments/engineering/delivery.py)。在 Git 私有目录下，`taichu-delivery/state.json` 记录已核对的公开分支提交和待同步状态，`taichu-delivery/verify.log` 保存最近一次回归输出。这些文件不随克隆传播。未绑定的副本不运行自动交付。禁止直接从原始仓库推送、把原始仓库设为公开副本的远端，或将发布凭据写进项目。

## 维护与验证

- 同类错误反复出现时，优先用模块边界、类型或现有检查阻止复发。用已知坏例证明能拦截，用正常例确认没有误拦。只把仍需判断的部分写进规则。
- 从业务要求独立推导预期。执行与校验若共享关键算法，须另有能检出该算法错误的样例。工具调用成功和模型自述都不能代替结果核对。
- 跨模块重构前固定公开行为，改后用相同输入复查输出、错误和副作用。涉及界面时保留视觉基线。明确列出有意改变的行为，单独验证。

## 能力与 Agent 接入

遵循[能力架构与接入边界](docs/Taichu-capability-architecture.md)。看[拼图对照](docs/Taichu-architecture-map.html)时区分普通对话、模型提案与本机 `/tools` 原生调用。分别核验工具清单、实际派发、执行读数和下一条模型请求。MCP 两个方向独立验收，默认关闭。

- 变更受信 Studio 公开行为前核对[冻结边界](docs/Taichu-Studio-SDK.md#冻结边界)和[验收记录](docs/Taichu-dev-contract-v1.md)。保留工程数据、版本和原号回执语义。只维护一条现行实现，清理失效代码。破坏性改动须说明新契约版本、受影响的包、迁移与回退办法。不要扩大旧授权或重写历史基线。
- 独立开发从交付套件的 [START.md](docs/Studio-START.md) 和 `node kit/scripts/team.js --inspect` 开始。SDK 提供公开事实，创建 Skill 只指导选择和验收。修改 SDK 时检查实际生成的套件与 npm 工程，第二个包只用交付件组装，不改宿主。
- Studio 在审核项 `draft` 中列出属性。Host 6 可选用 `aliases` 和 `deltaUnit`。测试补充与改口时同时核对操作方式和最终读数。用 `StudioProps.registerSelection` 注册当前可编辑选区，随工程、选区或本地修订变化注销。统一对话负责输入和确认。复用手动编辑和撤销，不自动保存，不加入全局工具。复跑[交接实验](experiments/README.md#studio-草稿交接)。
- 交接时在独立组装目录运行 `npm test` 和 `npm run test:saved`，再跑包的业务断言。新增公开工具需同步审核项与 `check.json`。不得用空工程检查代替实际调用。涉及宿主兼容时按[跨宿主复验](experiments/README.md#开发契约-v1-的跨宿主复验)核对冷启、旧数据、原号回执和退版。
- 创建或扩展能力包时优先用 [taichu-create-capability](.agents/skills/taichu-create-capability/SKILL.md)。先查已有动作。只缺方法就组合已有动作或写 Skill。确需新操作时再定义动作、权限和验收样例。生成草案不授予安装、执行或发布权限。
- 按[可执行能力的最小约定](docs/Taichu-capability-architecture.md#可执行能力的最小约定)接入。包提供专业判断和确定性计算。工具说明写清用途、参数含义和副作用，易混参数注明单位、范围、缺省值或选项。让模型只填业务参数。新增同类能力应复用已有注册与派发路径。
- 可编辑能力要验证人工接管和交回。分别在确认前和工具回执后手动修改，检查下一轮的起始读数和实际结果。可撤销的预览应回到手调值。已过期的回执不能作为当前状态。区分已保存工程、未保存的选区和实时控件。用受控模型检查协议，用真实小模型另测选用和传参。
- 能力包定义业务动作（Action / Operation）及其输入输出、适用目标、副作用、权限和结果证据。手动操作、CLI、Agent Tool 与 MCP 入口共享同一动作语义和实现。按需提供视图、资料和 Skill。无需为每个包单建 MCP 服务。
- 复用 Core 的注册、授权和派发机制。Agent 适配器把获准的动作描述转换成工具。按工作区、目标和就绪状态筛选。Skill 说明如何组合工具，不能扩大权限。不要在对话路由、通用提示词或 Agent 适配器逐项硬编码业务动作。
- 外部数据进入系统时解析并收窄类型，内部复用已验证的结构。执行前仍要复核目标、版本、授权和请求身份。切换、撤权或停用后，旧请求不得覆盖新状态。依据真实状态或产物回读报告结果。区分预览、保存和发布。用第二个同类动作检查接入成本，明确仍需修改的公共代码。

## 正式工程的按需入口

先看本次目标对应的一行。路径相对 src/。只在契约变动时继续跟到调用方。模块间依赖由 tests/architecture.test.ts 检查。

| 工作 | 从哪里开始 | 相关回归 |
|---|---|---|
| 首页、输入、消息、草稿 | renderer/chat/ 下的 Welcome、Composer、Chat、useChat | chat、desktop |
| 搜索、导航、标签页、素材 | renderer/SidebarSearch.tsx、main.tsx 的 pages、ui/EditorTab.tsx | polish、workbench |
| 会话列表、重命名、置顶、归档 | renderer/chat/ 下的 ThreadList、useThreadActions，renderer/settings/ArchivePage.tsx、desktop/archives.ts、shared/threads.ts | polish、chat、contracts |
| 设置、工作区指令 | renderer/settings/ 下的 GeneralPage、useInstructions，desktop/bridge.ts | desktop、chat |
| 模型配置与连接 | desktop/modelManager.ts、mlx.ts、modelService.ts、core/modelSession.ts、shared/piRuntime.ts | models、pi |
| Agent 回合与 Pi 适配 | core/agent/turn.ts 筛选本轮工具，core/agent/pi/ 下的 rpc、response、tools 处理进程、文本回执和工具事件 | tools、rpc、piLifecycle |
| 原生工具、能力目录、MCP | core/operations.ts、editorOperations.ts、toolCatalog.ts、mcpPolicy.ts、mcpClient.ts、src 根目录的 mcp.ts | tools、mcp、rpc |
| 对话历史、画布提案 | core/chatPrompt.ts、chat.ts、canvasProposal.ts、proposals.ts | chat、pi |
| 动作授权、预览确认、撤权 | core/commands.ts、workspaceHost.ts、viewRevocations.ts、desktop/chatEditorBridge.ts | consent、tools、actions |
| 工作区读写与断线恢复 | shared/manifest.ts 校验、core/store.ts 写入、shared/client.ts、desktop/workspaceConnection.ts | core、desktop |
| 能力包、控件、产物 | shared/controls.ts、core/registry.ts、providers.ts、execution.ts、artifacts.ts、desktop/publications.ts、renderer/extensions/ | dependencies、extensions、workbench |
| Studio 包、工程与 SDK | studio.ts、core/pack.ts、core/studio/、shared/studio.ts、desktop/studios.ts、renderer/ui/StudioSlot.tsx。组装入口在仓库根目录 scripts/ 下的 assemble.ts、studio-sdk.ts、team.ts | architecture、studio、extensions、独立组装目录的 test:saved |

- 运行 npm run test:fast 检查边界和局部契约。运行 npm run typecheck 检查正式类型。单测用 node --test tests/名称.test.ts。涉及桌面时先 npm run build。交付前运行 npm run verify，检查跳过项。详见 [开发入口](README.md#开发入口)。
- 测试总量上限为 90 项，以 `npm test` 的 Node 最终汇总为准，含跳过项和动态生成项。优先在同一场景补充断言。新增独立项要说明能捕获哪种独立故障。不要隐藏子用例、合并无关场景、放宽断言或自行上调上限。
- 业务协议在 shared/protocol.ts。工作台只导入 desktop/bridge.ts 的类型，通过 window.taichu 调用桌面。不要让模型输入、工作区、渲染进程提供脚本或票据。Core 负责写入、权限复核和发布。
- 页面优先复用 renderer/ui/ 与既有业务组件。样式入口及层叠顺序在 renderer/main.tsx。能力接入测试先看 tests/support.ts 的 controlHost 和 actionHost。测试替身放 tests/fixtures/，只在临时副本登记。
