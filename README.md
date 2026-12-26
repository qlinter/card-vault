# Card Vault

简体中文 | [English](./README.en.md)

Card Vault 是本地优先的 Windows 球星卡收藏管理应用，基于 Next.js、React、Prisma、SQLite 和 Electron。收藏档案、图片和财务历史保存在本机；AI 与分享托管是可选外部服务。

## 当前版本

源码版本 `1.8.2` 支持逐卡取景、对比生图模型和制作双面画册，改进展墙搜索、分享选卡与访客界面。详见 [v1.8.2 版本说明](./docs/README.md#current-release)。

Windows x64 版本 `1.8.1` 的[发布页](https://github.com/qlinter/card-vault/releases/tag/v1.8.1)提供安装包 `card-vault-1.8.1-setup.exe`、便携包 `card-vault-1.8.1-portable.zip` 和 SHA-256 清单。升级前请先[完整备份](./docs/data-guide.md#backup)。

## 主要能力

- 本地账户：离线登录、退出登录、Windows 锁屏保护及恢复码；账户独立于收藏备份，应用访问保护不等于文件加密。
- 收藏管理：网格与列表筛选、最多五张原图、首图选择、草稿、模板、队列录入、人工确认的 AI 识图及单卡履历。
- 财务与统计：买卖与赠与、费用、估值、实物数量、人工汇率，总览／趋势／结构／明细及收藏回顾。
- 展示与分享：访客展墙、可生成或本地上传的展馆图、筛选卡牌合影、沉浸式浏览、可编辑分享集和静态网页导出。
- 数据与设置：CSV/XLSX 导入预演和冲突保护撤销、完整备份恢复、目标与寻卡、四种应用主题及按设备保存的 AI 代理配置。

本项目没有独立手机应用；窄视口检查主要覆盖分享网页与桌面窄窗口。

## 本地启动

使用 Node.js 24.x（最低 24.15.0）和项目锁文件：

```powershell
npm ci
npm run db:init
npm run build
npm run electron
```

也可运行 `start-desktop.bat`。开发环境、检查命令与代码职责见[开发维护](./docs/development.md)；打包和签名见[Windows 分发](docs/development.md#windows-distribution)。执行数据库初始化前请确认使用的是预期的数据路径。

## 文档

[文档总入口](./docs/README.md)按功能索引操作指南和开发资料。[版本历史](./docs/history/README.md)收录中英文摘要、发布结果与开发记录。应用内可打开「设置 → 帮助与版本 → 使用说明」。
