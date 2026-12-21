# 独立开发一个受信 Studio

从交付的 kit 开始。运行 `node kit/scripts/team.js --inspect` 读取宿主、契约、公开入口与支持的操作。查看 `kit/src/studio.d.ts` 和它引用的类型即可。无需读取宿主实现。开发方法见 `kit/skills/taichu-create-capability/SKILL.md`。

## 最小输入

在 kit 旁新建 review.json 和 packs/。使用你自己的小写英文标识替代示例中的 meter。包 ID、action、feature 用相同的名称。目录如下。

```text
review.json
packs/meter/
  core/packs/meter/manifest.json
  core/packs/meter/index.ts
  core/packs/meter/check.json
  renderer/meter/view.ts
  renderer/meter/Editor.tsx
  desktop/meterPolicy.ts
```

以下两份声明分别用于本地组装与包清单。专业数据包使用 data，write 允许保存工程。仅需要查询时可移除 draft。imports 只列核心实现直接使用的受审外部模块。

```json
[{
  "id":"meter","action":"meter","feature":"meter","imports":["zod"],"data":"write",
  "tools":[{"name":"meter_value","version":1,"effect":"read"}],
  "draft":[{"id":"brightness","label":"亮度","unit":"档","min":1,"max":9,"scale":1,"description":"调整当前灯的亮度"}]
}]
```

```json
{"id":"meter","action":"meter","kind":"studio","api":1,"version":1,"minHost":5,"release":1,
 "title":"灯光","description":"编辑亮度","input":"document","output":"data","permission":"project","requires":[]}
```

## 公开接口

从 `taichu/studio` 导入类型。三个入口都用默认导出。包内导入用相对路径并保留 .ts 或 .tsx。不要引用宿主内部模块。所需依赖应当已在 kit 中。

1. index.ts 实现 StudioPack。parse 用严格结构校验完整工程，plan 收到 save 时返回 `{project: parse(call.args)}`。其他未知方法应拒绝。undo、redo 和版本记录由宿主管理。tools 只对已保存的工程开放。示意例子如下。

```ts
tools(read, define) {
  return [define('meter_value', '只读已保存亮度，单位档。', 'read', z.strictObject({}), () => {
    const state = read()
    return { revision: state.revision, value: parse(state.project).value }
  })]
}
```

2. check.json 的 project 是合法工程。queries 为每个公开工具给出一份合法参数。例如 `{"project":{"value":3},"queries":{"meter_value":{}}}`。私有草稿动作不进 tools、queries、CLI 或 MCP。
3. view.ts 提供 StudioView 的 label、name、Icon（lucide-react）、Editor 和 title(project)。Editor 接收 StudioProps。工程读写通过 `window.taichu.studio(scope, call?)`。scope 含 id、workspaceId、epoch、generation、base。前三类身份来自 provider 和 s，base 为当前工程修订，首次为 0。无 call 读取 state，有 call 时传入 method、args、唯一 command。检查 error、cancelled，成功后重新读 state。只提交用户明确保存的工程。切页遵守 visible，报告 dirty 和 report(state)，不要用过期返回覆盖本地草稿。
4. 桌面策略默认导出 StudioPolicy。仅有普通数据工程的保存和查询可使用 `{confirm:{}}`，无需自行提供 IPC。

## 在统一对话中编辑当前选区

从 Host 5 起，`draft` 数组列出受审的数值属性，最多 16 个。id 用小写英文字母开头，可含小写字母、数字和下划线，最长 32 字符。min、max 和读数都用整数刻度。scale 表示每个显示单位的刻度数。可选 example 提供至多 40 字的单行示例，点击只填入对话框。每次只注册一个可编辑对象，values 仅列出当前适用的受审属性。

```tsx
const register = props.registerSelection
useLayoutEffect(() => {
  if (!register || !item || locked || busy || conflict) return
  return register({
    label: '灯光 ' + position,
    target: item.id,
    base: state.revision,
    values: { brightness: item.value },
    apply(property, value) {
      if (property === 'brightness') editValue(value)
    },
    undo: undoAdjustment,
  })
}, [register, item, position, state.revision, draftRevision, locked, busy, conflict])
```

Host 7 支持从首页对话发起首次保存。经审核的包声明 `create.description`，并实现可选的 `StudioPack.create`。准备完成后返回工程数据和确认摘要，交由宿主确认、保存和回读。Host 8 可另审一个 `create.next` 制作方法，首次保存并回读后由桌面独立确认。见[契约说明](Taichu-Studio-SDK.md#host-8-的新建后继续制作)。

Host 6 支持在受审属性上声明可选的 `aliases`（最多 12 个不重复的单行别名，每个最多 40 字符）和 `deltaUnit`（相对调整的显示单位，最多 40 字符）。例如属性 `{"id":"gain","label":"原声音量","aliases":["原声","音量"],"unit":"%","deltaUnit":"个百分点","scale":1,"min":0,"max":200,"description":"调整原声"}`。增减单位与目标单位使用同一 scale。声明任一新字段时递增 release，设置 `minHost: 6`。未声明时使用原有标签和单位。多个属性共用的别名或单位不能单独确定目标。

首次保存后，宿主按可见性和授权提供注册函数。target 使用稳定对象 ID（字母、数字、下划线、点、斜线或短横线，1 至 128 字符）。label 用简短单行名称，最长 80 字符，会随对话保存。可选 recent 填写最近手调的属性 id。每次本地编辑更新不可变草稿或递增 draftRevision。依赖项须稳定。返回注销函数，切换对象或改回原值也要重新注册。apply 复用手动校验并同步更新 React 草稿。undo 恢复应用前的状态。两者不保存、不发布。

不要添加 AI 输入框。直连本机 Pi 且允许工具时，统一对话提供 `read_draft` 和 `adjust_draft` 第 2 版。读取返回 properties 和可选 recent。调整参数是 property、mode（add、subtract、set）和显示单位的 amount。确认前检查选区和差异，应用后按实际读数核对。移除选区后可继续普通对话。

确认前分别测试补充和改口。有多个属性且没有最近手调线索时，用「再减 1」触发追问，回答属性名应沿用减量。重新触发后改说另一条完整要求，核对 property、mode、amount 和真实读数。新指令不得继承旧方式。取消、另行查询、手调或切换选区后，旧问题失效。

Host 9 可通过 `StudioProps.conversation` 让统一对话承载专业委托和任务卡。按工程、剧集和用户选区确定目标，使用已有桌面批准策略和业务动作。[接入说明](Taichu-Studio-SDK.md#host-9-的-studio-对话与制作任务)。

## 组装、验证与交付

使用 macOS、Node 24.15+。如 kit 未安装锁定依赖，先在 kit 内运行 npm ci。仅组装自己信任的代码。每次选择不存在的输出目录。

```sh
node kit/scripts/team.js review.json packs app
npm --prefix app test
npm --prefix app run test:saved
```

将业务断言脚本复制到 app 并在 app 内运行。脚本可从 `taichu/testing` 导入 testHost 和 StudioError。用 `const h = await testHost()`，在 finally 中 `await h.close()`。用 `h.call(id, 'save', project)` 实存，`h.checkTools(id)` 检查目录，`h.cli('call', toolName, '{}')` 实调并核对 result，`h.read(id)` 检查修订与数据。错误检查 code。

桌面调试在 app 中运行 `npm run cli -- init /绝对路径/新工作区`，再执行 `npm start -- /绝对路径/新工作区`。真实推理需要在启动 Core 前设置本机 TAICHU_PI_DIR、TAICHU_PI_PORT。交付 review.json、packs 和独立业务断言、复跑说明，排除 kit、app、依赖、凭据和工作区。正式接入另行审核。

测试宿主的 call 支持显式指定工程修订和命令号，例如 `await h.call(id, 'save', project, '--revision', '0', '--id', 'first')`。省略修订会读当前版本。换新命令号、保留旧修订可验证 CONFLICT。原号重放必须保持输入、方法和基线不变。组装目录的完整 CLI 用法可通过不带参数的 `npm run cli` 查看。
