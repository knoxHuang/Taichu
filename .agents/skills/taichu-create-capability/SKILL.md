---
name: taichu-create-capability
description: 在太初仓库或独立 Studio SDK 中创建和扩展能力、编写运行时 Skill、接入 Agent 并验证交付。仅讨论时给出设计，不执行。
---

# 从用户目标定义能力

1. 先写一句自然需求、能独立核验的结果和一个不应执行的反例。查已有动作，优先复用。只缺方法就写运行时 Skill。确需新操作才写动作，需要自定义交互才做 Studio。
2. **独立开发**从交付的 kit/START.md 和 `node kit/scripts/team.js --inspect` 开始。使用目标套件的公开声明、组装和测试入口。独立 npm 工程查看 node_modules/taichu/START.md 和工程脚本。不要修改宿主、照搬未支持的接口或要求太初源码。
3. **仓库开发**先看 AGENTS.md 和 docs/Taichu-capability-architecture.md。单值控件和受信计算沿用现有注册与测试入口。专业包使用 docs/Taichu-Studio-SDK.md。没有可核对的契约时标明缺口，只给草案。
4. 描述动作的用途、适用目标、参数单位与范围、权限、副作用和结果。专业计算留在包内。人和 AI 共享业务实现。模型只填业务参数。运行时 Skill 用 metadata.taichu-tools 限定所需工具，说明缺参、失败与停止条件。技能和生成的代码不能自行授权。
5. 使用隔离工程，先验证声明，再实存、实调并核对结果和错误。编辑时先手调再交给 AI，检查旧请求失效、撤销回到手调值和显式保存后的重开。区分受控回包、真实模型和作品验收。交付包、审核项、业务断言与复跑入口，说明未覆盖项。不要把开发通过当成安装或发布授权。
6. 在 Host 5 中通过统一对话编辑 Studio 草稿。用审核项 `draft` 数组声明属性，按当前选区调用 `StudioProps.registerSelection`。对象、授权或本地修订变化时注销旧绑定。复用手动编辑与撤销，不创建独立 AI 输入框。检查移除选区、拒绝、未授权属性和修改前确认。
