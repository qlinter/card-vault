# 开发与维护

源码版本和依赖版本以 [package.json](../package.json) 与 [package-lock.json](../package-lock.json) 为准；当前交付状态见[版本入口](./README.md#current-release)。本文件只维护可复用流程，不记录每轮测试数字。

## 开发环境

使用 Node.js 24.x（最低 24.15.0）和 `package.json` 指定的 npm。日常启动见 [README](../README.md#本地启动)。手动启动时，在项目根目录按顺序执行以下命令。初始化前请核对目标数据路径。

```powershell
npm ci
npm run db:init
npm run build
npm run electron
```

首次启动需要下载依赖和 Electron。npmmirror 环境可使用对应 Electron 镜像，也可通过 `ELECTRON_MIRROR` 配置。

本地服务优先使用 3000–3019，端口占用或被 Windows 保留时由系统分配回环端口。开发配置位于 `%APPDATA%\Card Vault Development`；实际收藏路径以设置中的存储信息为准。路径迁移必须使用应用入口，规则见[数据管理](./data-guide.md#backup)。

所有测试退出后，可运行 `npm run clean:cache` 清理 Next 编译缓存、TypeScript 增量信息、测试报告，以及界面测试自动创建的模拟收藏库和登录状态。`logs/` 混存验收记录、可复用的测试浏览器和原始制图素材，应按用途清理。便携包验收使用独立临时目录，退出测试进程后清除解压副本，保留发行附件和校验报告。收藏、备份、配置及已发布分发文件各自独立存放。

归档依赖 `archiver-utils` 的两条依赖链使用支持 `glob.sync` 的新版 glob。构建工具中的 `@electron/asar` 和旧版 `rimraf` 仍需要回调接口，不能直接对全部 glob 强制替换。升级后分别运行 `npm run audit:prod` 和 `npm run audit:all`。

开发依赖中的 node-gyp 和 TypeScript 项目查找通过 `tools/build-glob` 使用 glob，只提供这两个调用方使用的文件查找方法。桌面构建使用 tar 8，node-gyp 需使用支持流式输入参数的 13.2 或兼容版本。升级这些工具后，用 `npm ci`、`node --test tests/build-glob.test.js tests/build-archive.test.js` 和 `npm run audit:all` 检查文件匹配、归档、解压及依赖审计结果。更新 ExcelJS 的 unzipper 依赖后，运行 `npm run test:management` 和 `npm run test:export`，验证 XLSX 导入、导出及流式读取。

## 代码职责

| 位置 | 职责 |
| --- | --- |
| `app` | 页面路由与 HTTP／表单操作入口 |
| `components` | 界面和交互状态；同类控件遵循设计规范 |
| `lib` | 领域规则、校验、服务和共享类型 |
| `electron` | 桌面窗口、IPC、设备配置与存储流程 |
| `scripts` | 初始化、检查、基准与发布工具 |
| `tests` | 模块、业务、界面回归，冻结核算对照与截图基线 |

按 ID 扫描卡库用 [cardPages](../lib/card-batches.ts)，已知 ID 集合用 `cardBatches` 分批，分享集按原顺序关联图片用 `orderedCards`。分批仅限制单次查询规模。需要一致性时，在同一事务或快照里读取，跨请求使用 [dataRevision](../lib/prisma.ts) 核对。合影目录首次下发全部 ID、私密状态和可用性，详情按 100 张加载，图片解码在事务外执行。

请求大小由 [request-body.ts](../lib/request-body.ts) 按流累计字节，无论是否声明 Content-Length。文本用 `readRequestText`，JSON 对象用 `readJsonObject`，上传用 `readBoundedFormData`。图片数量和字节上限集中在 [card-image-limits.js](../lib/card-image-limits.js)，保存时另外校验格式与解码结果。

[import-workbook.ts](../lib/import-workbook.ts) 处理表格上传、工作簿读取和模板。[tabular-data.js](../lib/tabular-data.js) 统一行列限制、压缩包检查和 CSV 转义。流式导出按行编码，只在开头写一次 BOM。[card-export-selection.ts](../lib/card-export-selection.ts) 共用选卡上限、去重和状态恢复逻辑。

财务计算统一由 `financial-reporting.ts` 编排，币种和历史投影独立维护。组合统计由 `portfolio-batch.ts` 分批聚合，导航、类型和明细选择各在相应模块；服务缓存受资料修订号与有效期约束。冻结参考实现仅用于测试，不成为运行时依赖。

桌面和命令行从 `lib/storage-paths-core.js` 解析数据路径，Web 层入口为 `lib/storage-paths.ts`。编码检查覆盖源文件和测试，跳过本机数据、上传目录、备份、构建产物与测试运行目录。

录入与详情复用 `FinancialRecordFields`，录入与导入的初始财务写入复用 `card-entry-finance-service.ts`。回顾页面和导出由 [collection-recap-service.ts](../lib/collection-recap-service.ts) 按指定 ID 分批读取代表卡牌并恢复选择顺序，共用统计定义。并发、超时和清理规则见[导出资源与规模边界](./data-guide.md#导出资源与规模边界)。下载测试核对文件内容与 `X-Export-Size`，如有 `Content-Length` 也一并校验。

桌面顶栏和各页共用容器宽度，收藏、展示、统计靠右，窄窗下单独成行。收藏页仅复用同一库同一数据版本的筛选选项，卡牌、计数与估值仍在同一事务中读取。展墙只检查展馆图的文件结构，实际下载时再校验像素，图像不可用时回退到原照缩略图及其旋转角度。

统计页在读取原始记录的同一轮中汇总最近 7 天和 30 天的活动。数据版本、未来事件或时间边界到达都会使缓存失效。统计周期和跟进状态在每次进入总览时重新读取，整理页保留按需获取任务列表的接口。

收藏和统计的筛选字段由 `portfolio-analysis-scope.ts` 定义，首页单独处理排序。展墙和浏览接口使用 `showcase.ts` 的搜索范围与排序，展签字段由 `showcase-presentation.ts` 定义。浏览收藏回顾时按数据库解码后的日期判断期间，翻页游标按实际扫描批次推进。

录入的已有图片和队列图片共用旋转状态与回调。展馆图样式与模型默认值集中在 [ai-settings-core.js](../lib/ai-settings-core.js)，录入、服务端和设置页使用同一组样式。单卡编辑页与任务窗口共用展馆图对照和放大组件。采用或放弃时校验首图、成品与预览版本。补图窗口按需加载卡牌，入队前核对列表及摄影设置。

录入控件的展开、焦点与错误关联统一放在 `card-form-display.ts`。清理错误提示时保留字段原有的辅助说明。草稿保存与切换由录入页面编排，删除失败须保留列表并允许重试。

<a id="sharing-code"></a>
### 分享选卡与导出

- [share-picker.ts](../lib/share-picker.ts) 定义选卡批量限制和草稿初值。[ShareCardFields](../components/share-card-fields.tsx) 统一排序、展示标题和故事输入。搜索与分批补载见[制作流程](./collection-guide.md#制作流程)。
- `share-theme-domain` 定义公开文案，`share-theme-generation` 负责生成、JSON 修复和兜底。取消信号传至主请求与格式修复，取消后停止重试和兜底。`share-media-service` 管理封面和背景。
- AI 文案与导出显式选择公开字段，预览与导出复用 `toPublicExportCard`。公开类型位于 `share-export-types.ts`，`share-export-render.ts`、`share-gallery-styles.ts`、`share-gallery-runtime.ts` 分别维护 HTML、CSS 和浏览器交互。校验模块不反向定义渲染依赖的类型。

<a id="account-security"></a>
## 账户与访问保护

`lib/account-store.js` 是 Node 与 Electron 共用的账户状态机：原子替换配置、跨进程写锁、初始化标记、随机盐 scrypt（N=32768、r=8、p=3）密码哈希、160 位随机恢复码及 SHA-256 摘要。密码不修剪、不强制字符组合；连续失败从第五次开始递增等待，最多 60 秒，成功验证清零。配置不可读、结构错误或初始化后缺失均拒绝访问，不回落到创建账户。实现参考 [Node.js crypto](https://nodejs.org/api/crypto.html) 与 [OWASP 身份验证指南](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)。

密码长度范围 8–128 由 `lib/account-password-policy.json` 统一维护，创建、重设和修改密码共用。输入框按 Unicode 字符进行原生约束校验，提交不合规密码时弹出本地化提示；服务端独立校验相同范围。

客户端状态读取、退出遮罩和返回登录统一由 `account-client.ts` 管理。更换恢复码后，账户边界卸载收藏与设置内容，仅显示本次恢复码；`recoveryPending` 只对有效的待确认令牌返回，不授予页面、API 或 IPC 权限。确认页可通过定时校验及窗口焦点切换，保存确认后撤销会话并返回登录。恢复码不存入浏览器持久存储。

账户会话使用独立 HttpOnly、SameSite=Strict 的会话 Cookie，配置仅保存 256 位随机令牌的摘要。每次登录轮换令牌；Windows 锁屏、退出登录、重设或修改密码撤销旧令牌。会话绑定桌面主进程的随机运行身份，本地服务重启保留，完整应用重启失效。顶栏只保留设置和语言工具；账户管理位于设置的“账户与安全”，退出登录由 `SettingsSignOut` 在设置底部操作行右侧独立呈现，与左侧帮助入口并列，无需展开任何区域。帮助展开内容位于该操作行下方。不提供独立账户菜单或手动锁定；没有闲置自动锁定，不打断赏卡。

`proxy.ts` 先检查原有桌面本地服务令牌，再检查独立账户会话。仅登录页、账户端点、最小健康检查与明确列出的静态资源允许匿名；页面、API、图片、分享和导出均受保护。所有写请求验证已校验的本机 Host 与 Origin，服务端动作另在入口调用 `requireAccount`，避免通过公开登录路由提交受保护动作。响应禁止缓存；客户端在退出登录、Windows 锁屏、旧页面恢复及会话失效时遮罩并硬跳转登录，清除路由内存状态。桌面退出使用 `signOutAccount` 桥接及 `card-vault:sign-out-account` IPC；系统锁屏继续通过主进程撤销会话，二者共用内部保护逻辑。

应用响应采用 `Referrer-Policy: same-origin`，使原生 CSV/XLSX 表单保留可校验的 Origin，同时不向外部站点透露来源地址；继续拒绝缺失或 `null` 的写请求来源。浏览器行为参见 [MDN Referrer-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy)。原图和分享媒体禁止长期缓存；登录状态变更发送缓存清理头，桌面启动与锁定另清理 HTTP 缓存，避免旧版本媒体缓存绕过保护。

Electron 的存储和 AI IPC 在同源及主框架验证后校验账户 Cookie；锁屏操作立即隐藏窗口、撤销账户会话并加载登录页，Windows 解锁不自动登录。已开始的事务与存储工作按既有一致性流程结束，新请求被拒绝。账户配置不在收藏备份范围内，见[账户数据边界](./data-guide.md#account-security)。

文件选择返回及清理／恢复确认前后再次验证登录，防止锁屏前打开的对话框在锁定后启动修改。已经进入写入或备份阶段的任务继续按原有事务与回滚规则结束。

测试必须使用独立 `CARD_VAULT_ACCOUNT_PATH` 和运行身份；共享 HTTP／桌面测试工具通过真实创建与登录接口取得会话，不提供生产环境跳过认证的开关。账户测试还需覆盖匿名媒体、服务端动作、IPC、会话重放、窗口重启及锁屏事件。模块测试按改动需要执行。

本机访客授权属于账户设置。主人和访客使用独立的 HttpOnly Cookie，共用当前运行期内的一份会话槽；交接、主人登录、退出及锁屏会撤销上一身份。访客入口只允许展墙、单卡展示、赏卡的只读查询以及关联公开卡牌的媒体。展墙搜索仅匹配访客可见的字段，赏卡接口不提供按出售状态或财务回顾筛选。图片读请求及缩略图生成均重新核对档案公开状态。

<a id="design-system"></a>
## 界面设计

共享尺寸、字重、字体和行高以 [design-tokens.css](../app/styles/design-tokens.css) 为准。先检查 PC 常用窗口，再检查 320px 窄屏、中英文长字段和键盘焦点。

| 用途 | 字号 | 字重 |
| --- | --- | --- |
| 页面主标题 | 28px，640px 及以下为 24px | 700 |
| 弹窗标题 | 24px | 600 |
| 模块标题 | 18px | 600 |
| 卡牌／子模块标题 | 16px | 600 |
| 正文、普通输入与常规按钮 | 14px | 正文／输入 400，按钮 500 |
| 字段标签、紧凑按钮和表格内容 | 13px | 标签／按钮 500，表格正文 400 |
| 注释、辅助信息、图表刻度 | 12px | 400，必要的状态强调使用 500 |

- 管理界面使用 Segoe UI、Microsoft YaHei UI、Microsoft YaHei、PingFang SC 和系统无衬线回退。统一使用 PageHeading 放置主标题、返回入口和常用操作，首页与展墙沿用同一层级。键位与代码用等宽字体；财务数值使用等宽数字。统计摘要为 20–28px，回顾重点数量为 36px。
- 常规输入和按钮以 40px 为基准，紧凑控件为 36px，图标工具为 32px。触屏规则保留至少 44px 的目标区域。控件圆角为 8px，面板为 12px。文件输入在 40px 外框内垂直居中。
- 主操作、次要操作、取消和危险操作使用现有公共按钮角色。多行文字允许控件自然增高。正文、链接、财务状态和按钮文字的对比度目标为 4.5:1。
- `lib/vault-mark.ts` 为桌面、顶栏、登录和锁屏共用的标志。B+ 竞速连字采用透明背景、无描边，午夜主题在 `app/themes.css` 中切换字色。改动图形或默认配色后，执行 `npm run make:icon` 更新 `build/icon.png` 和 `build/icon.ico`，再用 `npm run make:icon -- --check` 核对。Windows 窗口、安装/卸载程序与浏览器图标使用同一 ICO。导航及设置分区图标由 `components/workspace-icon.tsx` 提供，随主题换色，保留可见标签。收藏缩略图完整显示卡边，列表视图限制图片高度。窄窗下优先换行，检查英文长标签以及筛选展开时的宽度。
- 收藏单卡以同高的图片和资料面板排版。资料使用标签与值对齐的行，窄窗改为单栏。展馆作品标题使用 Georgia、Times New Roman 和 SimSun；展馆控件沿用管理界面的字号。分享集的成品主题和回顾长图分别由各自的渲染器控制。

<a id="themes"></a>
### 应用主题与扩展

经典、极简展厅、午夜典藏和暖纸档案由 [app-themes.ts](../lib/app-themes.ts) 注册。根布局在首屏读取一年期本地 Cookie `card_vault_app_theme`，仅接受注册表中的 ID，未知值回退到经典。应用主题偏好独立于收藏数据库。

新增主题时，将压缩后的背景存入 `public/app-themes/`，在注册表补齐唯一 ID、中英文名称及颜色。组件引用公共颜色变量，必要的主题预览样式在 `app/themes.css` 维护。分享集主题登记在 `lib/share-themes.ts`，独立于应用配色。

运行主题单元测试、[界面一致性测试](../tests/ui/design-consistency.spec.mjs) 和[主题切换测试](../tests/ui/themes.spec.mjs)。检查首屏、主要页面、窄窗和分享预览，再决定是否更新截图基线。

<a id="checks"></a>
## 检查与基准

| 命令 | 用途 |
| --- | --- |
| `npm run check:encoding` / `check:docs` / `check:metadata` | 编码、递归文档链接／锚点／索引和版本元数据 |
| `npm run check:architecture` / `lint` / `typecheck` | 本地模块存在性、循环依赖、客户端边界、静态检查 |
| `npm run test:coverage` | 模块测试与覆盖率门槛 |
| `npm run build` | 生成 Prisma 客户端、前置检查与生产构建 |
| `npm run test:security` / `test:card` / `test:share` / `test:showcase` / `test:management` / `test:protections` / `test:scout` / `test:export` | 隔离数据与模拟服务下的业务、安全及导出验证 |
| `npm run test:studio` | 用隔离数据库和模拟服务验证本次取景、选卡暂停、判卡复用、单独复核、收费确认、队列中断恢复、额度不足和图片版本冲突，不调用在线模型 |
| `npm run test:ui` | 中英文、主题、窗口尺寸与严格截图比较 |
| `npx playwright test tests/ui/group-photo.spec.mjs tests/ui/group-photo-ai.spec.mjs` | 复查四种合影构图、四款摄影样式混排、手动校准和模拟展台精修 |
| `npm run test:desktop` / `test:desktop:ai` / `test:desktop:collection` / `test:desktop:account` / `test:proxy:pac` | 桌面启动、AI 删除、回顾／展馆、登录／锁屏／IPC 和真实 PAC 规则 |
| `npm run test:desktop:launcher` / `test:desktop:runtime` | 隔离启动器及 Electron 沙箱、预加载和页面返回；会重建本地构建 |
| `npm run check:release` | 完整源码门槛；不生成分发文件 |
| `npm run audit:all` / `audit:prod` | 向 npm registry 查询全部／生产依赖安全公告 |
| `npm run benchmark` / `benchmark:dense` / `benchmark:data` / `benchmark:export` | 合成收藏、密集财务与图片、数据工作区、流式导出基准 |
| `npm run benchmark:portfolio-history` / `benchmark:portfolio-workload` | 与冻结实现对照结果、耗时和内存 |

`npm run test:export` 包含 999、1,000、1,001、2,250 和 10,000 张合成档案的回归，核对导出范围、档案和流水关联以及制图和分享入口。

先完成生产构建，再用锁文件对应的 Playwright Chromium 运行界面测试。已有浏览器缓存时配置 `PLAYWRIGHT_BROWSERS_PATH`。UI 使用单个工作进程和隔离数据库。桌面测试可能准备新构建，应与浏览器测试串行执行。测试中请勿同时启动第二套 UI 测试、重建或清理 `.next`。逐张确认有意的截图变化再更新基线，保留严格比较。

桌面账户、AI 与收藏回顾测试共用 [launchTestDesktop](../scripts/test-desktop-session.js)，按本次启动日志判断就绪。账户测试从未登录状态开始，其他两组先在隔离目录登录测试账户并切换语言。

测试不得依赖个人收藏或真实 API Key。合成数据的规模、机器条件和测量方式须随结果记录，不能把函数速度当作整页速度，也不能将一次采样当作通用性能保证。既有观测保存在[历史基准](./history/development.md#data-benchmarks)。

<a id="documentation"></a>
## 文档维护

- 每条现行规则只在[对应指南](./README.md)维护一次。两份 README 保留产品介绍、当前版本、下载与本地启动方式，功能说明直接链接到指南。
- 在[文档首页](./README.md#current-release)维护当前版本变化、兼容性和验证范围，保留 `current-release` 锚点。发布文件、签名和哈希以该提交的构建清单和 GitHub 发布页为准，测试日志留在本机或 Actions。
- 开始下一版时，将已发布版本说明并入[发布归档](./history/releases.md)，保留版本锚点，在[双语历史](./history/README.md)追加一行。历史数据保持原样。
- 同步更新中英文入口、应用内版本信息和文档索引。两份 README 和文档首页的下载链接指向同一已发布版本，源码版本可先行。用 `npm run check:docs` 和 `npm run check:metadata` 核对链接、锚点、历史覆盖、版本号和文件名。

<a id="windows-distribution"></a>
## Windows 分发与签名

Card Vault 的 Windows 代码签名是可选增强。`npm run release:win` 在配置受信任的 Authenticode 身份时会自动签名并验证 `Card Vault.exe` 和 NSIS 安装器；没有签名凭据时仍会生成经过结构、版本、运行时和 SHA-256 检查的未签名安装包与便携 ZIP。

未签名产物不能证明发布者身份，Windows 很可能显示“未知发布者”或 SmartScreen 提示；SHA-256 清单只能验证下载文件是否与发布文件一致，不能替代发布者身份认证。代码签名可以证明发布者身份和文件完整性，并消除“未知发布者”身份提示。SmartScreen 还会结合证书与下载信誉判断风险，因此任何签名方案都不能保证新文件第一次下载时绝对不显示 SmartScreen 提醒。

<a id="windows-执行前提"></a>
### 执行前提

Electron 版本以锁文件为准。`package:win` 会先准备并校验 Electron 二进制，再执行打包。

Windows 打包需要可用的 Git 和已认证的 GitHub CLI（`gh`）。本地执行 `npm run check:release` 只做检查，不生成安装文件。

运行脚本白名单由 `scripts/release-runtime-files.js` 统一维护，构建配置与产物检查共用。安装包只包含初始化、存储、缩略图所需的脚本；测试、基准、发布工具、固定测试时钟及源码映射全部排除。业务冒烟脚本从源码侧使用包内 Electron 的 Node 运行时启动，服务与初始化路径明确指向包内应用，避免为测试交付整套开发工具。

<a id="windows-无证书发布"></a>
### 无证书发布

无需设置任何签名环境变量，直接运行：

```powershell
npm.cmd run release:win
```

流程会明确输出 `unsigned`，并要求安装器与便携包中的主程序均保持未签名状态，避免混用签名异常或部分签名的文件。发布时应同时提供 `SHA256SUMS.txt`，并在下载说明中明确提示 Windows 可能出现安全提醒。

<a id="windows-方案一pfx-代码签名证书"></a>
### 方案一：PFX 代码签名证书

从受 Windows 信任的代码签名 CA 获取 Authenticode 证书，并在当前 PowerShell 会话或 CI Secret 中设置：

```powershell
$env:WIN_CSC_LINK = 'D:\secure\card-vault-signing.pfx'
$env:WIN_CSC_KEY_PASSWORD = '<PFX password>'
npm.cmd run release:win
```

`WIN_CSC_LINK` 也可以是 electron-builder 支持的安全 URL 或 Base64 内容。不要把 PFX 和密码写进项目 `.env`；证书应保存在工作区之外。

<a id="windows-方案二证书存储或-ev-证书"></a>
### 方案二：证书存储或 EV 证书

证书已安装在 Windows 个人证书存储，或 EV 私钥位于硬件令牌时，可按证书主题或 SHA-1 指纹选择身份：

```powershell
$env:CARD_VAULT_SIGNING_SUBJECT = '<certificate Subject/CN>'
$env:CARD_VAULT_SIGNING_SHA1 = '<certificate thumbprint>'
npm.cmd run release:win
```

文件摘要和时间戳摘要仍使用 SHA-256。

<a id="windows-方案三microsoft-artifact-signing"></a>
### 方案三：Microsoft Artifact Signing

在 Microsoft Artifact Signing 中创建账户与证书配置文件，并为发布应用注册授予签名权限：

```powershell
$env:CARD_VAULT_AZURE_SIGN_ENDPOINT = 'https://<region>.codesigning.azure.net'
$env:CARD_VAULT_AZURE_SIGN_ACCOUNT = '<signing account>'
$env:CARD_VAULT_AZURE_SIGN_PROFILE = '<certificate profile>'
$env:CARD_VAULT_AZURE_SIGN_PUBLISHER = '<certificate publisher CN>'
$env:AZURE_TENANT_ID = '<tenant id>'
$env:AZURE_CLIENT_ID = '<application client id>'
$env:AZURE_CLIENT_SECRET = '<client secret>'
npm.cmd run release:win
```

一旦开始配置 Microsoft Artifact Signing，所有 `CARD_VAULT_AZURE_SIGN_*` 与 `AZURE_*` 变量必须完整提供；部分配置会在清理旧发布文件之前中止，避免误以为已经签名。

<a id="windows-发布流程"></a>
### 发布流程

将最终提交推送到 master，等待同一提交的 GitHub Quality 工作流中 `release-check` 通过，再从干净工作区打包。发布脚本通过 GitHub CLI 按提交号核对最新 push 运行及其 `release-check` 任务，跳过的任务不算通过。打包前再次核对提交和工作区，打包工具不会自动发布。源码或锁文件更改后重新检查。发布时，版本标签、构建清单和发布页须指向同一提交。

| 命令 | 覆盖范围 |
| --- | --- |
| `npm run release:win` | 完整流程，执行源码检查、生产构建、打包与包内实测 |
| `npm run release:win -- --from-quality` | 复用当前提交在 GitHub 上已通过的 `release-check`。本地重查依赖、生成 Prisma 客户端、生产构建并完成包内实测和产物校验 |
| `npm run release:win:package` | 适用于已完成源码验收的重新打包。校对依赖与锁文件，生成 Prisma 客户端并重建生产版本。跳过完整源码检查和包内运行测试，保留依赖审计、结构、版本、签名、大小及哈希校验 |
| `node scripts/release-win.js --package-only --plan` | 只显示执行计划 |
| `npm run package:win` | 本地基础打包，仅生成安装版 |

完整流程先检查签名配置和全部依赖，审计达到 high 门槛即停止。源码检查通过后用 electron-builder 生成安装版，核验安装器与主程序的签名状态，逐字节比对桌面图标和 favicon。包内复测覆盖健康端点、卡牌、分享、数据管理、流式导出和实际桌面操作。最后生成便携 ZIP 与 SHA-256 清单，复核压缩包内主程序的签名状态。

脚本以 `scripts/release-plan.js` 中的文件名规则生成安装包、便携 ZIP 和 `SHA256SUMS.txt`。`dist/release-<版本>.json` 记录提交、GitHub Quality 链接与结果、源码及锁文件哈希、构建 ID、依赖版本、签名模式、产物大小、哈希和实际执行的检查。源码清单与架构检查共用目录及根模块定义，包含 `proxy.ts`。发布前重新读取最终文件核对清单。

<a id="windows-github-actions"></a>
### GitHub Actions

经确认后手动运行 `.github/workflows/release-windows.yml` 可在 GitHub Windows Runner 上生成 Windows 产物。不配置签名 Secrets 时生成未签名产物；需要签名时任选一种方式配置仓库 Secrets：

- PFX：`WINDOWS_CERTIFICATE_BASE64`、`WINDOWS_CERTIFICATE_PASSWORD`
- Microsoft Artifact Signing：`CARD_VAULT_AZURE_SIGN_ENDPOINT`、`CARD_VAULT_AZURE_SIGN_ACCOUNT`、`CARD_VAULT_AZURE_SIGN_PROFILE`、`CARD_VAULT_AZURE_SIGN_PUBLISHER`、`AZURE_TENANT_ID`、`AZURE_CLIENT_ID`、`AZURE_CLIENT_SECRET`

质量工作流只运行检查。Windows 工作流将安装包、便携包、SHA-256 清单与构建清单保存为 Actions 产物，仍需单独发布 GitHub Release。

<a id="windows-手工复核"></a>
### 手工复核

发布后可再次检查安装包签名：

```powershell
$releaseVersion = (Get-Content -LiteralPath '.\package.json' -Raw | ConvertFrom-Json).version
Get-AuthenticodeSignature -LiteralPath ".\dist\card-vault-$releaseVersion-setup.exe" |
  Format-List Status,StatusMessage,SignerCertificate,TimeStamperCertificate
```

签名发布预期 `Status` 为 `Valid`，并同时显示签名者和时间戳证书；未签名发布预期为 `NotSigned`。两种模式都应在一台干净 Windows 设备上检查安装体验，未签名模式应预期出现“未知发布者”或 SmartScreen 提示。

<a id="windows-官方参考"></a>
### 官方参考

- [Microsoft：SmartScreen reputation for Windows app developers](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)
- [Microsoft：Time Stamping Authenticode Signatures](https://learn.microsoft.com/windows/win32/seccrypto/time-stamping-authenticode-signatures)
- [electron-builder：Windows Code Signing](https://www.electron.build/docs/features/code-signing/code-signing-win/)
