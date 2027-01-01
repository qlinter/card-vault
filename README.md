# Card Vault

简体中文 | [English](./README.en.md)

Card Vault 是 Windows 上的个人球星卡收藏工具。卡牌档案、原图、交易与估值保存在本机。离线即可录入、查找、统计和展示，AI 与对外分享按需使用。

## 当前版本

Windows x64 `1.8.3` · [发布页与 SHA-256 校验清单](https://github.com/qlinter/card-vault/releases/tag/v1.8.3) · [版本说明](./docs/README.md#current-release)

- 日常安装使用 [card-vault-1.8.3-setup.exe](https://github.com/qlinter/card-vault/releases/download/v1.8.3/card-vault-1.8.3-setup.exe)。
- 免安装使用 [card-vault-1.8.3-portable.zip](https://github.com/qlinter/card-vault/releases/download/v1.8.3/card-vault-1.8.3-portable.zip)，请先完整解压。

升级前请[完整备份并复检](./docs/data-guide.md#backup)。便携包只包含程序，换机时需另行迁移收藏。账户与恢复码独立于收藏备份，请单独保管。

## 本地启动

从源码运行时，请使用 Node.js 24.x（最低 24.15.0）并双击 [start-desktop.bat](./start-desktop.bat)。脚本会检查依赖并在需要时重新构建当前工作区。首次运行需要联网。手动启动、测试与打包见[开发维护](./docs/development.md)。

## 使用指南

[录入、展示与分享](./docs/collection-guide.md) · [统计与财务](./docs/financial-history-model.md) · [账户、导入与备份](./docs/data-guide.md) · [文档索引](./docs/README.md) · [版本历史](./docs/history/README.md)

应用内帮助位于「设置 → 帮助与版本 → 使用说明」。
