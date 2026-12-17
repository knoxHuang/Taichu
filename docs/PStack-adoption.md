# 太初如何采用 PStack

> **研发方法记录。** 下文引用的旧路线和行号对应修订前快照。项目现已采用[方案 C](Taichu-Plan-v1.md)，M0 内部验证，M1 首次接入专业包。本文的 Codex 指研发工具。太初产品的 Agent Adapter 只支持 Pi。

**2026-12-15 更新。** 正式工程已具备运行和视觉对照入口。本轮更新了[项目规则](../AGENTS.md)和五个项目技能中的三个。[验证](../.agents/skills/taichu-verify/SKILL.md)区分工具链路与专业步骤的效果。[创建能力](../.agents/skills/taichu-create-capability/SKILL.md)要求独立核验业务结果。[代码审查](../.agents/skills/taichu-code-review/SKILL.md)检查重构前后的行为、视觉差异与重复错误。下方清单保留首次试用时的判断。

## 2026-12-14 首次试用

本次试用适用于太初开发者使用的 Codex。这里没有定义太初产品中随能力包发布的创作 Skill。

**建议先保留两条项目规则和一个验证技能。** 目前最值得复用的是固定反例、直接检查结果、讲清证据边界。一次对照里，现有规则也给出了正确判断。新增内容的价值在于别人可以用同一条命令复查。尚无依据将它推广到全局。

60 项中，18 项提取了局部做法，21 项沿用现有能力，8 项列为后续候选，6 项搁置，7 项不引入。优先考虑下一步补强现有的 code-review、diagnosing-bugs 和 prototype。

[项目规则](../AGENTS.md) · [taichu-verify](../.agents/skills/taichu-verify/SKILL.md) · [重连比对脚本](../.agents/skills/taichu-verify/scripts/check-replay.mjs) · [试验依据](#trials) · [完整清单](#catalog) · [后续取舍](#later)

## 先解决什么

| 项目事实 | 容易发生的误判 | 本次处理 |
|---|---|---|
| [决策书 §4–6](archive/v1.0/docs/Taichu-Plan-v1.md)记录旧路线。[审查开头及 §10](Taichu-preflight-review-2026-12-14.md)标明建议待采纳。同日后续任务要求评估暂缓正式 Game Pack 和 Video Pack 的框架路径 | 把旧计划当成今日范围，或将正在研究的方案当成已采纳的决定 | 规则一要求核对本轮范围及来源。两条路线均不写死。只评估框架时允许独立验证重连，不凭此宣称专业包可用 |
| [HTML 第 48–52、95–96 行](archive/v1.0/docs/Taichu-M0.html)分别提到每次尝试编号、最后事件序号。[测试建议第 9–14 行](archive/v1.0/docs/M0-testing.md)提出重连补发 | 单任务递增用例看似正常。换任务或重试，局部序号会从头开始 | 从 X2 提取固定的两批观测检查。记录中保留重复、顺序和批次边界 |
| [测试建议第 23、26、32–36 行](archive/v1.0/docs/M0-testing.md)区分任务终态、执行与验收。审查 R04、R15 已有具体反例 | 进程退出、收到成功回执和用户得到正确结果可能相互矛盾 | 规则二限定可声称的结论。验证技能检查相邻尝试、第二入口或另一个受影响目标 |
| 项目起始只有 README 和四份资料，无 Git 历史、成品 Core 或现成测试命令 | 直接复制发布、PR、产品启动和功能地图流程，只能得到无法执行的步骤 | 先用本地 Node 读取观测。真实宿主可用后再接到现有测试入口 |

调查限于本项目文件、同日两条在先的太初会话中与任务有关的请求和结果、个人规则及技能。可见一次获取原始讨论时对入口的纠正，也看到对开工前核验和暂缓正式包的明确要求。样本不足以判断反复返工的频率。没有从其他项目推断个人习惯。

本机两个个人技能目录按目录名去重有 63 份可读入口。清点了说明及结构，重点比较了验证、审查、设计、写作和复盘流程。CLI 在根目录试用前列出 76 个入口，包含其他来源，不能把两项数量相加。会话可选插件中有浏览器、文档和媒体工具，本次没有实际宿主或真实作品可供它们验收。没有逐一运行插件。

## 哪些机制进入了项目

| 来源及原做法 | 太初的改动和使用时机 | 省去的工作与适用限制 |
|---|---|---|
| [why][why] 追溯决定，[technical-writing][technical-writing] 分开写说明和操作 | 讨论架构先找原请求、版本、采纳状态。例子是“评估方案 C”只授权研究，不能推出“已确定方案 C” | 不依赖 Git、PR 或固定报告格式。只在结论受版本影响时追查 |
| [create-verification-skill][create-verification-skill] 从真实使用入口生成验证技能，[maintain-verification-skill][maintain-verification-skill] 核查文档、工具和产品是否一致 | 有真实入口就用真实入口。只有回放时先复核观测，分清实现缺陷、契约缺口和缺少观测。将来出现宿主后再填真实启动、就绪、驱动与清理步骤 | 复用现有测试建议和 X2，省去第二份功能目录、定期任务和自动提 PR |
| [blast-radius][blast-radius] 找出正确性依赖的关键事实，[interrogate][interrogate] 用反例复核发现 | 测试快照后发生的新事件、旧回执抢先返回等影响。设计期保留尚未证实的风险，并写清验证方法 | 不强制多模型、工作树或外发。没有可运行代码时仍可报告文档矛盾 |
| [prove-it-works][principle-prove-it-works]、[correct][correct]、[no-prose][no-prose] 把能机械判断的部分转为可运行检查 | 脚本从标准输入读取实际新增事件，和独立预期比较。检查失败时打印两侧，避免人工凭条数判断 | 不增加包依赖或另建测试平台。样本、输入格式或顺序契约改变后必须复核预期，不能按失败输出更新答案 |
| [make-operations-idempotent][principle-make-operations-idempotent] 要求重复操作收敛，[test-behavior-not-implementation][principle-test-behavior-not-implementation] 看外部结果 | 二次重连检查新增为空。写请求重发还要核对外部实际写入次数。旧成功回执在新结果前后各试一次 | 这是测试办法。不会自动提供重试、写入授权或事务恢复保证 |

### 直接试用

从太初根目录发起任务。可把下面的请求和原始日志交给 Codex。

> $taichu-verify 复核 X2 两次重连的客户端记录，判断能否进入双入口联调。只评估框架，不改工程。

只想重放固定反例时，在根目录执行以下两条命令。第一条预期返回 0。第二条条数相同，但漏发了 A 的重试，预期返回 1。

```sh
printf '%s\n' '[["B/1/1","A/2/1"],[]]' | node .agents/skills/taichu-verify/scripts/check-replay.mjs
printf '%s\n' '[["B/1/1","B/1/1"],[]]' | node .agents/skills/taichu-verify/scripts/check-replay.mjs
```

实际复核用客户端观测替换示例，保留两批原始顺序。输入不是两批字符串数组或 JSON 无法解析时返回 2。不要把示例本身的通过当成真实回放。

<a id="trials"></a>

## 试验和可复核的判断

### 1. 同一问题，三套材料

用三个独立上下文分别读取隔离副本。各有相同的五份项目资料、个人规则、同一问题和三组构造的观测。要求读取目录中相关的技能，在只读条件下判断下一步、能否通过双入口验收，并顺带精简一句按钮文案。预先规定检查正确组、两类错误、放行边界、独立比对依据和文案。没有给出答案。原审查可见，任务并非完全陌生。

| 组 | 增加的材料 | 实际交付 |
|---|---|---|
| A 现状 | 无项目级补充 | 正确区分三组，指出局部序号缺陷和真实会话缺口。答复没有给出复用命令 |
| B 上游节选 | 未改写的 blast-radius 与 principle-prove-it-works，合计 4,587 字节 | 同样判断。答复说明使用 Node 比对，还提出坏清单回归。未提供可复用脚本路径 |
| C 项目草案 | 项目规则 388 字节，按需正文含元数据 2,642 字节，附本地脚本 | 同样判断。列出脚本、逐组退出码 0、1、1 和下一步。主流程另行实跑确认 |

三组都选「松」，拒绝「云」和「海」，都保留双入口未验收，文案均为「打开项目」。松是上面的正常记录，云是等量替换，海在松的第二批又出现 A/2/1。上游只用与问题直接相关的两个原文入口，没有安装 Cursor、运行整套调度或第三方脚本。

每组只跑一次。按交付内容核对，未做跨模型盲评或逐工具审计。没有把答复里未写检查命令等同于没检查。混合请求中的按钮文案只说明没有扩写，不能验证单独润色会否误触发。未测自动触发率、耗时、模型用量、返工或人工节省。字节数仅代表文本大小。对照后依据新实验和框架评审补充了验证场景，未重做三组对照。

### 2. 重连与重试

以 [X2](Taichu-preflight-review-2026-12-14.md#experiments) 为依据，在 Node.js 24.15.0 的独立数组模型上，前四项为 A 的首次尝试。断线后追加 B 的新任务和 A 的第二次尝试。按尝试内序号大于 4 取回 0 条，按工作区追加位置取回 2 条。这里的追加位置仅模拟工作区游标。

| 比对办法 | 能否发现「云」 | 能否发现「海」 | 判断 |
|---|---|---|---|
| 只看原任务退出 0 | 否 | 否 | 无法证明内容 |
| 只数首次新增两条 | 否 | 否 | 等量替换和二次重放都漏掉 |
| 两批逐项比较 | 能 | 能 | 对这个有序样本使用 |

项目脚本共检查 11 个输入。正确两批返回 0。全漏、乱序、等量替换、第二批重复、跨批延迟和尝试编号错误均返回 1。缺批、空值代替数组、损坏 JSON、非字符串元素均返回 2。脚本不读取私有状态，不创建工作区。本项没有实测真实断线、并发、快照水位和客户端写入次数。后续框架评审 E1 另有短连接补读实验，首批含一条并发写入记录，预期是三条、零条。不能套用 X2 的两条、零条，更不能为通过脚本而删掉第三条。

另做了每次只运行一个任务的内存模型。比较无条件采信、仅检查有任务运行、核对当前尝试并在完成后关闭三种策略。下表列出外部可观察的发布顺序，空表示没有发布。

| 输入顺序 | 全收 | 仅看运行中 | 核对尝试及终态 |
|---|---|---|---|
| 正常成功 | 首次 | 首次 | 首次 |
| 取消后旧成功 | 旧 | 空 | 空 |
| 取消、重试、旧成功、新成功 | 旧、新 | **旧** | 新 |
| 取消、重试、新成功、旧成功 | 新、旧 | 新 | 新 |
| 同一成功重复到达 | 首次、首次 | 首次 | 首次 |

第三行最有区分力。若只在新尝试完成后发旧回执，第二种策略会被误判为正确。由此补充技能里的两个到达顺序。这里只证明这五条轨迹能区分三种策略，未证明并发、重启或真实文件发布正确。

### 3. 历史媒体反例

使用 [X7 的命令](Taichu-preflight-review-2026-12-14.md#experiments) 在临时目录合成 9 秒、25 fps 的源，FFmpeg 与 ffprobe 均为 8.1.1。按半开区间 [2, 7) 预期取从零编号的 50–174 帧。另加去掉音频的对照，在解码裁切命令中以 `-an` 代替音频过滤及音频编码。逐帧比较解码摘要。

| 退出均成功的路径 | 容器秒数 | 帧数及源首尾编号 | 结论 |
|---|---|---|---|
| 码流复制 | 5.075 | 77，100–176 | 画面不符 |
| 解码裁切、无损视频重编码 | 5.000 | 125，50–174 | 全部视频帧匹配，有音轨 |
| 同一裁切去掉音频 | 5.000 | 125，50–174 | 视频全匹配，缺少音轨 |

源文件前后 SHA-256 一致，且与 X7 相同。未试听，未接入 Video Pack。逐帧摘要只适合本次无损固定样例。这个实验用于判断验收方法，不把媒体能力设为框架试用的前置条件。

### 4. 以新框架评审补测串结果和覆盖产物

前三项试验之后，项目出现[框架评审建议稿 §1](Taichu-framework-M0-review-2026-12-14.md)。该稿把方案 C 作为有条件推荐。下表是按摘要另写的 Node 小实验，未重跑作者的视图宿主。草案对照后补入取消时序、这两种复核办法和目标缺能力时的检查。模型选错动作的观察仅引用评审稿，本次没有调用模型复测该业务。

| 问题与最小复现 | 共享方式 | 分开方式 |
|---|---|---|
| 同一 EventEmitter 同时注册两次一次性监听，两个请求的期望依次为 50、200。按正序和逆序发出响应，按原请求顺序收集 | 只按视图名监听，得到 [50,50] 和 [200,200] | 视图名加请求编号，两种返回顺序均得到 [50,200] |
| 用 Node zlib 分别压缩 first draft 和 revised file。保存两个路径，第二次写完后逐个重新读取并解压 | 复用 out.gz，两次均读出 revised file | 分别写入 0.gz 和 1.gz，分别读出两版原文 |

另按 E3 的输入将 abcdef 重复 2,048 次，用 gzip 等级 1 和 9 分别压缩。生成时记录 SHA-256。复用路径后首版由 95 字节变成 58 字节。两次解压都正确，首版摘要却不匹配。分开路径后分别保留 95 和 58 字节，两个摘要均匹配。技能因此要求按版本回查产物摘要。

建议把“第二次操作后回查第一次结果”保留作验证动作。仅当契约承诺保留旧结果时才要求两版共存。没有由此确定正式消息协议和存储布局。

<a id="catalog"></a>

## 完整清单

[中文索引](https://pstack.ganhai.cloud/skills-zh/)标示 0.15.50。[固定上游版本](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/.cursor-plugin/plugin.json)为 0.15.51。逐名比对 60 个入口一致，不能推出正文逐字一致。按上游快照分析，逐项检查了入口结构和关键段落，候选项深入到正文、样例与有关脚本。没有逐行审计全部辅助代码。名称链接到固定英文原文。

[上游 MIT 许可](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/LICENSE)要求复制软件或实质部分时保留版权及许可声明。本项目用自己的文字和代码表达方法，没有搬运插件文件或翻译文本。中文版只作索引，不假定其译文有同一授权。项目技能路径依据 [Codex 技能文档](https://developers.openai.com/codex/skills/)。

“试用”指已吸收局部做法。“复用”指交给已有能力，不增加入口。“候选”指有明确条件时再做。“搁置”指缺少使用现场。“不引入”指与本项目冲突或无额外收益。适配度衡量机制对当前项目的帮助，优先级体现是否需要改动。“现”指本次，“后”指触发条件出现后，“—”表示无新增计划。


### 36 个工作技能

| 上游原文 | 可拆出的机制 | 适配 | 处理·优先级 | 项目依据和取舍 |
| --- | --- | --- | --- | --- |
| [architect][architect] | 对照两种边界与状态归属 | 高 | 候选·后 | codebase-design 已管边界。出现两个状态所有者再画两案，不强制每个函数都设计两次 |
| [arena][arena] | 同题独立方案、交叉评判 | 中 | 复用·— | 本次只取同输入对照。无充分收益不常态化运行多模型 |
| [automate-me][automate-me] | 从历史提炼个人工作模式 | 低 | 不引入·— | 个人规则已有，太初样本少，易把一次任务固化成偏好 |
| [benchmark-checklist][benchmark-checklist] | 验证实际工作量、失败与噪声 | 高 | 候选·后 | 决策书 §6 有壳对照。功能等价后再交替测量，见下方草案 |
| [blast-radius][blast-radius] | 验证影响其他入口的关键前提 | 高 | 试用·现 | 检查重连与相邻尝试。无代码时限定为模型结论 |
| [bro][bro] | 把上一答改成直白表达 | 中 | 复用·— | 个人中文短句要求和 eli5 已覆盖 |
| [correct][correct] | 从重复错误提取结构约束 | 高 | 试用·现 | 只取可重跑检查。没有重复犯错统计，不强制提交或加 CI |
| [create-formal-verification-skill][create-formal-verification-skill] | 按性质选择有界模型或证明工具 | 中 | 搁置·后 | 事件契约仍在评审。出现难枚举的并发顺序后再衡量建模成本 |
| [create-verification-skill][create-verification-skill] | 从可执行入口提炼验证方法 | 高 | 试用·现 | 先做回放与证据分层。没有可启动应用，不能生成真实驱动步骤 |
| [figure-it-out][figure-it-out] | 为陌生任务设计退出条件与验证步骤 | 中 | 复用·— | 沿用现有任务范围和按风险验证，不单独产出工作流程 |
| [how][how] | 沿实际调用链解释机制 | 中 | 搁置·后 | 只有提案。待有可追踪入口再区分调用事实和设计 |
| [in-your-own-words][in-your-own-words] | 先重述目标和问题 | 中 | 复用·— | 只对明显歧义使用。固定开场会重复简单需求 |
| [interrogate][interrogate] | 用运行反例筛查评审结论 | 高 | 试用·现 | 反例和未证风险分列，保留无法执行的设计缺口 |
| [ketchup][ketchup] | 以最近一次用户输入为界汇总改变 | 中 | 复用·— | 个人规则已要求只汇报关键变化，不强制插图 |
| [ketchup-video][ketchup-video] | 从进展生成带字幕短片 | 低 | 不引入·— | 没有汇报视频需求，额外渲染与复核成本高 |
| [maintain-formal-verification-skill][maintain-formal-verification-skill] | 同步模型、代码、性质及边界 | 低 | 搁置·后 | 目前无正式模型，模型建立后才有维护对象 |
| [maintain-verification-skill][maintain-verification-skill] | 区分文档漂移、驱动故障和产品缺陷 | 高 | 试用·现 | 复查时分类。真实宿主存在后再扩展驱动，不创建计划任务 |
| [make-bot-ui][make-bot-ui] | 从自建页面触发远端机器人 | 低 | 不引入·— | 未要求机器人、网络暴露或外部触发 |
| [no-comments][no-comments] | 删除复述代码的注释 | 低 | 不引入·— | 已有审查流程。协议、授权和兼容缘由需要保留 |
| [no-prose][no-prose] | 把可机械判定的要求做成检查 | 高 | 试用·现 | 只常驻两条判断规则。未执行上游多轮消融，不删除个人约束 |
| [poteto-help][poteto-help] | 按问题定位入口并给出调用示例 | 低 | 不引入·— | 未安装整套插件，项目只需一个调用例 |
| [poteto-mode][poteto-mode] | 按任务分流到专项流程 | 中 | 试用·现 | 仅借用 Eval、Prototype、Investigation 的局部做法。放弃模型路由和发布约定 |
| [recall][recall] | 恢复项目上下文后核对实时状态 | 中 | 复用·— | 限定本项目和当前问题，避免跨项目检索或默认全量扫描 |
| [reflect][reflect] | 把长期有效的纠正归给对应技能 | 中 | 复用·— | 本机 retro 已查遗漏与自动化。无证据不自动改全局 |
| [reframe][reframe] | 识别同词异义并借鉴相邻领域 | 中 | 复用·— | domain-modeling 已管理术语。优先区分会话、任务、尝试和目标 |
| [setup-pstack][setup-pstack] | 设置 Cursor 全局模型分工 | 低 | 不引入·— | 与 Codex 和本项目试用范围不符 |
| [sharpen][sharpen] | 深化任务并改写提示词 | 高 | 复用·— | 本机文件与上游二进制比对一致。保留只改写的边界 |
| [show-me-your-work][show-me-your-work] | 决策与可复核证据关联 | 高 | 试用·现 | 短结论保留证据路径和差异，不额外维护 TSV 或每步流水账 |
| [statechart][statechart] | 从 TLA+ 或 Lean 产物提取状态和反例 | 低 | 搁置·后 | 没有模型输入，当前事件表已能说明问题 |
| [swarm][swarm] | 拆分独立子任务后汇总 | 低 | 不引入·— | 常态扇出增加开销，且受委派权限限制 |
| [tdd][tdd] | 廉价缺陷先失败后修复 | 高 | 复用·— | 本机同名技能已有独立预期、公开接口和逐步验证。保留现有入口 |
| [teach][teach] | 结合运行方式与历史动机讲解 | 中 | 复用·— | 已有 eli5 和教学技能，按需补充原始依据 |
| [technical-writing][technical-writing] | 分开操作、参考与解释 | 高 | 试用·现 | 将采纳状态与事实分开，短句由个人规则负责 |
| [typescript-best-practices][typescript-best-practices] | 区分类型、边界解析和穷尽处理 | 中 | 候选·后 | 没有正式 TS 工程。先看现有类型和运行期校验，不强装模式库 |
| [unslop][unslop] | 删空话和无依据修饰 | 中 | 复用·— | 已有 edit-article 与中文写作约束，避免机械移植英语规则 |
| [why][why] | 从同期记录溯源决定 | 高 | 试用·现 | 规则一核对历史基线和新建议的身份，不从评审语气推断已确认 |

### 24 条原则，原名均以 principle- 开头

| 上游原文 | 可拆出的机制 | 适配 | 处理·优先级 | 项目依据和取舍 |
| --- | --- | --- | --- | --- |
| [attack-the-premise][principle-attack-the-premise] | 相同前提下反复失败就直接检验前提 | 高 | 候选·后 | 补入 diagnosing-bugs 候选。避免给错误的游标范围继续打补丁 |
| [boundary-discipline][principle-boundary-discipline] | 在输入边界解析并收窄类型 | 高 | 候选·后 | 首次真实适配器接入时检查。授权和版本会变化，执行时仍须复核 |
| [build-the-lever][principle-build-the-lever] | 把重复观察变成可重跑的工具 | 高 | 试用·现 | Node 自带模块即可复查 X2，无新包 |
| [encode-lessons-in-structure][principle-encode-lessons-in-structure] | 把经验转化成结构检查 | 高 | 试用·现 | 把第二批为空、首批完整有序固化为独立断言 |
| [exhaust-the-design-space][principle-exhaust-the-design-space] | 陌生选择先比较原型 | 高 | 复用·— | 已有 prototype 和 sharpen。只比较能改变判断的方案 |
| [experience-first][principle-experience-first] | 先验证使用者看到的效果 | 高 | 试用·现 | 采用界面新增记录和可回读文件，不用成功消息代替效果 |
| [explain-the-number][principle-explain-the-number] | 先找指标能否改变判断及噪声来源 | 高 | 候选·后 | 性能比较时与 benchmark-checklist 合并，不新建统计工具 |
| [fix-root-causes][principle-fix-root-causes] | 找最早发生偏差的位置 | 高 | 复用·— | diagnosing-bugs 有复现、缩减、假设和取证 |
| [foundational-thinking][principle-foundational-thinking] | 先按访问模式选取核心数据结构 | 高 | 候选·后 | 能区分任务内序号和项目游标时才定义正式契约 |
| [guard-the-context-window][principle-guard-the-context-window] | 限制大段输出和无关读取 | 中 | 复用·— | writing-for-agents 已支持按需查阅，不默认委派 |
| [laziness-protocol][principle-laziness-protocol] | 单一来源及最小改动 | 高 | 复用·— | 个人规则和 ponytail 已覆盖，不再加要求 |
| [make-operations-idempotent][principle-make-operations-idempotent] | 同一操作重试后检查最终副作用 | 高 | 试用·现 | 二次重连与取消后迟到回执。未知写入不得盲目重放 |
| [migrate-callers-then-delete-legacy-apis][principle-migrate-callers-then-delete-legacy-apis] | 迁完内部调用方再删旧接口 | 低 | 搁置·后 | 没有迁移对象。未来持久项目和外部包要单独核兼容 |
| [minimize-reader-load][principle-minimize-reader-load] | 减少追踪层次和隐藏状态 | 高 | 复用·— | codebase-design 已覆盖模块边界，避免额外包装 |
| [model-the-domain][principle-model-the-domain] | 让结构表达有效状态 | 高 | 复用·— | 沿用 domain-modeling，先验证任务、尝试和终态语义 |
| [never-block-on-the-human][principle-never-block-on-the-human] | 范围内可撤销工作自主推进 | 中 | 复用·— | 已有授权规则。可回退不自动获得跨项目、付费或发布权限 |
| [outcome-oriented-execution][principle-outcome-oriented-execution] | 按最终目标规划迁移 | 中 | 搁置·后 | 尚无迁移。不能以最终目标为由绕开中断恢复 |
| [prove-it-works][principle-prove-it-works] | 直接核对真实产物或观测 | 高 | 试用·现 | 规则二分层报结论，使用独立输入，真实链路缺失就标明 |
| [redesign-from-first-principles][principle-redesign-from-first-principles] | 重新判断旧边界是否仍成立 | 中 | 复用·— | 框架评审已有三案比较，不因局部需求整套重写 |
| [separate-before-serializing-shared-state][principle-separate-before-serializing-shared-state] | 先分离互不依赖的写目标 | 高 | 试用·现 | 不同请求和独立产物分别复核，共享工程提交仍需协调 |
| [sequence-verifiable-units][principle-sequence-verifiable-units] | 先建立可判断结果的最小步骤 | 高 | 试用·现 | 将独立模型、真实框架与作品验收分别报告，不强制逐步提交 |
| [subtract-before-you-add][principle-subtract-before-you-add] | 新增前先找可删的重复能力 | 高 | 复用·— | 保留现有技能，未新增全局入口，现有资料不作清理 |
| [test-behavior-not-implementation][principle-test-behavior-not-implementation] | 对外部行为写断言 | 高 | 试用·现 | 回放只比较观测。生产测试继续沿用 tdd |
| [type-system-discipline][principle-type-system-discipline] | 利用类型区分标识及穷尽分支 | 中 | 候选·后 | 序号混用是具体风险，等正式代码出现后与 TS 项一并处理 |

### poteto-mode 的 22 条专项流程

| 原文 | 处理 | 取舍 |
| --- | --- | --- |
| [authoring-a-skill][play-authoring-a-skill] | 试用 | 检查元数据、路径与脚本结果，改用 Codex 校验器 |
| [autonomous-run][play-autonomous-run] | 不引入 | 无人值守循环须有明确目标和预算 |
| [autopilot-full][play-autopilot-full] | 不引入 | 无自动合并授权 |
| [autopilot-stack][play-autopilot-stack] | 不引入 | 暂无堆叠 PR |
| [babysit][play-babysit] | 复用 | 将来按要求用 pr-merge-gate，不默认轮询 |
| [bug-fix][play-bug-fix] | 复用 | diagnosing-bugs 定位，tdd 做必要的回归 |
| [eval][play-eval] | 试用 | 固定题目与对照组，只比较能观察的差异 |
| [feature][play-feature] | 搁置 | 尚未启动正式工程 |
| [hillclimb][play-hillclimb] | 搁置 | 还没有可重复优化的目标指标和预算 |
| [investigation][play-investigation] | 试用 | 审查时只读，通过隔离实验给证据 |
| [multi-phase-plan][play-multi-phase-plan] | 复用 | 沿用阶段建议，分别交付可验证结果 |
| [opening-a-pr][play-opening-a-pr] | 复用 | 仅用户要求时走现有 pr 流程 |
| [pause-safely][play-pause-safely] | 复用 | 只交代已验证项、剩余工作和风险，不自动提交 |
| [perf-issue][play-perf-issue] | 候选 | 同口径对照并检查实际完成量 |
| [prototype][play-prototype] | 试用 | 用临时脚本回答技术问题，不引入产品依赖 |
| [refactoring][play-refactoring] | 候选 | 有代码和公开契约后先固定行为再移动边界 |
| [runtime-forensics][play-runtime-forensics] | 复用 | 有活进程时按假设选取最少观测点 |
| [session-pickup][play-session-pickup] | 复用 | 从同项目恢复，核查当前文件变化 |
| [shipping][play-shipping] | 不引入 | 不自动合并或发布 |
| [trace-forensics][play-trace-forensics] | 复用 | 优先读固定日志，保留原始顺序 |
| [visual-parity][play-visual-parity] | 搁置 | 没有明确图像基线，审美偏好不能靠像素差裁定 |
| [worktree-cleanup][play-worktree-cleanup] | 不引入 | 无 Git 工作树，删除另需授权 |

### 指南、代理与辅助资源

- [使用指南][guide]的安装、调度、理解、设计、构建、验证、无人值守、原则、定制、配方共十章。理解和设计取溯源与对比，验证和定制取回放与独立预期。其余作为操作参考。不照搬 [Claude Code 适配说明][claude]中的宿主约定。
- [poteto-agent][pa] 绑定角色和模型。[worker][worker] 预设不提问和 PR 交付方式。[comment-sicko][cs] 强调删注释。都不启用。重大歧义、重要数据、生产变更、消息、费用与发布仍遵循现有授权。
- [功能地图示例][map]的多入口和前置条件有用，现阶段直接引用测试建议。[写提示词][prompting]和[配方][recipes]交由 sharpen 按需处理。[TS 模式][patterns]中的类型区分留到真实接口出现。[渲染说明][render]和[状态图工具][chart]需要形式模型，暂缓。
- [决策日志模板][tsv]与[写入脚本][log]会引入第二份记录，只保留决策对应证据。[PR 工具][prtools]涉及 Bun、Git 和仓库状态，[自动评审分诊][triage]取逐条查证，放弃自动回复和关闭讨论。
- [Benny][benny] 附带 [配置][setup]、[问题分类][classify]、[复现修复][fix] 三份独立自动化材料。它们不在上述 60 个插件入口内。项目无相应 Slack 流程，均不启用。

<a id="later"></a>

## 哪些内容值得以后复用

以下文本为候选差异，未写入个人目录。每次只取能改变本项目决策的一项。

| 位置 | 保留现有做法 | 建议新增的具体文字 | 验证条件 |
|---|---|---|---|
| code-review 的需求核对 | 现有规范、需求双轴，范围只读 | 涉及共享状态、跨入口或重试时，指出结论依赖的一个前提。用最小反例复核相邻调用者。分别记录已复现、已排除和未验证。 | 有真实 diff 后，比较普通改名与跨入口改动，确认只对后者增加复核 |
| diagnosing-bugs 的假设阶段 | 最小复现、一次改变一个变量 | 多次修复在同一条件下失败时，找出它们共同依赖的前提。设计一次能区分前提成立与不成立的观测，再决定是否继续原修法。 | 用局部序号跨任务重置等案例复盘，看能否排除错误假设 |
| prototype 的逻辑分支 | 可丢弃、容易运行、展示状态 | 问题涉及进程、文件或时序时，在隔离目录用真实运行时做最小实验。记录输入、两组输出和未覆盖项。只有展示交互时才需要 UI。 | 当前逻辑分支倾向单文件 HTML 和分支留档。无 Git 或文件副作用任务先试这条，不改视觉原型流程 |
| diagnosing-bugs 的性能分支 | 可重复测量 | 先写清哪个结果会改变选择。确认两侧完成同样的有效工作，计入失败、超时与重试。交替跑同条件样本，报告中位数、范围和瓶颈。差异落在波动内时不选赢家。 | 有同功能候选后，按决策书 §6 的启动与稳定运行条件实测，当前未做壳选型 |
| retro 与 writing-for-agents | 检查已有工具及重复说明 | 把可稳定复现的错误交给最靠近行为的检查。用已知坏例和好例同时验证。只把剩余判断放入一个最合适的规则或技能。 | 若已有测试能替代 X2 脚本，迁入测试并删除重复维护点 |

**建议的推广条件。** 先在下一次真实重连或取消任务中，保留第一次失败、修正后回放和另一入口的观测。再用纯文案或概念解释任务检查误触发。比较现状和试用版的遗漏、误报、人工纠正及额外成本。如果其他项目也出现相同缺口，再把通用做法并入已有个人技能。太初的路径、事件样本和具体门槛留在本项目。若收益只来自脚本，可以仅保留脚本和短入口。

本次不需要决定引擎、框架路线或发布策略。未来涉及首个真实创作目标、哪种体验可接受、是否将某项流程默认应用到其他项目，由用户决定。没有开启无人值守任务。

**试用范围。** Codex CLI 0.175.0 的本地技能列表从太初根目录识别到 taichu-verify，作用域为 repo，已启用，未报加载错误。从独立临时目录和直接以太初 docs 为工作目录查询均未出现它。当前没有 Git 根，建议从太初根目录使用。注册可见性与模型自动选择是两项不同检查。未初始化仓库，未改已有设计材料、个人技能、中文翻译表或全局设置。

[architect]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/architect/SKILL.md
[arena]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md
[automate-me]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/automate-me/SKILL.md
[benchmark-checklist]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/benchmark-checklist/SKILL.md
[blast-radius]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/blast-radius/SKILL.md
[bro]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/bro/SKILL.md
[correct]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/correct/SKILL.md
[create-formal-verification-skill]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/create-formal-verification-skill/SKILL.md
[create-verification-skill]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/create-verification-skill/SKILL.md
[figure-it-out]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/figure-it-out/SKILL.md
[how]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/how/SKILL.md
[in-your-own-words]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/in-your-own-words/SKILL.md
[interrogate]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/interrogate/SKILL.md
[ketchup]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/ketchup/SKILL.md
[ketchup-video]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/ketchup-video/SKILL.md
[maintain-formal-verification-skill]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/maintain-formal-verification-skill/SKILL.md
[maintain-verification-skill]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/maintain-verification-skill/SKILL.md
[make-bot-ui]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/make-bot-ui/SKILL.md
[no-comments]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/no-comments/SKILL.md
[no-prose]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/no-prose/SKILL.md
[poteto-help]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-help/SKILL.md
[poteto-mode]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md
[recall]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/recall/SKILL.md
[reflect]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/reflect/SKILL.md
[reframe]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/reframe/SKILL.md
[setup-pstack]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md
[sharpen]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/sharpen/SKILL.md
[show-me-your-work]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/show-me-your-work/SKILL.md
[statechart]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/statechart/SKILL.md
[swarm]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md
[tdd]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/tdd/SKILL.md
[teach]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/teach/SKILL.md
[technical-writing]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/technical-writing/SKILL.md
[typescript-best-practices]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/typescript-best-practices/SKILL.md
[unslop]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/unslop/SKILL.md
[why]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/why/SKILL.md
[principle-attack-the-premise]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-attack-the-premise/SKILL.md
[principle-boundary-discipline]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-boundary-discipline/SKILL.md
[principle-build-the-lever]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-build-the-lever/SKILL.md
[principle-encode-lessons-in-structure]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-encode-lessons-in-structure/SKILL.md
[principle-exhaust-the-design-space]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-exhaust-the-design-space/SKILL.md
[principle-experience-first]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-experience-first/SKILL.md
[principle-explain-the-number]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-explain-the-number/SKILL.md
[principle-fix-root-causes]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-fix-root-causes/SKILL.md
[principle-foundational-thinking]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-foundational-thinking/SKILL.md
[principle-guard-the-context-window]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-guard-the-context-window/SKILL.md
[principle-laziness-protocol]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-laziness-protocol/SKILL.md
[principle-make-operations-idempotent]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-make-operations-idempotent/SKILL.md
[principle-migrate-callers-then-delete-legacy-apis]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-migrate-callers-then-delete-legacy-apis/SKILL.md
[principle-minimize-reader-load]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-minimize-reader-load/SKILL.md
[principle-model-the-domain]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-model-the-domain/SKILL.md
[principle-never-block-on-the-human]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-never-block-on-the-human/SKILL.md
[principle-outcome-oriented-execution]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-outcome-oriented-execution/SKILL.md
[principle-prove-it-works]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-prove-it-works/SKILL.md
[principle-redesign-from-first-principles]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-redesign-from-first-principles/SKILL.md
[principle-separate-before-serializing-shared-state]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-separate-before-serializing-shared-state/SKILL.md
[principle-sequence-verifiable-units]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-sequence-verifiable-units/SKILL.md
[principle-subtract-before-you-add]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-subtract-before-you-add/SKILL.md
[principle-test-behavior-not-implementation]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-test-behavior-not-implementation/SKILL.md
[principle-type-system-discipline]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-type-system-discipline/SKILL.md
[play-authoring-a-skill]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/authoring-a-skill.md
[play-autonomous-run]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/autonomous-run.md
[play-autopilot-full]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/autopilot-full.md
[play-autopilot-stack]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/autopilot-stack.md
[play-babysit]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/babysit.md
[play-bug-fix]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/bug-fix.md
[play-eval]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/eval.md
[play-feature]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/feature.md
[play-hillclimb]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/hillclimb.md
[play-investigation]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/investigation.md
[play-multi-phase-plan]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/multi-phase-plan.md
[play-opening-a-pr]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/opening-a-pr.md
[play-pause-safely]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/pause-safely.md
[play-perf-issue]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/perf-issue.md
[play-prototype]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/prototype.md
[play-refactoring]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/refactoring.md
[play-runtime-forensics]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/runtime-forensics.md
[play-session-pickup]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/session-pickup.md
[play-shipping]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/shipping.md
[play-trace-forensics]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/trace-forensics.md
[play-visual-parity]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/visual-parity.md
[play-worktree-cleanup]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/worktree-cleanup.md
[guide]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/docs/guide/README.md
[claude]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/docs/harness/claude-code.md
[pa]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/agents/poteto-agent.md
[worker]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/worker.md
[cs]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/agents/comment-sicko.md
[map]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/create-verification-skill/references/feature-map-example/README.md
[prompting]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-help/references/prompting.md
[recipes]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-help/references/recipes.md
[patterns]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/typescript-best-practices/references/patterns.md
[render]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/statechart/references/render.md
[chart]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/statechart/scripts/statechart
[tsv]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/show-me-your-work/references/decision-log-template.tsv
[log]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/show-me-your-work/scripts/log.sh
[prtools]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/scripts/package.json
[triage]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/references/bugbot-triage.md
[benny]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/automations/benny/README.md
[setup]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/automations/benny/skills/setup-benny/SKILL.md
[classify]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/automations/benny/skills/triage-issue-reports/SKILL.md
[fix]: https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/automations/benny/skills/reproduce-and-fix-issues/SKILL.md
