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
## v1.8.3 版本说明

2027-01-01 · Windows x64 · [下载与校验](https://github.com/qlinter/card-vault/releases/tag/v1.8.3)

升级前请[完整备份并复检](./data-guide.md#backup)。首次打开收藏库会补充「是否同背」字段，旧卡默认为「非同背」。已有财务流水保持原样。

| 功能 | 本次变化 |
| --- | --- |
| [收藏与录入](./collection-guide.md#archive) | 增加手动同背标记和筛选。下拉和排序即时生效，文字停顿 300 毫秒或按回车后查询。可搜索草稿、恢复缺图草稿，批量识别同一项目时拦截重复请求。 |
| [展馆图](./data-guide.md#studio-entry) | 选图、取景与样式集中设置，按需开启「保存后生成展馆图」。首图、旋转和名称对齐，模型配置收进高级设置。 |
| [页面与导航](./development.md#design-system) | 主导航固定在顶栏右侧。减少收藏、展示和统计切换时的重复查询与图片加载。统一标题、字体、表单和操作区，保留四种主题。 |
| [备份与数据](./data-guide.md#backup) | 常用入口为备份和恢复。表格导入、导出和存储检查分别展开。工作库不能直接指向备份副本。 |
| [表格与财务](./data-guide.md#import) | 提供 Excel 模板，支持断点续导、只预演未完成行和继续撤销。校验数量及币种，支持中文估值来源。 |
| [分享](./collection-guide.md#sharing) | 导出时复核私密卡、照片与最新状态。画册变化计入本机差异报告，分享包排除该报告。删除前二次确认，旧页面无法删除已更新的分享集。 |
| [组合分析](./financial-history-model.md) | 可在本机分析。联网前确认服务商和发送范围，仅发送计数、比例、记录覆盖率和是否筛选。 |

**升级后请留意**　旧 ZIP 和已上传站点不会自动改变。再次分享前请检查旧版 `EXPORT-DIFF.md` 与展示图，必要时重新导出并替换。旧版开始的导入请从原批次继续。

## 历史资料

[版本历史](./history/README.md)保存中英文摘要、来源和缺失范围，链接[逐版发布记录](./history/releases.md)及[开发与审查记录](./history/development.md)。更新当前规则和版本时请参照[文档维护](./development.md#documentation)。
