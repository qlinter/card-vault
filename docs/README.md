# Card Vault 文档

## 当前规则

| 需要了解的内容 | 维护入口 |
| --- | --- |
| 录入草稿、单卡履历、展墙、合影、收藏回顾、寻卡与分享导出 | [收藏、展示与分享](./collection-guide.md) |
| 本地账户、导入导出、备份恢复、维护、制图配置及 AI 代理 | [数据与本机配置](./data-guide.md) |
| 交易、持仓、估值、汇率、统计四页签与整理提醒 | [统计与财务模型](./financial-history-model.md) |
| 字体、字级、控件、主题与扩展 | [设计规范](./development.md#design-system) |
| 开发环境、代码职责、检查、文档维护及 Windows 分发 | [开发维护](./development.md) |

应用内日常说明位于“设置 → 帮助与版本 → 使用说明”，中英文内容集中在 [user-guide-content.ts](../lib/user-guide-content.ts)，由 [UserGuide](../components/user-guide.tsx) 渲染。应用内只保留操作指引；这里维护统计口径、数据边界和工程约束。

<a id="current-release"></a>
## v1.8.1 版本说明

2026-12-19 · Windows x64 · 源码更新

本版沿用现有数据库结构。升级前建议[完整备份并复检](./data-guide.md#backup)。已发布的 Windows 分发包见 [v1.8.0](https://github.com/qlinter/card-vault/releases/tag/v1.8.0)。

### 收藏与财务

- 修复勾选大量卡牌导出时漏行的问题。CSV 和 Excel 按相同筛选和选择范围取卡，完整 Excel 的档案和流水保持对应。
- 导入选择「独立实物」时分配新 ID。改动文件、映射或重复策略后需重新预演。证书号统一处理全角、空白和大小写，保留前导零。预演列出币种、金额、字段变化和批内重复行。[导入与导出](./data-guide.md#export)
- 金额支持规范千位分组。汇率保存和删除会核对原记录，删除前列出适用日期、涉及的卡数和换算记录数。统计、待完善、整理提醒按报表实际采用的报价判断是否超过 180 天。[财务口径](./financial-history-model.md)

### 图片与分享

- 制图和分享目录分批读取首图，修复千张卡库访问失败。合影页分批加载选卡资料，保留跨页勾选和顺序。[合影选卡基准](./history/development.md#v181-group-photo)
- 人工换图与模型任务分别记录。悬停可查看图片来源，批量补图可限量并跳过识别不确定的首图。已知损坏的成品不计入可用图片，需手动修复。维护页可查看失效预览和历史校准文件。[制图与合影](./data-guide.md#studio-ai)
- 应用、浏览器和 Windows 统一使用 B+「CV」竞速连字。桌面图标采用黑蓝配色、透明背景，无白边。午夜典藏主题使用浅色 C 和亮蓝色 V。

### 备份与维护

- 「检查数据健康」能定位缺失、损坏或路径无效的图片。可继续完整解码图片，或单独复检指定备份。取消检查保留上次结果。
- 同一天有多份备份时自行选定副本。切换目录前检查媒体引用，存储配置异常时停止打开收藏库。[恢复说明](./data-guide.md#backup)

### 验证与交付

- `npm run test:export` 检查 999、1,000、1,001、2,250、10,000 张卡的导出结果，逐行比对 Excel 档案与流水。合影补载校验筛选范围与数据版本。
- [Windows 构建流程](./development.md#windows-distribution)要求 GitHub Quality 通过。安装包、便携包及校验值以对应提交的构建清单为准。

## 历史资料

[版本历史](./history/README.md)保存中英文摘要、来源和缺失范围，链接[逐版发布记录](./history/releases.md)及[开发与审查记录](./history/development.md)。更新当前规则和版本时请参照[文档维护](./development.md#documentation)。
