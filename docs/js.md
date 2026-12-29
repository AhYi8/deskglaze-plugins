# JS 插件、主题和界面扩展

> 能力版本 `4` 起可用，需要 DeskGlaze 0.2.2 或更新的版本。更早的版本装了不会有反应，也不会提示。

这份文档讲怎么用 JS 写插件、做主题和图标包、代替内置模块、往控制中心和搜索里加内容。`plugin.ini` 的基本写法、变量、设置界面、多语言和灵动岛见[插件编写说明](writing.md)，那里的内容在这里同样适用。

- [三分钟写一个](#三分钟写一个)
- [选哪种写法](#选哪种写法)
- [清单里新增的键](#清单里新增的键)
- [权限](#权限)
- [脚本接口](#脚本接口)：[界面](#界面)、[事件](#事件)、[保存数据](#保存数据和读文件)、[联网](#联网)、[运行命令](#运行命令)、[命令列表](#可以打开的命令)
- [面板控件](#面板控件)：[开关、滑块、分段](#开关滑块分段)、[分栏](#分栏)、[画布](#画布)
- [图层：桌面小组件和宠物](#图层桌面小组件和宠物)
- [放到顶栏任意位置、代替内置模块](#放到顶栏任意位置代替内置模块)
- [控制中心](#控制中心)
- [应用搜索](#应用搜索)
- [主题](#主题)
- [图标包](#图标包)
- [调试](#调试)
- [限制](#限制)
- [常见问题](#常见问题)

## 三分钟写一个

新建文件夹 `%APPDATA%\DeskGlaze\plugins\water\`，放两个 UTF-8 编码的文件。

`plugin.ini`：

```ini
name=喝水
desc=点一下记一杯
author=你的名字
tag=生活
version=1.0.0
api=4
icon=EC32
panel=custom
js=main.js
```

`main.js`：

```js
let n = desk.storage.get('n', 0);

function draw() {
  desk.bar({ text: `${n} 杯`, icon: 'EC32' });
  desk.panel([
    { tag: 'title', text: '今天喝水', right: `${n} / 8` },
    { tag: 'bar', text: '进度', value: Math.min(100, (n / 8) * 100) },
    { tag: 'button', text: '喝一杯', act: 'add', check: true },
    { tag: 'button', text: '清零', act: 'reset' },
  ]);
}

desk.on('act', ({ act }) => {
  if (act === 'add') n++;
  if (act === 'reset') n = 0;
  desk.storage.set('n', n);
  draw();
});

draw();
```

在「设置 → 插件」点「重新载入」，打开开关。之后改文件会自动重新载入，不用重启。

写法就一条：**状态变了，就把整个界面重新给一遍**。没变的内容不会重复发送，不用自己比较。

更多能直接跑的例子：

| 插件 | 演示 |
| --- | --- |
| [js-demo](../plugins/js-demo) | 顶栏、面板、输入框、灵动岛、提醒、保存数据、设置 |
| [js-widgets](../plugins/js-widgets) | 开关、滑块、分段、分栏、画布 |
| [js-clock](../plugins/js-clock) | 代替顶栏的时钟，控制中心里的滑块 |
| [js-search](../plugins/js-search) | 往应用搜索里加结果 |
| [capybara](../plugins/capybara) | 图层、布局和动作图：会避开窗口和图标的桌面宠物 |
| [snow](../plugins/snow) | 图层和布局：雪落在窗口顶上和 Dock |
| [theme-paper](../plugins/theme-paper) | 主题，没有脚本 |
| [whitesur-icons](../plugins/whitesur-icons) | 图标包，没有脚本 |

## 选哪种写法

| 想做的 | 用 |
| --- | --- |
| 显示处理器、网速、歌词等内置变量 | 只写 `plugin.ini`，最省资源 |
| 点击立刻有反应、拖动、每秒变化、常驻监听 | `js=` |
| 要用 PowerShell、Python 或读系统信息 | `run=` |
| 只换外观 | `look_`，不需要脚本 |
| 换应用图标 | [`icons`](#图标包)，不需要脚本 |

`js=` 和 `run=` 都写时用 `js=`。原来的 `run=` 插件不需要改，照常使用。

## 清单里新增的键

| 键 | 含义 |
| --- | --- |
| `js` | 脚本文件名，直接放在插件文件夹里，以 `.js` 结尾 |
| `version` | 插件自己的版本，如 `1.0.0` |
| `api` | 需要的能力版本。用到本文的任何内容都写 `4`，用到[图层](#图层桌面小组件和宠物)的写 `5`，用到[图标包](#图标包)的写 `6`，用到[图标和顶栏各块的位置](#dock-图标和顶栏各块的位置)、[多显示器](#多显示器)的写 `8` |
| `permissions` | 要用的[权限](#权限)，逗号隔开 |
| `replaces` | [代替顶栏的内置模块](#放到顶栏任意位置代替内置模块) |
| `control` | [控制中心](#控制中心)里的形状：`tile`、`row`、`button` |
| `search`、`search_key` | [应用搜索](#应用搜索) |
| `look_…` | [主题](#主题) |
| `icons`、`icon_app`、`icon_sys` | [图标包](#图标包)，写 `api=6` |

`version`、`api`、`replaces`、`control` 和 `look_…` 也能用在 `run=` 插件里。

## 权限

JS 插件默认不能联网，也碰不到系统。要用什么就在清单里声明，用户在插件的设置页和商店里都能看到：

```ini
permissions=net,media
```

| 权限 | 可以做什么 |
| --- | --- |
| `net` | `fetch` |
| `run` | `desk.run`，以及用 `desk.open` 打开程序和文件 |
| `window` | 收到当前窗口的标题和程序名；写了 `api=8` 和 `layer` 的，还能知道 Dock 和顶栏上的应用名 |
| `media` | 收到正在播放的歌曲 |
| `layer` | 在屏幕任意位置显示内容，见[图层](#图层桌面小组件和宠物) |
| `layout` | 知道各个窗口的位置和大小，没有标题和程序名 |

没有声明就调用会抛出错误，日志里会写明缺哪一项。只声明真正用到的：有了 `run` 就等于拥有和用户一样的权限，审查时会看得更严。

`run=` 插件本来就拥有用户的全部权限，`permissions` 对它只是说明，不起限制作用。

## 脚本接口

一个标准的 JS 环境，加上 `desk`、`console`、`fetch` 和定时器。没有 DOM、`window`，也没有 Node 的模块；只载入一个文件，不能 `import`。可以直接在最外层写 `await`。

### 界面

| 接口 | 说明 |
| --- | --- |
| `desk.bar({ text, icon, color, act, open, args })` | 顶栏内容。没有写 `panel=` 时，点一下会打开 `open`，或发出 `act` 事件。`null` 是清空 |
| `desk.sub(文字)` | 第二行小字，用于 `place=dock` 的小组件 |
| `desk.menu([{ text, icon, act, open, args, sep }])` | 右键菜单，最多 30 项。`{ sep: true }` 是分隔线 |
| `desk.panel([元素, …])` | 点击后打开的面板，清单里要写 `panel=custom` |
| `desk.island({ text, sub, icon, color, value, level })` | 上[灵动岛](writing.md#灵动岛)，`null` 是下岛。清单里要写 `island=1` |
| `desk.control({ text, sub, icon, check, value, act })` | [控制中心](#控制中心)里的内容，`null` 是清空 |
| `desk.layer(名字, { x, y, w, h, draw, … })` | 在屏幕任意位置放一块画布，`null` 是拿掉。加上 `screen` 可以放到别的显示器。见[图层](#图层桌面小组件和宠物) |
| `desk.dock.poke(id, { x, y, screen })` | 拨一下 Dock 上的图标，见[和 Dock 图标互动](#和-dock-图标互动) |
| `desk.notify({ title, sub, icon })` | 弹一条提醒，10 分钟内最多 5 条 |
| `desk.open(目标, 参数)` | 打开网页或[内置命令](#可以打开的命令)；打开程序和文件要 `run` 权限 |

面板元素就是[编写说明里的元素](writing.md#元素)写成对象：`tag` 是元素名，`text` 是文字，其余选项同名。这两种写法完全一样：

```
row 买牛奶 | check=0 act=flip:0
```

```js
{ tag: 'row', text: '买牛奶', check: false, act: 'flip:0' }
```

写成对象时，文字里有 `"`、`|` 也没关系。`true`、`false` 和 `1`、`0` 等价。

只读的信息：

| | |
| --- | --- |
| `desk.settings` | 清单里 `set=` 各项的当前值，如 `desk.settings.mins`。都是文字，要算的时候用 `Number()` |
| `desk.lang` | 界面语言，`zh` 或 `en` |
| `desk.dark` | 现在是不是深色 |
| `desk.api` | 能力版本 |

### 事件

```js
const off = desk.on('act', ({ act, text }) => { /* … */ });
off(); // 不想再听时
```

| 事件 | 内容 | 什么时候 |
| --- | --- | --- |
| `act` | `{ act, text }` | 点了写着 `act` 的东西。`text` 是输入框的文字，或控件的新值 |
| `set` | 设置的新值 | 用户改了设置，这时 `desk.settings` 已经是新的 |
| `theme` | `{ dark }` | 切换深色、浅色 |
| `show`、`hide` | | 面板打开、关上。只在打开时才需要的刷新可以放在这里 |
| `window` | `{ title, exe }` | 当前窗口变了，要 `window` 权限 |
| `media` | `{ title, artist, playing }` | 歌曲或播放状态变了，要 `media` 权限 |
| `search` | `{ q }` | 用户在应用面板里搜索，见[应用搜索](#应用搜索) |
| `layer`、`space` | | 图层上的鼠标、周围的布局，见[图层](#图层桌面小组件和宠物) |

要更新的内容只在面板里时，打开了再刷新：

```js
let timer = 0;
desk.on('show', () => { timer = setInterval(draw, 1000); draw(); });
desk.on('hide', () => clearInterval(timer));
```

定时器用 `setTimeout`、`setInterval`、`clearTimeout`、`clearInterval`，每个插件最多 200 个，`setInterval` 最短 100 毫秒。

### 保存数据和读文件

```js
desk.storage.set('list', [{ text: '买牛奶', done: false }]);
desk.storage.get('list', []); // 没有时返回第二个参数
desk.storage.remove('list');
```

能转成 JSON 的都能存，每个插件最多 1 MB。更新插件不会丢，重新载入和重启后还在。

倒计时要存**截止时刻**，不要存剩余秒数，这样重启之后也是准的。

`desk.readText('words.txt')` 读插件文件夹里的文本文件，最大 1 MB（能力版本 `6` 起是 32 MB），只能读自己的文件夹。

### 联网

要 `net` 权限。用法和浏览器的 `fetch` 相同，支持 `method`、`headers`、`body`：

```js
async function load() {
  try {
    const r = await fetch('https://api.github.com/repos/perfree/deskglaze');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    desk.bar({ text: `${(await r.json()).stargazers_count}`, icon: 'E734' });
  } catch (e) {
    console.error(e);
    desk.bar({ text: '--', icon: 'E734' });
  }
}
setInterval(load, 30 * 60 * 1000);
load();
```

- 返回值有 `ok`、`status`、`text()`、`json()`
- 只能访问 `https` 和本机的 `http`（`localhost`、`127.0.0.1`）
- 每个请求最多 15 秒，发送最多 256 KB，收到最多 1 MB
- `body` 是对象时会自动转成 JSON，`Content-Type` 要自己写在 `headers` 里
- 断网、超时会抛出错误，记得 `try`

### 运行命令

要 `run` 权限。返回命令的输出，`timeout` 是最多等多少秒（1–60，默认 10）：

```js
const out = await desk.run('cmd /c ver', { timeout: 5 });
```

联网和命令一共最多同时进行 4 个，多的排队。不要把网页或用户输入的内容直接拼进命令里。

### 可以打开的命令

`desk.open(':settings')`、菜单和按钮的 `open`、搜索结果的 `open` 都能用，不需要权限：

| 命令 | 作用 | 命令 | 作用 |
| --- | --- | --- | --- |
| `:apps` | 应用面板 | `:lock` | 锁定电脑 |
| `:settings` | 设置 | `:dnd` | 勿扰 |
| `:control` | 控制中心 | `:dark` | 切换深色、浅色 |
| `:monitor` | 资源监视 | `:autohide` | Dock 自动隐藏 |
| `:notes` | 通知 | `:prev` | 上一首 |
| `:calendar` | 日历 | `:playpause` | 播放、暂停 |
| `:tasks` | 任务视图 | `:next` | 下一首 |
| `:desktop` | 显示桌面 | `:plugin:插件标识` | 打开某个插件的面板 |

## 面板控件

下面几种是能力版本 4 新增的，`ui=`、`run=` 脚本和 JS 都能用。用户操作后收到 `act` 事件，`text` 是新的值。收到后要更新自己的状态，再重新画一遍。

### 开关、滑块、分段

```js
desk.panel([
  { tag: 'switch', text: '声音', sub: '到点时响一声', check: s.sound, act: 'sound' },
  { tag: 'slider', text: '时长', min: 5, max: 60, step: 5, value: s.mins, right: `${s.mins} 分钟`, act: 'mins' },
  { tag: 'select', options: ['天', '周', '月'], value: s.range, act: 'range' },
]);

desk.on('act', ({ act, text }) => {
  if (act === 'sound') s.sound = text === '1';
  if (act === 'mins') s.mins = Number(text);
  if (act === 'range') s.range = text;
  draw();
});
```

| 控件 | 选项 | 收到的 `text` |
| --- | --- | --- |
| `switch` | `check`、`sub`、`icon`、`color` | `1` 或 `0` |
| `slider` | `value`、`min`、`max`、`step`、`right`、`icon` | 数字 |
| `select` | `options` 最多 8 项，`value` 是选中的那一项 | 选中的文字 |

拖动滑块时，JS 大约每 100 毫秒收到一次，松手时一定收到最终值；`run=` 插件只在松手时运行一次。

文字写法：

```
switch 声音 | check=1 act=sound
slider 时长 | value=25 min=5 max=60 step=5 right="25 分钟" act=mins
select | options="天,周,月" value=周 act=range
```

### 分栏

最多 4 栏，不能再套分栏：

```js
{ tag: 'columns', items: [
  [{ tag: 'text', text: '左边' }],
  [{ tag: 'text', text: '右边' }, { tag: 'button', text: '好', act: 'ok' }],
] }
```

文字写法是 `columns | cols=2`、左边的元素、`col`、右边的元素、`end`，各占一行。

### 画布

现成的元素拼不出来时，自己画：

```js
{ tag: 'canvas', w: 200, size: 80, act: 'pick', draw: [
  'rect 0 0 200 80 8 track',
  'ring 40 40 28 6 1 fg2',
  'ring 40 40 28 6 0.7 accent',
  'text 12 32 56 16 13 c fg 70%',
  'poly 2 #30D158 90 60 120 30 150 45 190 15',
] }
```

- `w` 是自己用的坐标宽度，`size` 是高度（20–400）。画面按比例缩放，不用管屏幕缩放和面板宽度
- 最多 500 条指令。文字写法里用分号隔开：`canvas | size=80 w=200 draw="…; …"`，其中不能有 `"` 和 `|`
- 写了 `act` 就可以点，收到的 `text` 是 `x,y`，和画的时候是同一套坐标

| 指令 | 参数 |
| --- | --- |
| `rect` | x y 宽 高 圆角 颜色 |
| `line` | x1 y1 x2 y2 粗细 颜色 |
| `circle` | x y 半径 颜色 |
| `ring` | x y 半径 粗细 比例 颜色。比例 0–1，从正上方顺时针 |
| `text` | x y 宽 高 字号 对齐 颜色 文字。对齐是 `l`、`c`、`r` |
| `poly` | 粗细 颜色 x1 y1 x2 y2 … 折线 |
| `icon` | x y 大小 图标编码 颜色 |
| `img` | x y 宽 高 圆角 文件名。插件文件夹里的图片，要写 `api=5` |
| `sprite` | x y 宽 高 列数 行数 第几格 文件名。一张图里排好的多格动作，从 0 数起；宽写负数就左右翻转。要写 `api=5` |

颜色写 `#RRGGBB`，API 9 起也能写 `#RRGGBBAA`（最后两位是不透明度，`00` 全透明，`FF` 不透明）。也可以用跟随主题的名字，深色、浅色都看得清：`fg` 文字、`fg2` 次要文字、`accent` 强调色、`track` 浅底。

## 图层：桌面小组件和宠物

在屏幕任意位置放一块[画布](#画布)。主程序只管放在哪、画什么、把鼠标和周围的布局告诉插件，怎么动由插件决定。清单里写 `api=5` 和 `permissions=layer`：

```js
desk.layer('clock', {
  x: 60, y: 90, w: 220, h: 80,
  level: 'desktop', glass: 22,
  draw: ['text 0 14 220 52 44 c fg 09:41'],
});
desk.layer('clock', { x: 80 }); // 之后只写要改的几项
desk.layer('clock', null);      // 拿掉
```

| 选项 | 说明 |
| --- | --- |
| `x` `y` `w` `h` | 位置和大小。坐标是所在那块屏的逻辑像素，左上角是 0,0 |
| `screen` | 放在哪块屏，不写就在主位那块屏上，见[多显示器](#多显示器)。要写 `api=8` |
| `draw` | 和面板里的画布同一套指令，1 个单位就是 1 逻辑像素 |
| `level` | `'desktop'` 是贴在桌面上，在所有窗口下面；不写就在最上面 |
| `glass` | 主程序底板的圆角。新建时不写就没有底板，更新时写 `null` 可去掉，`0` 是直角 |
| `material` | API 9 起可选 `'follow'` 跟随主程序、`'frost'` 毛玻璃、`'liquid'` 液态玻璃、`'clear'` 透明或 `'solid'` 纯色 |
| `alpha` | API 9 起可单独设置底色不透明度，0–1，越大底色越浓。纯色最低为 0.9，系统禁用透明效果时玻璃会提高不透明度 |
| `blur` | API 9 起可设置毛玻璃和液态玻璃的模糊度，0–1，越大越模糊 |
| `hit` | `false` 是鼠标直接穿过去。画布上全透明的地方总会穿过去 |
| `near` | 一个距离：鼠标离画布这么近时收到 `near` 事件 |

每个插件最多 16 块。所在的屏全屏时自动收起。只改 `x`、`y` 时不会重画，做动画很省。

### 独立材质与自绘

`material`、`alpha`、`blur` 只影响 `glass` 底板，各自默认跟随主程序。更新时省略某项就保留上一次的值，写 `null` 恢复该项跟随。桌面层的液态玻璃采用系统背景模糊和液态高光，避免把经过的前景窗口采进底板。置顶层可以使用主程序的实时折射。

依赖新接口的插件可在清单中写 `api=9`。要兼容旧版，可保留 `api=5` 并检查 `desk.api`。例如，在上面的时钟上切换底板和自绘样式：

```js
if (desk.api >= 9) {
  desk.layer('clock', { glass: 22, material: 'frost', alpha: 0.65, blur: 0.8 });
  desk.layer('clock', { blur: null }); // 只恢复模糊度跟随
}
```

插件可以用自己的绘图函数生成背景、边框、文字和图片。关闭底板后，画布从透明开始，完全透明的区域会穿透鼠标。也可以保留 `glass`，在玻璃上叠加自己画的内容。

```js
function paper(time) {
  const color = desk.api >= 9 ? '#FFF5E8E6' : '#FFF5E8';
  return [
    `rect 0 0 220 80 16 ${color}`,
    'line 22 8 198 8 1 #DEC29B',
    `text 0 14 220 52 44 c #382D22 ${time}`,
  ];
}
desk.layer('clock', { glass: null, draw: paper('09:41') });
```

### 图层上的鼠标

`desk.on('layer', e => …)`，`e.name` 是图层的名字，`e.type` 是：

| `type` | 什么时候 | 另有 |
| --- | --- | --- |
| `down` `move` `up` | 按下、按着拖动、松开 | `x` `y`，`button` 是 0 左键、1 右键 |
| `enter` `leave` | 鼠标移上来、离开 | `x` `y` |
| `wheel` | 滚轮 | `delta`，往上为正 |
| `near` `far` | 鼠标到了附近并且动了、走远了 | `x` `y` |

松开右键会弹出 `desk.menu` 设的菜单。

### 周围的布局

`desk.on('space', s => …)`，有变化时收到：

```js
{ w, h, scale, full, saver, idle,          // 屏幕大小、缩放、是不是全屏、省电、5 分钟没人用
  bar: { x, y, w, h, low, items: [{ x, w }] }, // 顶栏；low 是在底部，items 是有内容的几段，其余地方是空的
  dock: { x, y, w, h, pos },               // pos 是 0 时在底边
  island: { x, y, w, h, open },            // 灵动岛，open 是展开着
  windows: [{ id, x, y, w, h }] }          // 看得见的窗口，要 layout 权限
```

收起来的、没有打开的不会出现，用之前先判断有没有。

### 多显示器

> 要写 `api=8`，0.2.5 之后的版本才有。没写的插件只看得到主位那块屏，和以前一样。

写了 `api=8`，`space` 事件里会多出 `screens`，每块屏一项，主位的在最前：

```js
{ …, screens: [{ id, home, left, top, w, h, scale, full, bar, dock, windows, … }] }
```

| 项 | 说明 |
| --- | --- |
| `id` | 编号，重启、重新插上都不变，可以存下来 |
| `home` | 是不是主位那块屏 |
| `left` `top` | 这块屏的左上角在整个桌面上的位置，是物理像素，用来看哪块屏在哪边 |
| 其余 | 和 `space` 最外层的一样，都是这块屏自己的。灵动岛只在主位上有 |

图层写上 `screen` 就放到那块屏上，坐标、大小和缩放都按那块屏算；写 `null` 回到主位：

```js
desk.on('space', s => {
  const other = s.screens.find(v => !v.home);
  if (other) desk.layer('clock', { screen: other.id, x: other.w - 240, y: 60 });
});
```

那块屏没接着时图层先藏起来，接上了再出现。想让它回到主位，就看 `screens` 里还有没有那个 `id`。

图层上的鼠标事件（滚轮除外）也多出两项：`screen` 是 `x`、`y` 按哪块屏算的，`over` 是鼠标实际在哪块屏的哪里。拖到别的屏时照 `over` 放：

```js
desk.on('layer', e => {
  if (e.type === 'move') desk.layer(e.name, { screen: e.over.screen, x: e.over.x - 40, y: e.over.y - 40 });
});
```

### Dock 图标和顶栏各块的位置

> 要写 `api=8`，0.2.5 之后的版本才有。没写的插件收到的和上面一样。

写了 `api=8`，`space` 事件里会多出每一块的位置：

```js
{ dock: { …, items: [{ id, kind, x, y, w, h, name }] },  // Dock 上的图标，从头到尾
  bar: { …, parts: [{ id, kind, x, y, w, h, name }] } }  // 顶栏上的各块
```

| 项 | 说明 |
| --- | --- |
| `x` `y` `w` `h` | 屏幕上的位置，和图层同一套坐标，可以直接拿来放图层。鼠标经过、图标放大时会跟着变 |
| `id` | 编号，主程序这次运行里不变，重启后会变，不要存下来。同一个应用在 Dock 和顶栏上的编号一样 |
| `kind` | 是什么，见下表 |
| `name` | 应用或插件的名字，要再声明 `window` 权限。托盘图标没有名字 |

| `dock.items` 的 `kind` | | `bar.parts` 的 `kind` | |
| --- | --- | --- | --- |
| `app` | 应用 | `app` | 应用按钮、窗口按钮 |
| `group` | 几个应用叠成的一组 | `logo` `start` `user` | 左上角标志、开始、用户 |
| `apps` | 应用面板 | `title` `menu` | 当前应用名、应用菜单 |
| `settings` | 设置 | `tray` `more` `ime` | 托盘图标、更多、输入法 |
| `bin` | 回收站 | `desktop` | 虚拟桌面 |
| `tray` | 放在 Dock 上的托盘 | `control` `clock` `bell` | 控制中心、时钟、通知 |
| `plugin` | 插件小组件 | `plugin` | 插件 |

以后可能会有新的 `kind`，不认识的跳过就好。

### 和 Dock 图标互动

`desk.dock.poke(id, { x, y })` 把 Dock 上的图标往那边拨一下，它自己晃着弹回来，要 `layer` 权限和 `api=8`：

```js
desk.on('space', s => {
  const icon = s.dock?.items?.find(i => i.kind === 'app');
  if (icon) desk.dock.poke(icon.id, { x: 12, y: 0 }); // 往右拨 12
});
desk.dock.poke(id); // 不写往哪边：朝屏幕里弹一下
```

- `x`、`y` 是屏幕方向上拨出去多远，太大的会按图标大小收住。
- 只是图标在动，点击的位置和下面的指示点不变。连着拨会叠在一起，正晃得厉害时多出来的不理。
- Dock 收起来、全屏，或者用户关了系统的动画效果时不会动。
- 只能拨 Dock 上的图标，顶栏上的不行。
- 默认拨主位那块屏的 Dock；写上 `screen` 就拨那块屏的，如 `desk.dock.poke(id, { x: 12, y: 0, screen: s.id })`。

完整的例子见[拨图标的爪子](https://github.com/perfree/deskglaze/tree/main/examples/plugins/dock-paw)：一只爪子伸到图标旁边，把它拨得晃一晃。

## 放到顶栏任意位置、代替内置模块

用户可以把任何一个顶栏插件单独拖到左、中、右的任意位置，插件不用做什么。

想代替内置模块，就在清单里写：

```ini
replaces=clock
```

启用后插件出现在时钟原来的位置，停用后恢复。插件没有内容（`desk.bar(null)`）时，原来的模块会自己回来，所以可以只在需要时才代替。

| 标识 | 模块 | 标识 | 模块 |
| --- | --- | --- | --- |
| `app` | 当前应用名 | `notif` | 通知 |
| `menu` | 应用菜单 | `clock` | 时钟 |
| `tray` | 托盘图标 | `start` | 开始 |
| `desks` | 虚拟桌面 | `tasks` | 任务 |
| `ime` | 输入法 | `user` | 用户 |
| `status` | 状态图标 | | |

可以用逗号写多个，会出现在用户正在显示的第一个的位置。左上角的图标和插件区不能代替。

## 控制中心

```ini
control=tile
```

| 形状 | 样子 |
| --- | --- |
| `tile` | 方块，一行两个，适合开关 |
| `row` | 整行，适合滑块或一段信息 |
| `button` | 小按钮，一行五个，只显示图标 |

```js
desk.control({ text: '护眼', sub: on ? '已打开' : '已关闭', icon: 'E706', check: on, act: 'eye' });
```

- 写了 `check` 就是开关
- `row` 写了 `value`（0–100）就是滑块，拖动后收到的 `text` 是新的值
- 没写 `act` 时，点一下收到的 `act` 是 `control`
- 用户可以在「设置 → 控制中心」里调整位置或去掉它

`run=` 脚本在 `===` 之后写一行 `control 护眼 | sub=已打开 check=1 act=eye`。

## 应用搜索

清单里写 `search=1`，用户在应用面板里输入时就会问你的插件：

```js
desk.on('search', ({ q }) => {
  if (!q.startsWith('#')) return [];
  return [{ text: `颜色 ${q}`, sub: '回车复制', icon: 'E790', copy: q }];
});
```

返回数组，也可以是 `async` 函数。每条结果：

| 键 | 含义 |
| --- | --- |
| `text`、`sub`、`icon` | 文字、第二行小字、图标 |
| `open`、`args` | 打开网页或内置命令；打开程序要 `run` 权限 |
| `act` | 发出 `act` 事件 |
| `copy` | 复制这段文字 |

`open`、`act`、`copy` 只用一个，都写时按这个顺序取第一个。每个插件最多显示 6 条。

用户停下输入约 0.1 秒后才会来问；还没回答时用户又改了内容，旧的结果会自动作废。

如果要联网查，或者结果不是谁都用得到，加一个前缀，只在用户输入「`gh` 内容」时才问你，`q` 里不含前缀：

```ini
search=1
search_key=gh
```

用户输入的内容是隐私：不要记录，要发到网上的必须在 `desc` 里写明。

## 主题

只写 `look_` 的插件就是主题，不需要脚本，也不会在顶栏占位置：

```ini
name=纸张主题
desc=米色底、深褐字
author=你的名字
tag=主题
version=1.0.0
api=4
icon=E790
set=color | 强调色 | color #B4552D
look_dark=2B2520,F1E6D6
look_light=F7F0E3,4A3B2A
look_accent={@color}
look_style=3
look_bar_h=34
look_bar_gap=6
look_bar_radius=12
```

- 启用时换上，停用后恢复原样，用户自己的设置不会被改写
- 用户自己动过的那几项，以用户的为准
- 可以用 `{@键}` 代入 `set=` 的设置
- 超出范围的数字会取最接近的值，写错的会忽略
- 只能改外观，隐私和系统行为的开关改不了

常用的：

| 键 | 值 |
| --- | --- |
| `look_dark`、`look_light` | 深色、浅色模式各自的 `底色,文字` |
| `look_accent` | 强调色 `RRGGBB` |
| `look_theme` | `0` 跟随系统、`1` 浅色、`2` 深色、`3` 夜间自动深色 |
| `look_style` | 材质：`0` 毛玻璃、`1` 液态玻璃、`2` 透明、`3` 纯色 |
| `look_bar_style`、`look_panel_style`、`look_apps_style` | 顶栏、面板、应用面板的材质：`0` 跟随 Dock，`1`–`4` 依次是上面四种 |
| `look_alpha`、`look_bar_alpha`、`look_panel_alpha`、`look_apps_alpha` | 底色浓度 0–1 |
| `look_blur` | 模糊 0–1 |
| `look_edge`、`look_shadow` | 边缘 0–1.6、阴影 0–2 |
| `look_font` | `0` 系统、`1` 雅黑、`2` 等线、`3` 宋体、`4` 楷体 |
| `look_speed` | 动画速度 0.5–2 |

顶栏：

| 键 | 值 |
| --- | --- |
| `look_bar_h`、`look_bar_w` | 高度 24–48、宽度 40–100（%） |
| `look_bar_gap`、`look_bar_radius` | 离屏幕边缘 0–20、圆角 0–24 |
| `look_bar_font`、`look_bar_icon` | 字号 11–18、图标 12–22 |
| `look_bar_bold` | `1` 粗体 |
| `look_bar_pill` | 胶囊：`0` 不用、`1` 每个区域一块、`2` 每个模块一块 |
| `look_bar_ink` | 透明时的文字：`0` 自动、`1` 浅色、`2` 深色 |

Dock 和面板：

| 键 | 值 |
| --- | --- |
| `look_icon`、`look_gap`、`look_margin` | 图标 28–80、间距 0–24、离边缘 0–40 |
| `look_radius` | 圆角 0–0.5，相对图标大小 |
| `look_magnify`、`look_mag_scale` | `1` 鼠标经过时放大、倍数 1.1–2.2 |
| `look_dot_style` | 运行指示：`0` 默认、`1` 圆点、`2` 短线、`3` 长条、`4` 方块、`5` 无 |
| `look_dot_accent` | `1` 运行指示用强调色 |
| `look_icon_look` | 图标：`0` 原样、`1` 黑白、`2` 强调色、`3` 柔和 |
| `look_tile` | `1` 统一成圆角方块 |
| `look_labels`、`look_hover_box`、`look_dim`、`look_bounce` | 名称、经过时高亮、没运行的变淡、启动时弹跳：`1` 或 `0` |
| `look_panel_radius`、`look_apps_radius` | 面板圆角 0–32、应用面板圆角 0–40 |

想一起换掉时钟或加控制中心的卡片，把 `look_` 和 `js`、`replaces`、`control` 写在同一个插件里就行。

## 图标包

> 能力版本 `6` 起可用，需要比 0.2.3 新的 DeskGlaze。

把图片放进一个压缩包，就能换掉一整套应用图标，不需要脚本，也不会在顶栏占位置：

```ini
name=我的图标包
desc=圆角图标，换掉常用软件的图标
author=你的名字
tag=主题
version=1.0.0
api=6
icon=E790
icons=icons.zip
icon_app=文件资源管理器, File Explorer | explorer.png
icon_sys=bell | bell.png
```

| 键 | 含义 |
| --- | --- |
| `icons` | 图片压缩包的文件名。里面的图片按文件名自动对上应用：`notepad.png` 对应 `notepad.exe`，`微信.png` 对应「微信」 |
| `icon_app` | 名字对不上时写明：`应用名、程序名或应用标识，可以写几个 \| 图片`。可以写多行 |
| `icon_sys` | 内置图标：`prefs` 设置、`apps` 应用按钮、`logo` 左上角标志、`control` 控制中心、`bell` 通知、`bin` 空回收站、`bin1` 有内容的回收站 |

- Dock、应用面板、通知和顶栏托盘都会换；停用后恢复原样
- 用户自己选的图标和图标文件夹里的优先；启用了几个图标包时，先启用的优先
- 托盘图标在应用闪烁或换图提醒时，仍显示应用自己的图
- 图片用 png、jpg、webp、bmp 或 ico，建议正方形、边长 256。只有几张时也可以不压缩，直接放在插件文件夹里
- 压缩包里只能有图片，文件名用 UTF-8；解开后最多 128 MB、8192 个文件
- 用别人画的图标时，先确认许可允许再分发，并附上许可证和来源
- 完整的例子见 [whitesur-icons](../plugins/whitesur-icons)。放在自己的仓库时，把 `icons.zip` 写进打包脚本的 `FILES`，见[主题和图标包](publish-plugin.md#主题和图标包)

## 调试

- 保存文件后约一秒自动重新载入，`plugin.ini` 也一样
- `console.log`、`console.warn`、`console.error` 和报错的行号，都在「设置 → 插件」这个插件设置页的「最近的日志」里
- 面板不对时先看日志，再检查 `tag` 有没有写错：不认识的元素会跳过

## 限制

所有 JS 插件跑在同一个单独的进程里，互相看不到对方，出错不影响主程序；没有启用 JS 插件时不会有这个进程。

| | 每个插件 |
| --- | --- |
| 内存 | 32 MB |
| 一次回调 | 2 秒，连着超时 3 次就停掉这个插件 |
| 联网和命令 | 同时 4 个，排队 64 个 |
| 定时器 | 200 个 |
| 面板 | 200 个元素，单次内容 256 KB |
| 保存的数据 | 1 MB |

等待 `fetch`、`desk.run` 和定时器的时间不算在 2 秒里。

## 常见问题

**点了没反应**：`desk.on('act', …)` 里改完状态，有没有再调用一次画界面的函数？没有写 `panel=custom` 时面板不会打开。

**顶栏上看不到**：至少要用 `desk.bar` 给出 `text` 或 `icon`，`place` 不能是 `dock` 或 `island`。

**提示没有权限**：清单里补上 `permissions=`，保存后自动生效。

**设置的数字算出来不对**：`desk.settings` 里都是文字，`'25' + 5` 是 `'255'`，先用 `Number()`。

**提交到商店**：可以[放在自己的仓库](publish-plugin.md)，登记一次后自己发版；也可以[提交到插件仓库](../README.md#提交到本仓库)。JS 插件、主题和图标包都一样。`api=` 必须写：JS 和主题写 `4`，用了图层或布局写 `5`，图标包写 `6`。这样旧版用户才会看到该更新主程序的提示。
