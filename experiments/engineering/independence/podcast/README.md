# 播客音量 Studio

用户手调到 60 后，要求 AI 将节目音量降低 10 点。确认后草稿应为 50。点“撤销”应恢复 60。未明确保存前，已保存的值必须保持不变。非法值和过期写入都应被拒绝。

每个工程对应一个节目。音量为 0–100 的整数，初始建议值为 75。这个包只编辑节目音量数据，不处理真实音频。无需额外依赖、外部服务或凭据。

## 复跑

1. 使用 macOS 和 Node 24.15+。在空目录解压，将带锁定依赖的 Host 4 套件放在同级的 kit 目录。下列命令使用本地已安装依赖。
2. 确认 app 目录不存在，按顺序运行以下命令。测试宿主需要在本机建立隔离工作区并连接本机 Core。

```sh
node kit/scripts/team.js --inspect
node kit/scripts/team.js review.json packs app
npm --prefix app test
npm --prefix app run test:saved
cp verify.mjs app/
node app/verify.mjs
```

3. 检查两项测试都列出 podcast_volume。业务断言应报告通过。脚本实存合成工程并调用只读工具，验证 0、100、非法值、多余字段、过期修订冲突、原号重放、已保存值与修订号。草稿断言直接调用包内编辑和撤销逻辑，输入 60、50 后撤销应得到 60。脚本不启动桌面或模型。

## 桌面复验

1. 在已启用包的测试工作区打开“播客”。首次保存 75。只读工具 podcast_volume 接受空对象，返回 revision 和 volume。
2. 用“节目音量”数值框或“音量滑杆”改至 60。通过宿主的 read_draft 读取当前草稿。要求 AI 降低 10 点。通过桌面确认 adjust_draft 后，检查数值框为 50，已保存的音量仍为 75。
3. 点击“撤销”，数值框应为 60。点击“保存”，重新打开工程。界面和只读工具都应显示 60。
4. 在试调确认前手改音量，旧请求不得覆盖该值。输入 101 时保存和试调不可用。若其他写入造成冲突，先核对本地值。“重新载入”将丢弃本地草稿。

## 使用范围和限制

- 独立开发使用 kit/START.md、kit/skills/taichu-create-capability/SKILL.md、team.js 的公开检查和组装命令、kit/package.json、taichu/studio 声明及引用类型、桌面 studio 方法签名、CLI 与 taichu/testing 声明和测试入口。
- 此包只供本地审核和组装。verify.mjs 检查业务逻辑。真实模型与桌面验收另见太初实验索引的「Studio 草稿交接」。
