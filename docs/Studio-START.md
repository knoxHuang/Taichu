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
  "draft":{"label":"亮度","unit":"档","min":1,"max":9,"scale":1,"description":"调整当前灯的亮度"}
}]
```

```json
{"id":"meter","action":"meter","kind":"studio","api":1,"version":1,"minHost":4,"release":1,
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

## 给当前数值绑定草稿试调

Host 4 的 draft 是审核项。标签和说明由审核声明提供。min、max、value 都用整数刻度，scale 表示一个显示单位包含的刻度数。每个 Studio 同一时刻只挂载一个已审核属性。工程至少已保存一次，选中对象本身可以尚未保存。把调用放入自定义编辑器 JSX。

```tsx
{!locked && !busy && !conflict && props.draft?.({
  target: item.id,
  base: state.revision,
  revision: draftRevision,
  value: item.value,
  apply: next => editValue(next),
})}
```

target 用稳定对象 ID（字母、数字、下划线、点、斜线或短横线，1 至 128 字符）。revision 用每次本地编辑递增的序号或不可变草稿对象。不要传每次渲染新建的对象。apply 复用手动逻辑，同步校验并更新当前 React 草稿，不能发请求、保存或发布。宿主收到新一帧的实际值才算成功。包负责撤销到应用前的手调状态。锁定、正在保存、冲突或无选区时卸下绑定。

本机直连 Pi 可用、启用通用对话并允许工具时，草稿入口只提供 read_draft 和 adjust_draft。调整支持增加、减少、设置三个模式。模型只填显示单位的数值。每次写草稿都需要桌面确认。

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
