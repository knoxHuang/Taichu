# 短剧工作台单镜制作竞品对照

核对日期 2026-12-22。太初源码基线为 `f0522a5`。同一任务顺序是选中一镜并查看生成输入，换参考图或调整参数后重生成，比较并保留候选，最后尝试暂停自动任务或手工接管。

两款竞品均用匿名浏览器打开官方应用。LTX Studio 跳到 `Continue to LTX` 登录页。Runway 进入 `/video-tools/teams/guest/ai-tools/generate`，可见 `New Chat`、`Tool`、`Workflows`、`Login` 和 `Sign up`。后续路径来自官方帮助及带操作步骤的官方教程。四类操作均未在登录后的工程中亲自执行，未提交生成请求。Runway 与 LTX Studio 的帮助正文通过各自官方 Help Center 的公开文章接口读取。太初部分已核对组件及对应动作，尚未在桌面复跑。 [LTX Studio 应用](https://app.ltx.studio/) · [Runway 应用](https://app.runwayml.com/)

## LTX Studio

| 操作 | 一手证据与边界 |
|---|---|
| 查看一镜的输入 | 官方 Storyboard 更新说明可在生成前查看场景拆出的每镜文字、编辑提取的 Elements，并预选图像模型和画幅。Gen Space 教程写明其有提示词历史，可回看早先的生成。尚未核实点击已生成的某镜能否回读完整历史参数及当时实际用到的参考图。 [Storyboard 更新说明](https://ltx.io/blog/ltx-storyboard-generator-update) · [LTX Studio 教程](https://ltx.io/blog/ltx-studio-tutorial) |
| 换参考或调整后重生成 | 官方 Gen Space 教程给出 `Video Generation → 上传首帧 → 提示词下方选择运镜预设 → 设时长及画幅 → 生成 → 预览并更换预设重试`。项目级 `Elements` 可从三点菜单替换参考库里的图片。官方帮助说明视频生成先用 Element 生成静帧，再做图生视频。修改已有片段另有 Retake，可选择时间段重生成。尚未核实从 Storyboard 单镜返回 Gen Space 后会带入哪些旧设置。 [Gen Space 运镜教程](https://ltx.io/blog/mastering-camera-motion-gen-space) · [Elements 帮助](https://help.ltx.io/api/v2/help_center/articles/33578393195922.json) · [Retake 操作说明](https://ltx.io/blog/retake-ai-directing-tool-ltx-studio) |
| 比较与保留候选 | 官方教程写明 Gen Space 提供并列比较及提示词历史。Storyboard 以引用编排源生成，可替换序列中的单镜而保留原始生成。官方教程没有交代当前版与候选的单镜绑定、比较入口的具体按钮或切回后的状态恢复。 [LTX Studio 教程](https://ltx.io/blog/ltx-studio-tutorial) |
| 暂停与接管 | 本次取得的操作资料没有覆盖运行中的自动任务暂停、按检查点续作或接管。共享帮助中的 Editor 可以生成和编辑，属于项目协作权限。 [共享项目帮助](https://help.ltx.io/api/v2/help_center/articles/33649840422802.json) |

## Runway

| 操作 | 一手证据与边界 |
|---|---|
| 查看一镜的输入 | 企业版 Asset Lineage 有明确路径 `Assets → 双击资产 → … → See lineage → 选择图中节点`。详情展示提示词、模型、类型、画幅、分辨率、输入和使用处。节点菜单的 `Reuse prompt` 可发起新生成，官方没有说它会填回全部历史参数。另在 Agent 的 `Ask before generating media` 模式，确认卡在提交前展示本步模型、提示词和预计积分。历史资产的追溯与生成前确认各有入口。 [Asset Lineage 帮助](https://help.runwayml.com/api/v2/help_center/articles/53718574533395.json) · [Runway Agent 帮助](https://help.runwayml.com/api/v2/help_center/articles/51601639579667.json) |
| 换参考或调整后重生成 | Gen‑4.5 官方帮助给出两条入口 `Apps View → 搜 Gen‑4.5` 或 `Tool → Video → 选模型`。拖图进提示区作为图生视频首帧，填动作描述，核对画幅、时长及高级设置中的帧率，点 `Generate`。结果下方可点 `Use` 继续，也可改提示词继续生成。全局 References 帮助明确可以从 Dashboard 选素材或拖入本地文件，支持类型取决于模型。尚未核实对旧结果点 `Use` 后替换首帧时的精确菜单及回填字段。 [Gen‑4.5 帮助](https://help.runwayml.com/api/v2/help_center/articles/46974685288467.json) · [参考媒体帮助](https://help.runwayml.com/api/v2/help_center/articles/52963720640275.json) |
| 比较与保留候选 | Tool 的 Session 将同一想法的多次生成放在一起比较，历史会话从 `Recents` 打开。Gen‑4.5 完成后，单条结果下方有收藏、放大、下载。Agent 的 `Generations` 以网格保存会话输出，可按资产类型或收藏筛选。`Final Cut` 承载已经编排的素材。已确认分组及保留入口，尚未核实双播放器并列、同步对照或按剧情镜号自动分组。 [Sessions 帮助](https://help.runwayml.com/api/v2/help_center/articles/33545310653203.json) · [Gen‑4.5 帮助](https://help.runwayml.com/api/v2/help_center/articles/46974685288467.json) · [Runway Agent 帮助](https://help.runwayml.com/api/v2/help_center/articles/51601639579667.json) |
| 暂停与接管 | Agent 输入区的设置可在 `Automatically generate` 与 `Ask before generating media` 间选择，待批准的生成卡可 `Decline`。多镜视频进入 `Final Cut` 后可人工裁切、拆分、重排。故障帮助另写明卡住 30 分钟的单次生成下方出现 `Cancel`，已用积分不会返还。本次没有证据确认运行中的 Agent 可当场暂停并从原检查点接管。 [Runway Agent 帮助](https://help.runwayml.com/api/v2/help_center/articles/51601639579667.json) · [剪辑帮助](https://help.runwayml.com/api/v2/help_center/articles/52685547867667.json) · [生成卡住帮助](https://help.runwayml.com/api/v2/help_center/articles/32881061675795.json) |

## 太初现行断点及优先级

| 优先级 | 当前操作及断点 | 可验收的改进 |
|---|---|---|
| P0 · 从当前镜直达生成 | 导演台预览的镜头卡选中镜头并跳到该镜开头。播放区的「精调」沿用当前局部帧，进入「分镜 → 镜头」，还需切「生成」。生成页已经可以选「文生视频、镜头首帧、出镜人参考、场景参考」，显示真正发送的单张首帧，编辑提示词、展开完整画面描述并调参。切镜会按镜头 ID 重建生成面板，种子等面板状态由组件初始化。 | 当前镜从导演台一次进入「生成」，带入镜头及局部帧，回导演台仍定位同一镜。换参考后，用户在提交前能分辨下一次实际使用的首帧和描述，并知道发的是一镜还是一批。沿用已选版本、历史只读和镜头锁的现有判断。 [导演台选镜](../../../src/renderer/video/DirectorDesk.tsx#L1166) · [精调](../../../src/renderer/video/DirectorDesk.tsx#L1086) · [生成面板装配](../../../src/renderer/video/VideoStudio.tsx#L461) · [生成输入](../../../src/renderer/video/Generate.tsx#L123) |
| P0 · 比较时看得见候选当时的输入 | 生成页已有当前版、候选、对比切换、前后镜连看、投票及手动采用。对比切换同一个 Monitor 的源。候选卡显示种子等摘要和「生成依据已变更」，历史实际请求主要靠全工程「任务 → 技术详情」看 JSON。Core 已在任务保存 `recipe.request` 和 `recipe.inputs`。 | 在本镜候选读取该次实际提交的模型、提示词、首帧和参数，从界面看出它与当前生成输入的区别。重生成产生可单独回放的候选，采用前保留当前版。优先让顺序切换能看懂当前版与候选，双播放器可后评。冷重开后核对候选与回执仍可从本镜找到，源媒体可播放。 [候选卡与采用](../../../src/renderer/video/Generate.tsx#L278) · [Monitor](../../../src/renderer/video/Monitor.tsx#L44) · [任务技术详情](../../../src/renderer/video/Library.tsx#L243) · [Core 请求记录](../../../src/core/packs/videopack/generation.ts#L182) |
| P1 · 从本镜找回自动任务及接管点 | 单镜生成有进度和取消。本集草片可在导演台预览中看任务。其他「查看制作任务」入口有宿主对话时打开项目对话，否则切到分镜的全工程任务栏。项目对话本身已可随导演台/分镜选区发送本集及镜头上下文。自动制作卡有暂停、取消、恢复，以及条件满足时「接管为手工草稿」。原号核对也已有入口。分镜生成处缺少从当前镜的父任务或未知回执直接定位这些现行控件的路径。 | 从当前镜定位有关系的活动任务、原号和下一可执行动作。明确区分已请求暂停、可接管检查点、仍需核对外部服务及可恢复的状态。暂停、候选接管、保存和从新版本再生产分别由已有动作处理。最后验证迟到结果、切集和接管后手改都能正确回读。 [任务与对话入口](../../../src/renderer/video/DirectorDesk.tsx#L1119) · [暂停和原号](../../../src/renderer/video/DirectorDesk.tsx#L634) · [恢复和接管条件](../../../src/renderer/video/DirectorDesk.tsx#L918) · [宿主取消语义](../../../src/core/studio/host.ts#L211) |

P0 依次解决「选中哪一镜」「提交哪一组输入」「比较的是哪一版」。P1 解决跨任务状态交接。竞品的并列比较、图形化谱系和局部 Retake 可作为后续交互参考，现有太初的镜头 ID、任务配方、候选、版本与检查点已经为本轮闭环提供了数据和操作入口。
