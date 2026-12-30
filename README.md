<div align="center">

# DeskGlaze 插件仓库

**[DeskGlaze 琉璃桌面](https://github.com/perfree/deskglaze) 的插件商店：插件、主题和图标包，点一下就能安装。**

*The plugin store for [DeskGlaze](https://github.com/perfree/deskglaze): plugins, themes and icon packs, installed with one click.*

### 🌏 **简体中文** ｜ [English](README.en.md)

[提交插件](#提交插件) · [要求](#要求) · [安全](#安全) · [许可](#许可)

</div>

---

主程序本身不带插件。这里收录的插件，用户可以在「设置 → 插件 → 插件商店」里直接安装和更新。

插件可以放在你自己的仓库，也可以提交到这里的 `plugins/`。除了显示信息、运行脚本和 JS 插件，还可以做**主题**和**图标包**，这两种都不用写代码。

## 插件开发

[官方灵动岛](https://github.com/perfree/deskglaze-island)和[环轨灵动岛](https://github.com/perfree/deskglaze-island-orbit)均从插件商店安装。默认空闲时只留一条细线。想常驻显示时，请在插件设置里打开「平常也显示」。切换岛会保留其他插件的活动、顺序和屏蔽设置。

**[DeskGlaze 插件开发手册](docs/writing.md)** · [English](docs/writing.en.md)

从两行配置开始，做一个能保存数据、响应点击、上灵动岛的计数器。所有开发步骤、接口、示例和排错方法都在同一份手册中。

[快速上手](docs/writing.md#第一步显示一行字) · [制作灵动岛](docs/writing.md#制作灵动岛) · [原生能力](docs/writing.md#原生能力) · [示例索引](docs/writing.md#示例索引)

## 提交插件

[在自己的仓库发布](docs/writing.md#在自己的仓库里维护插件)或[提交到本仓库](docs/writing.md#提交到本仓库)。可从[模板](template)开始。

## 要求

- `plugin.ini` 用 UTF-8 编码，必须有 `name`（24 字以内）、`desc`（40 字以内）、`author`，`tag` 写分类（[tags.txt](tags.txt) 里的一个），除声明式灵动岛提供者外，还需要 `text`、`run`、`js`、`icon`、`cover`、`value` 中至少一项
- 每个插件最多 20 个文件，加起来不超过 20 MB，不能有子文件夹。有超过 1 MB 文件的只出现在新版 DeskGlaze 的商店里：旧版遇到了，整个商店都会打不开
- 图片要真实反映插件的样子，且你有权使用
- 只收源码：不收 exe、dll、压缩包，也不收混淆过的脚本。[图标包](docs/writing.md#图标包)的图片压缩包除外，里面只能放图片
- 脚本不能下载并执行其他代码，不能要求管理员权限，不能收集个人信息
- 会联网的，在 `desc` 里写明连接哪个网站
- 用了 `js=`、`look_`、`replaces=`、`control=` 或 `search=` 的，要写 `api=4`；用了 `layer` 或 `layout` 权限的写 `api=5`；用了 `icons=`、`icon_app=` 或 `icon_sys=` 的写 `api=6`；用了 `ipc` 权限的写 `api=7`；用了 `dock.items`、`bar.parts` 或 `desk.dock.poke` 的写 `api=8`；图层材质写 `api=9`，灵动岛提供者、原生扩展和多位置插件写 `api=10`。只声明真正用到的 `permissions`
- 使用声音播放、日历或频谱时写 [`api=11`](docs/writing.md#api-11)，按需声明 `sound`、`calendar` 或 `spectrum`。音效放在插件根目录，支持单个不超过 4 MiB 的 WAV、MP3、OGG。
- 能用内置变量做到的，不要启动脚本，更省资源

## 安全

- 每个 PR 由维护者人工审查后才合并；自己仓库里的插件，第一个版本和新增权限、能力的版本也要看过才上架
- 清单记录了提交号和每个文件的 SHA-256。用户即使从第三方加速源下载，内容不一致也不会安装
- 插件装好后默认不启用。会运行脚本的插件，安装前会标明；JS 插件会列出它声明的权限
- 审查不能保证绝对安全：`run=` 脚本和声明了 `run` 权限的 JS 插件拥有和用户一样的权限，请只启用信任的插件

发现有问题的插件，请提 [issue](https://github.com/perfree/deskglaze-plugins/issues)。

## 许可

提交到本仓库的插件按 [MIT](LICENSE) 许可发布。插件文件夹里另有 `LICENSE.txt` 的以它为准，例如 [whitesur-icons](plugins/whitesur-icons) 的图标是 GPL-3.0。

维护者：[手册](docs/maintain.md) · [清单协议](docs/protocol.md)
