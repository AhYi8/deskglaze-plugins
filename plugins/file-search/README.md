# 文件搜索 / File Search

DeskGlaze 独立文件搜索插件，通过本地 IPC 桥接 **Arke** 与 **Everything** 双后端，支持顶栏搜索框胶囊、全局快捷键弹出居中悬浮搜索窗，以及可选的 **QuickLook / qlite** 空格快速预览。

> **版本要求**：基础搜索与 `ipc` 权限需要 `api=7`；空格快速预览、动态渠道下拉建议与 `Esc` 逐级关闭需要 **DeskGlaze v0.2.5 及以上**（PR #86）。

## 快捷键

| 按键 | 作用 |
| --- | --- |
| `Enter` | 打开选中文件（未选行时打开首条结果） |
| `Shift+Enter` | 定位文件所在目录（本机有 Arke 时优先通过 Arke 打开并选中，否则回退系统资源管理器） |
| `Ctrl+C` | 复制选中结果完整路径 |
| `↓` / `↑` | 在启用空格预览时，从「未选行」状态进入/退出行选择，支持在列表首尾循环回到未选行（未选行时按 `Space` 正常输入空格） |
| `Space` | 在选中行状态下触发/关闭外部快速预览（保持搜索悬浮窗打开；预览打开后 `↓` / `↑` 自动跟随切换） |
| `Esc` | 预览打开时先仅关闭预览窗口；预览关闭后再按一次恢复清空输入或关闭悬浮窗 |

## 空格预览配置

插件默认启用空格预览开关（`启用空格预览（先 ↓ 选行）`），**不内置也不下载任何第三方预览程序**。

在 **设置 → 插件 → 文件搜索 → 外部预览程序** 中：
- 留空或选择 **「自动检测（推荐）」**：自动探测正在运行的 QuickLook 命名管道、已安装的 `QuickLook.exe`，或已开启 QuickLook 管道兼容的 `qlite.exe`。
- 可直接从右侧下拉框切换到已检测到的渠道（如 `QuickLook`、`qlite`），也可手动输入别名（`auto` / `quicklook` / `qlite`）、可执行文件路径（如 `"C:\path\viewer.exe" {file}`），或兼容 Arke 的管道语法：
  ```text
  pipe:\\.\pipe\<管道名> <消息> [|| <启动回退命令>]
  ```
  支持占位符 `{file}`（文件路径）、`{sid}`（当前 Windows 用户 SID，通过 `whoami /user` 解析一次）及转义 `{{` / `}}`。

### 使用 qlite 时的配置方法

`qlite` 默认不监听 QuickLook 兼容管道。如果你希望用 `qlite` 接管空格预览：

1. 打开 `qlite` 设置窗口，切换到 **`File managers`** 选项卡；
2. 在 `Space in other file managers` 中勾选第 4 项：**`RustyFiles, Arke (apps that send files to QuickLook)`**；
3. 点击 **`Apply`** 或 **`OK`** 保存。

![qlite File managers 配置示例](qlite-setup.png)

**注意**：
- **与原版 QuickLook 互斥**：同一时间只能有一个程序占用 `QuickLook.App.Pipe.<SID>` 管道，使用 `qlite` 前请先完全退出原版 QuickLook。
- **调试日志提示**：如上图所示，勾选 `qlite` 的实验性文件管理器选项会同时开启 `qlite` 的调试日志（写入 `%LOCALAPPDATA%\qlite\qlite-debug.log`）。
- 本插件不会静默修改 `%APPDATA%\qlite\settings.toml` 等任何第三方软件配置。

## 权限说明

- `ipc`：通过命名管道与本机 Arke、QuickLook / qlite 通信，通过 `WM_COPYDATA` 与 Everything 通信（不联网）。
- `run`：仅在启动/定位外部程序、探测已安装路径（`QuickLook.exe` / `qlite.exe` / `arke.exe` / `Everything.exe`）及解析 `{sid}`（`whoami /user`）时调用系统命令。
