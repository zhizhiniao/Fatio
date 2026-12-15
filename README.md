<p align="center">
  <img src="ui/fatio.png" alt="发条 Fatio Logo" width="128" />
</p>

# 发条 Fatio

**把创作、发布和复盘，放在一张工作台。——蒋啊讲出品**

面向个人创作者的 Windows 本地发布工作台。集中管理多平台账号、图文与视频草稿、发布队列和作品数据，让同一份内容按平台分别准备，并保留原稿与作品的关系。

> **1.19.0 开发者预览版** · 仅支持 Windows x64 · GitHub 标签 `v1.19.0-dev.1`

[下载 Windows x64 安装包](https://github.com/zhizhiniao/Fatio/releases/download/v1.19.0-dev.1/Fatio-Setup-1.19.0-x64.exe) · [GitHub 发布页](https://github.com/zhizhiniao/Fatio/releases/tag/v1.19.0-dev.1) · [本版变化与验证范围](docs/releases/v1.19.0-dev.1.md) · [使用说明](docs/USAGE.md) · [反馈问题](https://github.com/zhizhiniao/Fatio/issues)

## 从选题到复盘

**工作台**优先显示一件需要处理的事。先核对到期发布和异常任务，再继续构思、补素材或关联已发表作品。展开“其他事项”查看其余待办。

侧栏的 12 个入口都配有 SVG 图标和文字标签。

| 分组 | 导航入口 |
| --- | --- |
| 运营 | 工作台、账号、发图文、发视频、数据、发布队列 |
| 创作 | 灵感、定位、选题雷达、选题池、文案构思、写文案 |

1. **选题**。在“选题雷达”把还需实测或缺素材的题放到“稍后”。回到“运营跟进”补记录，缺哪一项就补哪一项。
2. **准备发布**。保留一份原稿，分别调整各平台的标题、正文和封面。同一母片同批新建的横竖版任务会归在一起，各自保留发布状态。
3. **核对作品**。在“数据 → 作品库”同步已发布的作品，手动关联原题。系统不会只凭同名认领作品。
4. **复盘**。有采样后对照发布后 24 小时和 7 天的表现。确认下一步后，相关选题会提醒你，可按次采用。

## 安装与升级

1. 升级前先退出发条，备份 `%APPDATA%\JAStudio` 和外部素材。如果数据目录指向其他位置，请备份实际目标。
2. 下载并运行 [Fatio-Setup-1.19.0-x64.exe](https://github.com/zhizhiniao/Fatio/releases/download/v1.19.0-dev.1/Fatio-Setup-1.19.0-x64.exe)。默认安装目录为 `%LOCALAPPDATA%\Programs\发条 Fatio`。
3. 打开“账号”，通过平台官方窗口登录。在“发图文”或“发视频”准备内容，选择账号并加入发布队列。
4. 网页投稿时，请在平台页面核对账号、文案、封面和素材，再手动发表。X 的 API 模式需要另行配置凭据和权限。

1.12.3 起可以通过“检查更新”查看公开版本。旧版 1.12.2 及更早版本请手动下载。安装更新由你确认，详见[使用说明](docs/USAGE.md)。

## 界面预览

以下为早期开发者预览版的演示截图。新版首页和导航以 1.19.0 为准。

![发条工作台](docs/images/workspace.png)

| 图文草稿与分平台准备 | 发布日历 |
| --- | --- |
| ![图文工作台](docs/images/editor.png) | ![发布日历](docs/images/calendar.png) |

## 平台支持

| 平台 | 当前主要能力 | 使用边界 |
| --- | --- | --- |
| 抖音 | 官方登录、视频与图文准备、本人作品与数据同步 | 网页上传和数据读取依赖官方页面及登录状态 |
| 小红书 | 官方登录、图文与视频准备、作品与指标同步 | 网页不支持 Live Photo / GIF 动态图集 |
| 快手 | 官方登录、图文与视频准备、作品同步 | 字段与上传入口按官方页面实际能力处理 |
| 哔哩哔哩 | 官方登录、视频准备、作品同步与专栏链接导入 | 专栏配图可逐张复制，最终发表前需核对 |
| TikTok | 官方登录、视频准备、本人作品同步 | 可见范围和可用功能以账号与平台返回为准 |
| 微信公众号 | 官方登录、图文准备、发表记录与指标读取 | 长文 GIF 可通过 PostVela 处理，需具备相应接口权限 |
| 微信视频号 | 独立 WebView2 登录窗口、视频准备与作品数据读取 | 需要 Windows WebView2 和有效登录 |
| X 等其他渠道 | 按平台提供网页入口、文案准备或已配置的 API 能力 | 具体可用操作取决于平台和账号权限 |

本版未逐平台实测真实登录、最终发表和数据回传。请以账号权限、官方页面和平台返回为准。遇到待核对的任务，先检查作品链接，避免重复发表。

## 数据与隐私

账号和草稿保存在本机。平台网页会按正常登录与投稿流程访问相应服务。使用可选 AI 功能时，输入内容可能交给你配置或登录的模型服务。

NAS 导出由你选择目录并启用，包含账号、作品、指标和发布状态，不导出登录态、密钥与稿件正文。请自行管理导出目录的共享权限。

公开仓库和安装包不包含作者的账号数据库、Cookie、API 密钥或日常草稿。反馈问题时，请遮盖昵称、账号标识、作品隐私信息与凭据。

## 本地开发

请准备 Windows x64、Git、Node.js 24.x 和 npm。依赖版本由 `package-lock.json` 固定。

```powershell
git clone https://github.com/zhizhiniao/Fatio.git
cd Fatio
npm ci
$env:FATIO_TEST_DATA = Join-Path $PWD '.runtime\dev-profile'
npm start
```

`FATIO_TEST_DATA` 使用独立开发资料，避免开发操作混入日常工作台。不要把已有账号目录用于自动化测试。

| 命令 | 用途 |
| --- | --- |
| `npm start` | 启动源码版 |
| `npm test` | 核心逻辑回归 |
| `npm run test:ui` | 多模块桌面流程，需要可交互桌面 |
| `npm run test:updates` | 更新提示、设置保留与下载入口隔离验收 |
| `npm run test:release` | 使用隔离资料检查安装版并生成公开演示截图 |
| `npm run build:brand` | 生成正式 PNG 与 ICO |
| `npm run build:channels` | 编译视频号 WebView2 窗口 |
| `npm run build:windows` | 构建 Windows 独立安装包 |

维护者发布新版本的步骤见 [RELEASING.md](docs/RELEASING.md)。

首次运行视频号功能前，执行 `npm run build:channels`。构建使用 Windows 自带的 .NET Framework 4.x 编译器和固定版本 WebView2 SDK。Windows 安装包还需要 [Inno Setup 6](https://jrsoftware.org/isinfo.php)。首次构建需要联网下载微软运行库相关文件。

```text
src/          桌面应用、平台适配、稿件与数据管理
ui/           界面、样式与正式品牌资产
native/       视频号原生窗口源码
build/        品牌、原生组件与安装包构建脚本
test/         自动化回归与隔离演示
docs/         使用说明、验证边界、版本记录与截图
release/      本地构建产物，不提交 Git
.runtime/     本地临时资料，不提交 Git
```

## 反馈与协作

欢迎通过 [Issues](https://github.com/zhizhiniao/Fatio/issues) 提交建议或问题。请附程序版本、Windows 版本、平台、复现步骤、预期与实际结果，以及脱敏后的截图。

平台页面可能改变。遇到登录失效、验证码、权限不足或官方页面变化时，请先保留原稿，再通过官方页面核对状态，避免重复发表。

## 授权与第三方组件

本项目采用 [GNU AGPL-3.0-or-later](LICENSE)，允许依照许可证使用、修改和分发。分发修改版及通过网络向用户提供相应服务时，请履行许可证中的源码提供义务。软件按原样提供，不附带保证。

第三方组件、平台商标和品牌图形保留各自权利与许可，详见 [NOTICE](NOTICE)。

发条 Fatio 是独立项目，与所列内容平台及微软等公司无隶属或背书关系，不绕过平台的登录、权限和最终审核。

## 联系作者

有使用问题、建议反馈，或想交流个人创作工作流，可以扫码添加我的微信，备注“发条”。

<img src="docs/images/wechat-contact.png" alt="蒋啊讲的个人微信二维码" width="320" />

公众号：**知鸟PLAN** · 微信：**aizzn2030**
