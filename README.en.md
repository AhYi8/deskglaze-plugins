<div align="center">

# DeskGlaze Plugin Repository

**The plugin store for [DeskGlaze](https://github.com/perfree/deskglaze): plugins, themes and icon packs, installed with one click.**

*[DeskGlaze 琉璃桌面](https://github.com/perfree/deskglaze) 的插件商店：插件、主题和图标包，点一下就能安装。*

### 🌏 [简体中文](README.md) ｜ **English**

[Submit a plugin](#submit-a-plugin) · [Requirements](#requirements) · [Security](#security) · [License](#license)

</div>

---

> [!NOTE]
> The guides linked below are currently in Chinese only.

DeskGlaze itself ships without plugins. Everything listed here can be installed and updated under Settings → Plugins → Plugin store.

You can keep a plugin in your own repository or submit it to `plugins/` here. Besides plugins that show information, run scripts or use JS, you can also make **themes** and **icon packs**, neither of which needs any code.

## Plugin development

Install [Dynamic Island](https://github.com/perfree/deskglaze-island) or [Orbit](https://github.com/perfree/deskglaze-island-orbit) from the plugin store. Both leave a thin line when idle. Turn on **Always visible** in the plugin settings to keep the island visible. Switching preserves other plugins’ activities, their order and your block list.

**[DeskGlaze plugin developer handbook](docs/writing.en.md)** · [简体中文](docs/writing.md)

[Build a counter](docs/writing.en.md#step-1-show-some-text) that saves its state and publishes an island activity, then explore [custom islands](docs/writing.en.md#build-your-own-island), [native APIs](docs/writing.en.md#native-apis) and [working examples](docs/writing.en.md#example-index).

## Submit a plugin

Start with the [template](template). Follow the [publishing instructions](docs/writing.en.md#packaging-and-publishing) to release a plugin in your own repository or contribute it here.

## Requirements

- `plugin.ini` must be UTF-8 and have `name` (up to 24 characters), `desc` (up to 40 characters), `author`, a category in `tag` (one from [tags.txt](tags.txt), written in Chinese), and, except for declarative island providers, at least one of `text`, `run`, `js`, `icon`, `cover` and `value`. Add `name.en` and `desc.en` for users of the English interface
- At most 20 files per plugin, 20 MB in total, no subfolders. Plugins with a file over 1 MB are only listed in the store of newer DeskGlaze versions, because such a file stops the whole store from opening in older ones
- Images must show what the plugin really looks like, and you must have the right to use them
- Source code only: no exe, dll or archives, and no obfuscated scripts. The image zip of an [icon pack](docs/writing.en.md#icon-packs) is the exception, and it may only contain images
- Scripts must not download and run other code, ask for administrator rights or collect personal information
- If it goes online, say in `desc` which site it connects to
- Write `api=4` if you use `js=`, `look_`, `replaces=`, `control=` or `search=`; `api=5` for the `layer` or `layout` permission; `api=6` for `icons=`, `icon_app=` or `icon_sys=`; `api=8` for `dock.items`, `bar.parts` or `desk.dock.poke`. Use `api=7` for IPC, `api=9` for layer materials and `api=10` for island providers, native extensions and multiple surfaces. Only declare the `permissions` you really use
- [API 11](docs/writing.en.md#api-11) introduces `sound`, `calendar` and `spectrum`. Bundle WAV, MP3 or OGG files up to 4 MiB each in the plugin root.
- If built-in variables can do it, don't start a script; it uses fewer resources

## Security

- Every PR is reviewed by a maintainer before merging. For plugins in their own repository, the first version and any version that adds permissions or capabilities are also reviewed before they are listed
- The index records the commit and the SHA-256 of every file. Even when a file comes from a third-party mirror, it is not installed if the content differs
- Plugins are off after installation. Those that run scripts are marked before you install them, and JS plugins list the permissions they declare
- A review is no guarantee: `run=` scripts and JS plugins with the `run` permission have the same rights as you do, so only turn on plugins you trust

If you find a plugin with a problem, please open an [issue](https://github.com/perfree/deskglaze-plugins/issues).

## License

Plugins submitted to this repository are released under the [MIT](LICENSE) license. If a plugin folder has its own `LICENSE.txt`, that one applies; the icons in [whitesur-icons](plugins/whitesur-icons), for example, are GPL-3.0.

For maintainers: [handbook](docs/maintain.md) · [index protocol](docs/protocol.md) (both in Chinese)
