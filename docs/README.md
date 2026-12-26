# Card Vault 文档

## 当前规则

| 需要了解的内容 | 维护入口 |
| --- | --- |
| 录入草稿、单卡履历、展墙、合影、双面画册、收藏回顾、寻卡与分享导出 | [收藏、展示与分享](./collection-guide.md) |
| 本地账户、导入导出、备份恢复、维护、制图配置及 AI 代理 | [数据与本机配置](./data-guide.md) |
| 交易、持仓、估值、汇率、统计四页签与整理提醒 | [统计与财务模型](./financial-history-model.md) |
| 字体、字级、控件、主题与扩展 | [设计规范](./development.md#design-system) |
| 开发环境、代码职责、检查、文档维护及 Windows 分发 | [开发维护](./development.md) |

应用内日常说明位于“设置 → 帮助与版本 → 使用说明”，中英文内容集中在 [user-guide-content.ts](../lib/user-guide-content.ts)，由 [UserGuide](../components/user-guide.tsx) 渲染。应用内只保留操作指引；这里维护统计口径、数据边界和工程约束。

<a id="current-release"></a>
## v1.8.2 版本说明

2026-12-26 · Windows x64 · 源码更新

本次更新沿用现有数据库结构和分享草稿格式。升级前建议[完整备份并复检](./data-guide.md#backup)。已发布的 Windows 分发包仍见 [v1.8.1](https://github.com/qlinter/card-vault/releases/tag/v1.8.1)。

### 录入与制图

- [本次展馆图](./data-guide.md#studio-entry)可沿用全局开关，也可只为本卡决定是否生图。来源照片、取景和方向随草稿保存。选项说明按需展开。
- [制图设置](./data-guide.md#studio-models)支持按样式选择读图和生图模型，同卡对比需单独确认。待确认任务可调整原照，候选图可与原照放大对照。
- 从卡牌详情的「图片展示」打开[双面画册](./collection-guide.md#双面画册)，用正背面原照在本机制作 JPG，也可用于本次分享。

### 展示与搜索

- 主人可用品牌、平行版本搜索展墙，分组计数、单卡翻页、沉浸浏览和合影选卡沿用同一筛选范围。
- 分组超过 48 个时可按名称查找和翻页。进入某个分组后自动定位到它所在的一页。访客只可查看公开卡牌的分组和数量。[展示与单卡大图](./collection-guide.md#showcase)
- 精简访客顶栏，统一展墙和列表的文字对齐，改善窄屏工具栏、英文录入表单、财务说明和分享数量排版。提高暖纸档案主题的辅助文字对比度。

### 分享选卡

- 新建分享集先显示运动类别和数量，展开或搜索时分批读取卡牌详情。编辑已有分享时直接读取已选卡，保留跨组选卡、排序、展示标题和卡牌故事。[分享展馆](./collection-guide.md#sharing)
- 草稿仅保留已选或编辑过的卡牌，兼容旧版草稿。恢复时核对卡牌是否仍在库中，读取中断时保留原草稿。

### 验证范围

[发布检查](./development.md#checks)覆盖中英文界面、录入与制图队列、分享导出、账户保护和桌面重启。AI 流程使用模拟服务，未验证在线模型的成图质量。

## 历史资料

[版本历史](./history/README.md)保存中英文摘要、来源和缺失范围，链接[逐版发布记录](./history/releases.md)及[开发与审查记录](./history/development.md)。更新当前规则和版本时请参照[文档维护](./development.md#documentation)。
