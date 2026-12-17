# 太初基座开发契约 v1 冻结记录

**2026-12-17 已冻结。** 本地 Git 附注标签 `taichu-dev-contract-v1` 固定本次验收的源码、实验和文档。受信专业包在已验收的 L2 范围达到 A 级，可以独立开发、测试和演进。正式接入仍需维护者审核与静态构建。

[契约正文与开发指南](Taichu-Studio-SDK.md) · [公开类型](../src/studio.ts) · [测试接口](../scripts/studio-test.ts) · [复跑索引](../experiments/README.md#开发契约-v1-的跨宿主复验)

## 版本与边界

| 对象 | 本次确定的范围 |
|---|---|
| 开发契约 v1 | 受信 Studio 的清单与审核、同包类型共享、视图与确认、只读工具、任务与撤权、工程版本、单文件交付、错误和交接测试。以标签中的开发指南和公开入口为准。 |
| Studio Host 3 | 当前参考实现。Host 2 只支持经验证的共同运行能力和同格式回退。要求 Host 3 的包回退时须换回兼容包。 |
| 桌面应用 | `package.json` 仍为 `0.1.0`。本次不创建应用发布标签，也不发布 SDK 或专业包。 |
| 专业包 | 正式[受审名单](../scripts/reviewed-actions.json)只有 VideoPack。正式包的 api、version、release 为 1，minHost 为 2。GamePack 和两轮盲测的新增功能只在副本中登记。 |
| 数据 | 工作区清单 v1，媒体包工程库格式 1，数据包工程库格式 2。更换类别或遇到未知格式时拒绝打开。没有自动迁移、降级或跨文件原子性承诺。 |
| 历史基座 | `taichu-foundation-v1.0` 的附注对象为 `d2bf0aa`，目标提交为 `d88ebec`。其 [M0 验收](M0-testing.md)范围保持不变。 |

本次冻结不承诺第三方代码隔离、动态安装、跨包写事务、全局对话自动识别专业选区或引擎源工程写回。验收覆盖工具读数、框架状态与文件回读，不能推导出真人开发效率、模型选用准确率或作品质量。

## 从问题到验收

1. **[改造前评估](Taichu-L2-assessment.md)** 固定在 `e6f3b3a`。当时结论为 C。删除专业包、用第二个动作扩展、换模和 JSON 退版的反例均保留在[历史实验](../experiments/engineering/independence/README.md)。
2. **[P0 改造](../experiments/engineering/independence/p0/README.md)** 让宿主按实际模型依赖复核代次。统一包归属与静态组装。提供开发套件及分权 JSON 交付。第一轮盲测在 Host 2 完成超长镜头查询与单侧调参报告，发现错误语义和空工程测试不足，评为 B。
3. **Host 3 收尾** 在规划边界把输入校验异常映射为 ACTION_INPUT，单次 CLI 失败回传一个 JSON 对象，测试代码读取 StudioError.code。工具声明与实存测试分开。跨版本驱动保留旧宿主的失败及新宿主的通过条件。
4. **第二轮盲测** 使用两名未继承父对话的独立 Agent。各自仅获本包、公开文档、测试样例和预编译宿主。视频团队实现连续短镜头片段检查，游戏团队实现多速度试算及 JSON 另存。两队均未改宿主。漏登记和错版本都被测试拦截。独立目录及访问指令不能证明系统级隔离。未做外部真人盲测。
5. **发布边界** 视频团队的开发副本仍用 release 2，新工具可在 Host 2 运行。若将其作为新版本交付，需另行递增 release 并审核。游戏团队的试算版为 release 3、minHost 3，Host 2 已拒绝该构建。两者均未随本次冻结进入正式名单。

## 冻结复验

在 macOS、Node 24.15.0、锁定依赖和独立临时工作区复跑。正式输入包括 src、scripts、tests、应用清单、锁文件和 TypeScript 配置。比对 217 个文件的 SHA-256，确认测试输入与 Git 中的正式工程相同。提交 `4d3187a` 汇集本次正式实现，`879834b` 汇集实验入口。最终冻结提交以标签解析结果为准。

| 入口 | 关键观察 |
|---|---|
| `npm run verify` | 类型检查与生产构建通过。90 项通过，0 失败、0 跳过，30 张 PNG 全部匹配。使用本机 Pi 与 MLX。上次放行评估曾出现窄窗口快捷菜单多出换行，原断言连续三次复测及两轮完整回归均通过，首次原因未确定。 |
| `npm run test:fast`、`npm run typecheck:host` | 13 项快速检查通过，0 跳过。基座类型检查通过。完整 verify 仍覆盖视频专项。 |
| `npm run studio:sdk` 与组装目录 `npm run test:saved` | 正式视频包独立构建。保存合成工程，核对并调用 video_summary、video_check、video_episodes，原状态不变。 |
| [双包与恢复](../experiments/engineering/independence/p0/run.mjs) | 空宿主、单包、双包、换模、撤权、坏文件和中断恢复通过。两组各 80 帧高度与 Godot 对照通过。真实 Pi 配固定回环响应。没有将固定回包计为模型推理。 |
| [跨宿主复验](../experiments/engineering/independence/v1/run.mjs) | Host 2 复现非法输入报 IO、两行错误及空工程测试漏报。Host 3 拒绝漏审、错版本、错效果和过高 minHost。缺样例时声明检查通过，严格交接检查拒绝。业务码及真实 I/O 错误各自符合预期。 |
| [两队联合复验](../experiments/engineering/independence/v1/teams.mjs) | 从交接包提取专业源码和审核项，用冻结实现重新组装。实存调用 5 项视频及 2 项游戏工具。阈值 63 时第 2 集命中 1–2、6–8、10–11 镜，合计 63、92、3 帧。两侧各 6 个速度的查询、落盘、重放与摘要一致。只增加两份任务与产物，场景、修订和原版本不变。 |

同一工程按 Host 2 → 3 → 2 → 3 冷启动，每次检查新的 epoch。Host 2 生成 East 439，Host 3 生成 West 540。回退再升级后两份交付物的 SHA-256 分别仍为 `0b64faaed7e46660ba8cc07d6f0028cf46d59750873cc600996beae736047af1` 和 `00bc4cf58376d8a73ad5be2d3122c1cc30540ccdb46816061748f4c67b08805d`。旧工程、任务数、原命令回执和工具读数同步核对。

## 复跑和后续变更

用 `git rev-parse 'taichu-dev-contract-v1^{commit}'` 查冻结提交。用 `git show taichu-dev-contract-v1:docs/Taichu-Studio-SDK.md` 读取当时契约。按[实验索引](../experiments/README.md#开发契约-v1-的跨宿主复验)复跑。外部原始证据归档为 `Taichu-Contract-v1-evidence.zip`，SHA-256 为 `5bf5da1b16e594b5f92b48eac2c413ba84a65783c4a9c1b3e03d0cdd85d59f08`。该归档记录冻结前的放行评估。输入 ZIP 的摘要由各驱动单独校验。归档、模型、工作区和日志保留在 Git 外。

后续变更先用冻结包和相同输入回归。若改变 v1 的既有含义，需另行评审版本、迁移及回退，保留本标签。应用发布、包发布及对外推送均须独立授权。
