# Card Vault

[简体中文](./README.md) | English

Card Vault is a local-first Windows sports-card collection application built with Next.js, React, Prisma, SQLite and Electron. Archives, images and financial history stay on the computer; AI and share hosting are optional external services.

## Current version

Source version `1.8.2` adds per-card framing, model comparisons and double-sided albums. It also improves Showcase search, card selection for sharing and guest browsing. See the [v1.8.2 notes](./docs/README.md#current-release).

Find the Windows x64 installer `card-vault-1.8.1-setup.exe`, portable archive `card-vault-1.8.1-portable.zip` and SHA-256 checksums on the [`1.8.1` release page](https://github.com/qlinter/card-vault/releases/tag/v1.8.1). Make a [full backup](./docs/data-guide.md#backup) before upgrading.

## Main capabilities

- Local accounts: offline sign-in, sign-out, Windows screen-lock protection and recovery codes. Accounts stay separate from collection backups; access protection does not encrypt files.
- Collection management: grid and list filters, up to five original photos, front-image selection, drafts, templates, queued entry, AI recognition with manual review and card timelines.
- Finance and statistics: purchases, sales, gifts, expenses, valuations, physical quantities, manual exchange rates, Overview/Trends/Structure/Details and Collection Recaps.
- Viewing and sharing: guest browsing, AI-generated or locally uploaded studio photos, group photos of filtered cards, immersive galleries, editable share collections and static website exports.
- Data and settings: CSV/XLSX import previews and conflict-aware undo, full backup/restore, Wishlist and Search, four application themes and device-local AI proxy settings.

There is no separate mobile app. Narrow-viewport checks mainly cover shared webpages and narrow desktop windows.

## Run locally

Use Node.js 24.x (24.15.0 or later) and the project lockfile:

```powershell
npm ci
npm run db:init
npm run build
npm run electron
```

Alternatively, run `start-desktop.bat`. See [Development and maintenance](./docs/development.md) for setup, checks and code responsibilities, and [Windows distribution](docs/development.md#windows-distribution) for packaging and signing. Confirm the intended data path before database initialization.

## Documentation

Browse the [documentation index](./docs/README.md) by feature or see [Version history](./docs/history/README.md) for bilingual summaries, release results and development records. In the app, open Settings → Help & version → User guide.
