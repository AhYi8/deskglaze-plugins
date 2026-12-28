// Unified file-search plugin: flat provider architecture (arke.js, everything.js).
// Future index services (e.g. a local-index.js daemon adapter) can plug into `providers` below
// using the exact same { id, name, search, reveal, openAll, start } contract.
const zh = desk.lang === 'zh';

const KINDS = [
  ['all', zh ? '全部' : 'All'],
  ['file', zh ? '文件' : 'Files'],
  ['folder', zh ? '文件夹' : 'Folders'],
  ['docs', zh ? '文档' : 'Docs'],
  ['images', zh ? '图片' : 'Images'],
  ['video', zh ? '视频' : 'Video'],
  ['audio', zh ? '音频' : 'Audio'],
  ['apps', zh ? '应用' : 'Apps'],
];
const SORTS = [
  ['smart', zh ? '智能' : 'Smart'],
  ['name', zh ? '名称' : 'Name'],
  ['size', zh ? '大小' : 'Size'],
  ['type', zh ? '类型' : 'Type'],
  ['path', zh ? '路径' : 'Path'],
];
const BACKENDS = [
  ['auto', zh ? '自动' : 'Auto'],
  ['arke', 'Arke'],
  ['everything', 'Everything'],
];

const KIND_EXT = {
  docs: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'rtf', 'csv', 'odt', 'epub'],
  images: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif', 'heic'],
  video: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v'],
  audio: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'opus', 'wma'],
  apps: ['exe', 'msi', 'bat', 'cmd', 'ps1', 'msix', 'appx', 'lnk'],
};
const KIND_EXT_SETS = Object.fromEntries(Object.entries(KIND_EXT).map(([k, v]) => [k, new Set(v)]));
const GOOD_EXT = new Set([
  ...KIND_EXT.docs, ...KIND_EXT.images, ...KIND_EXT.video, ...KIND_EXT.audio,
  'zip', '7z', 'rar', 'tar', 'gz', 'xz', 'zst', 'exe',
  'rs', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'c', 'cpp', 'h', 'cs', 'java', 'kt',
  'json', 'toml', 'yaml', 'yml', 'html', 'css', 'sql', 'sh',
]);
const LINK_EXT = new Set(['lnk', 'url']);
const NOISE_EXT_ARR = [
  'dll', 'sys', 'mui', 'cat', 'etl', 'tmp', 'bak', 'old', 'cache', 'pdb', 'rlib', 'rmeta',
  'd', 'o', 'obj', 'pyc', 'class', 'manifest', 'winmd', 'tlb', 'ocx', 'drv', 'nls', 'pf',
  'db-wal', 'db-shm', 'lock', 'sig', 'tlog', 'ipdb', 'iobj', 'ilk', 'exp', 'lib',
];
const NOISE_EXT = new Set(NOISE_EXT_ARR);
const HARD_NOISE_DIRS = [
  '\\windows\\winsxs\\', '\\windows\\system32\\', '\\windows\\syswow64\\', '\\windows\\prefetch\\',
  '\\windows\\servicing\\', '\\windows\\installer\\', '\\windows\\softwaredistribution\\',
  '\\microsoft\\windows\\recent\\', '\\$recycle.bin\\', '\\system volume information\\',
  '\\node_modules\\', '\\.git\\', '\\target\\debug\\build\\', '\\target\\release\\build\\',
];
const HARD_NOISE_SEGMENTS = [
  'winsxs', 'system32', 'syswow64', 'prefetch', 'servicing', 'installer', 'softwaredistribution',
  'recent', '$recycle.bin', 'recycle', 'system volume information', 'node_modules', '.git',
  'target', 'debug', 'release', 'build',
];
const SOFT_NOISE_DIRS = [
  '\\appdata\\local\\temp\\', '\\appdata\\local\\packages\\', '\\target\\debug\\', '\\target\\deps\\',
  '\\__pycache__\\', '\\programdata\\', '\\appdata\\roaming\\', '\\tmp\\',
];
const USER_DIRS = [
  '\\desktop\\', '\\documents\\', '\\downloads\\', '\\pictures\\', '\\videos\\', '\\music\\', '\\onedrive\\',
];

function quoteArg(s) {
  const clean = String(s ?? '').replace(/[\r\n\0]/g, '');
  return '"' + clean.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}

function splitPath(full) {
  const i = Math.max(full.lastIndexOf('\\'), full.lastIndexOf('/'));
  if (i < 0) return { name: full, dir: '' };
  if (i === 2 && full[1] === ':') return { name: full.slice(3), dir: full.slice(0, 3) };
  return { name: full.slice(i + 1) || full, dir: full.slice(0, i) };
}

function isLocalPath(p) {
  return /^([a-zA-Z]:[\\/]|\\\\)/.test(String(p ?? ''));
}

function revealExplorer(path) {
  if (!isLocalPath(path)) return;
  desk.open('explorer.exe', `/select,${quoteArg(path)}`);
}

function mentionsHardNoise(qLow) {
  for (const seg of HARD_NOISE_SEGMENTS) {
    if (qLow.includes(seg)) return true;
  }
  return false;
}

const exeCache = Object.create(null);
const exeMiss = Object.create(null);
const EXE_MISS_TTL = 60 * 1000;
async function resolveExe(cfg) {
  const strip = s => String(s ?? '').trim().replace(/^"|"$/g, '').replace(/[\r\n\0]/g, '');
  const custom = strip(desk.settings[cfg.settingKey]);
  if (custom) {
    delete exeMiss[cfg.storageKey];
    return custom;
  }
  const missAt = exeMiss[cfg.storageKey];
  if (missAt && Date.now() - missAt < EXE_MISS_TTL) return '';
  const check = async candidate => {
    if (!candidate) return '';
    try {
      const ok = (await desk.run(`powershell.exe -NoProfile -Command "if (Test-Path -LiteralPath '${candidate.replace(/'/g, "''")}') { '1' }"`, { timeout: 6 })).trim();
      return ok === '1' ? candidate : '';
    } catch { return ''; }
  };
  if (exeCache[cfg.storageKey]) {
    if (await check(exeCache[cfg.storageKey])) return exeCache[cfg.storageKey];
    delete exeCache[cfg.storageKey];
  }
  const saved = strip(desk.storage.get(cfg.storageKey, ''));
  if (saved) {
    if (await check(saved)) { exeCache[cfg.storageKey] = saved; return saved; }
    desk.storage.remove(cfg.storageKey);
  }
  const procs = cfg.procNames.map(n => `'${n}'`).join(',');
  const fallbacks = cfg.fallbackDirs.map(f => `[Environment]::ExpandEnvironmentVariables('${f}')`).join(',');
  const ps = [
    `$p = Get-Process ${procs} -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path;`,
    `if (-not $p) { $c = Get-Command '${cfg.exeName}' -ErrorAction SilentlyContinue; if ($c) { $p = $c.Source } }`,
    `if (-not $p) { foreach ($r in 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${cfg.exeName}','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${cfg.exeName}') { $v = (Get-ItemProperty $r -ErrorAction SilentlyContinue).'(default)'; if ($v) { $p = $v; break } } }`,
    `if (-not $p) { $u = Get-ItemProperty 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*${cfg.displayMatch}*' } | Select-Object -First 1; if ($u) { if ($u.InstallLocation) { $c = Join-Path $u.InstallLocation '${cfg.exeName}'; if (Test-Path -LiteralPath $c) { $p = $c } }; if (-not $p -and $u.DisplayIcon) { $ic = ($u.DisplayIcon -split ',')[0].Trim([char]34); if (Test-Path -LiteralPath $ic) { $p = $ic } } } }`,
    `if (-not $p) { foreach ($f in ${fallbacks}) { if (Test-Path -LiteralPath $f) { $p = $f; break } } }`,
    `if ($p) { Write-Output $p.Trim([char]34) }`,
  ].join(' ');
  try {
    const out = strip((await desk.run(`powershell.exe -NoProfile -Command "${ps}"`, { timeout: 8 })).split(/\r?\n/)[0]);
    if (out) {
      delete exeMiss[cfg.storageKey];
      exeCache[cfg.storageKey] = out;
      desk.storage.set(cfg.storageKey, out);
      return out;
    }
  } catch {}
  exeMiss[cfg.storageKey] = Date.now();
  return '';
}

const helpers = {
  quoteArg,
  splitPath,
  isLocalPath,
  revealExplorer,
  resolveExe,
  kindExt: KIND_EXT,
  noiseExtList: [...NOISE_EXT_ARR, 'lnk', 'url'].join(';'),
  hardNoiseDirs: HARD_NOISE_DIRS,
  mentionsHardNoise,
};

function loadProvider(file) {
  const src = desk.readText(file);
  return new Function('desk', 'helpers', `'use strict';\n${src}\nreturn provider;`)(desk, helpers);
}

const providers = {
  arke: loadProvider('arke.js'),
  everything: loadProvider('everything.js'),
};
const previewer = new Function('desk', 'helpers', `'use strict';\n${desk.readText('preview.js')}\nreturn previewer;`)(desk, helpers);

let seq = 0;
let hitsSeq = 0;
let query = '';
let lastTrimmed = '';
let busy = false;
let previewOpen = false;
let previewFile = '';
let previewSeq = 0;
let switchInFlight = false;
let pendingSwitch = null; // { seq, path }
let lastPreviewOn = true;
let lastPreviewCmd = '';
let activeId = null;
let state = 'idle'; // idle | ok | not_running | uipi | index_unavailable | unavailable | error
let stateMsg = '';
let notice = '';
let hits = [];
let total = 0;
let exactTotal = true;
let more = false;

let curBackend = 'auto';
let curKind = 'all';
let curSort = 'smart';
let curNoise = true;
let lastBarKey = '';
let lastQueryKey = '';
let lastPrefer = '';

function readSettings() {
  const b = String(desk.settings.backend ?? 'auto');
  const k = String(desk.settings.kind ?? 'all');
  const s = String(desk.settings.sort ?? 'smart');
  return {
    backend: BACKENDS.some(x => x[0] === b) ? b : 'auto',
    prefer: desk.settings.prefer === 'everything' ? 'everything' : 'arke',
    kind: KINDS.some(x => x[0] === k) ? k : 'all',
    sort: SORTS.some(x => x[0] === s) ? s : 'smart',
    noise: desk.settings.hide_noise !== '0',
    limit: limitOf(),
    barKey: `${desk.settings.bar_box !== '0'}|${desk.settings.bar_w ?? 170}`,
    evInst: String(desk.settings.ev_inst ?? ''),
  };
}

function syncFromSettings(force) {
  const s = readSettings();
  const qKey = `${s.backend}|${s.prefer}|${s.kind}|${s.sort}|${s.noise}|${s.limit}|${s.evInst}`;
  const barChanged = force || s.barKey !== lastBarKey;
  const queryChanged = force || qKey !== lastQueryKey;
  if (s.backend !== curBackend || s.prefer !== lastPrefer) activeId = null;
  curBackend = s.backend;
  lastPrefer = s.prefer;
  curKind = s.kind;
  curSort = s.sort;
  curNoise = s.noise;
  lastBarKey = s.barKey;
  lastQueryKey = qKey;
  return { barChanged, queryChanged };
}

function markLocalQueryKey() {
  const s = readSettings();
  lastQueryKey = `${curBackend}|${lastPrefer}|${curKind}|${curSort}|${curNoise}|${s.limit}|${s.evInst}`;
}

function labelOf(list, key) {
  const hit = list.find(x => x[0] === key);
  return hit ? hit[1] : list[0][1];
}
function keyOf(list, label) {
  const hit = list.find(x => x[1] === label);
  return hit ? hit[0] : list[0][0];
}

function limitOf() {
  const n = Number(desk.settings.limit ?? 16);
  return Number.isFinite(n) ? Math.max(6, Math.min(50, Math.round(n))) : 16;
}

function backendOrder() {
  if (curBackend === 'arke') return ['arke'];
  if (curBackend === 'everything') return ['everything'];
  return lastPrefer === 'everything' ? ['everything', 'arke'] : ['arke', 'everything'];
}

function extOf(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function stemOf(name, isDir) {
  if (isDir) return name;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function processHits(rawHits, rawQuery, limit) {
  const qLow = rawQuery.trim().toLowerCase();
  const rawTokens = qLow.split(/\s+/).filter(Boolean);
  const terms = rawTokens.filter(t => !/^([!\-]?(ext|size|dm|dc|file|folder|path|parent|content|type):|\|)/i.test(t));
  const askFolder = /(^|\s)folder:/i.test(qLow) || curKind === 'folder';
  const catSet = KIND_EXT_SETS[curKind] || null;
  const wantExt = new Set();
  for (const t of rawTokens) {
    const m = /^ext:(.+)$/i.exec(t);
    if (m) m[1].split(';').map(e => e.replace(/^\./, '').toLowerCase()).filter(Boolean).forEach(e => wantExt.add(e));
  }
  const filterOn = curNoise && !wantExt.size && !catSet;
  const skipHardNoise = mentionsHardNoise(qLow);
  const needle = terms.join(' ');
  const wordRe = needle ? new RegExp(`(^|[\\s._\\-\\(\\[])` + needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : null;

  const kindMatched = [];
  const kept = [];
  for (let i = 0; i < rawHits.length; i++) {
    const h = rawHits[i];
    const nameLow = h.name.toLowerCase();
    const ext = h.isDir ? '' : extOf(nameLow);
    if (curKind === 'file' && h.isDir) continue;
    if (curKind === 'folder' && !h.isDir) continue;
    if (catSet && (h.isDir || !catSet.has(ext))) continue;

    const stemLow = stemOf(nameLow, h.isDir);
    const pathLow = h.path.toLowerCase();
    const userAskedExt = ext && (wantExt.has(ext) || qLow.includes(`.${ext}`) || qLow === ext);
    const isNoiseExt = !h.isDir && NOISE_EXT.has(ext) && !userAskedExt;
    const isLinkExt = !h.isDir && LINK_EXT.has(ext) && !userAskedExt && curKind !== 'apps';

    let inHardNoise = false;
    if (!skipHardNoise) {
      for (const d of HARD_NOISE_DIRS) {
        if (pathLow.includes(d)) { inHardNoise = true; break; }
      }
    }

    let score = 0;
    if (needle) {
      if (nameLow === needle || stemLow === needle) score += 160;
      else if (nameLow.startsWith(needle)) score += 95;
      else if (wordRe && wordRe.test(nameLow)) score += 65;
      else if (nameLow.includes(needle)) score += 40;
      else if (terms.length > 1 && terms.every(t => nameLow.includes(t))) score += 30;
    }
    score += Math.max(0, 18 - h.name.length * 0.25);

    if (h.isDir) {
      if (askFolder) score += 40;
      else if (needle && nameLow === needle) score += 10;
    } else {
      score += askFolder ? 0 : 55;
      if (GOOD_EXT.has(ext)) score += 28;
      if (isLinkExt) score -= 80;
      if (isNoiseExt) score -= 100;
    }

    if (inHardNoise) score -= 110;
    else {
      for (const d of SOFT_NOISE_DIRS) {
        if (pathLow.includes(d)) { score -= 45; break; }
      }
      for (const d of USER_DIRS) {
        if (pathLow.includes(d)) { score += 35; break; }
      }
    }

    const entry = { h, ext, score, idx: i };
    kindMatched.push(entry);
    if (!(filterOn && (inHardNoise || isNoiseExt || isLinkExt))) kept.push(entry);
  }

  const list = kept.length === 0 && kindMatched.length > 0 && filterOn ? kindMatched : kept;

  switch (curSort) {
    case 'name':
      list.sort((a, b) => a.h.name.localeCompare(b.h.name) || a.h.path.localeCompare(b.h.path));
      break;
    case 'size':
      list.sort((a, b) => ((b.h.size ?? -1) - (a.h.size ?? -1)) || a.h.name.localeCompare(b.h.name));
      break;
    case 'type':
      list.sort((a, b) => (a.h.isDir === b.h.isDir ? 0 : a.h.isDir ? 1 : -1) || a.ext.localeCompare(b.ext) || a.h.name.localeCompare(b.h.name));
      break;
    case 'path':
      list.sort((a, b) => a.h.path.localeCompare(b.h.path));
      break;
    default:
      list.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
      break;
  }
  return list.slice(0, limit).map(x => x.h);
}

function fmtSize(n) {
  if (n == null || !Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let u = 0;
  while (v >= 1023.5 && u < units.length - 1) { v /= 1024; u += 1; }
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[u]}`;
}

function fileIcon(item) {
  if (item.isDir) return 'E8B7';
  const ext = extOf(item.name);
  if (KIND_EXT_SETS.images.has(ext)) return 'EB9F';
  if (KIND_EXT_SETS.video.has(ext)) return 'E8B2';
  if (KIND_EXT_SETS.audio.has(ext)) return 'EC4F';
  if (KIND_EXT_SETS.docs.has(ext)) return 'E8A5';
  if (KIND_EXT_SETS.apps.has(ext)) return 'E756';
  if (/^(zip|7z|rar|tar|gz|xz|zst|bz2|iso)$/.test(ext)) return 'E7B8';
  if (/^(rs|js|mjs|ts|tsx|jsx|py|go|c|cpp|h|hpp|cs|java|kt|json|toml|ya?ml|ini|xml|html|css|sql|sh)$/.test(ext)) return 'E943';
  return 'E7C3';
}

function trimDir(d) {
  if (!d) return '';
  const chars = Array.from(d);
  if (chars.length <= 72) return d;
  return `${chars.slice(0, 20).join('')}…${chars.slice(-48).join('')}`;
}

function updateBar() {
  const showBox = desk.settings.bar_box !== '0';
  if (showBox) {
    const w = Math.max(100, Math.min(260, Number(desk.settings.bar_w ?? 170) || 170));
    desk.bar({ icon: 'E721', text: zh ? '搜索文件…' : 'Search files…', box: w });
  } else {
    desk.bar({ icon: 'E721', text: '' });
  }
}

function statusText() {
  const who = activeId ? providers[activeId].name : backendOrder().map(k => providers[k].name).join(' / ');
  switch (state) {
    case 'not_running':
      return zh ? `未检测到正在运行的 ${who}` : `${who} is not running`;
    case 'uipi':
      return zh ? `${who} 正在以管理员权限运行，系统阻止了跨权限通信` : `${who} is running as administrator (blocked by Windows UIPI)`;
    case 'index_unavailable':
      return zh ? `${who} 索引尚未就绪或未开启全盘索引` : `${who} index is not ready or turned off`;
    case 'unavailable':
      return stateMsg
        ? (zh ? `${who} 暂时无响应（错误码 ${stateMsg}）` : `${who} did not reply in time (code ${stateMsg})`)
        : (zh ? `${who} 暂时无响应` : `${who} did not reply in time`);
    case 'error':
      return zh ? `${who} 返回错误：${stateMsg}` : `${who} error: ${stateMsg}`;
    default:
      return '';
  }
}

function warnColor() {
  return desk.dark ? 'FFB340' : 'C85A00';
}

function shouldSearchNow(q) {
  return q.length > 0 || curKind !== 'all';
}

function render() {
  const active = activeId && backendOrder().includes(activeId) ? providers[activeId] : null;
  const inputEl = {
    tag: 'input',
    icon: 'E721',
    text: zh
      ? `搜索文件…（Enter 打开 · Shift+Enter 定位 · Ctrl+C 复制路径${previewer.enabled() ? ' · ↓+Space 预览' : ''}）`
      : `Search files… (Enter open · Shift+Enter reveal · Ctrl+C copy${previewer.enabled() ? ' · ↓+Space preview' : ''})`,
    act: 'q',
    live: true,
  };
  if (previewer.enabled()) inputEl.sel_act = 'sel';
  if (previewOpen) inputEl.esc_act = 'preview_close';
  const ui = [
    inputEl,
    {
      tag: 'select',
      drop: true,
      icon: 'E7C3',
      text: zh ? '类型' : 'Type',
      options: KINDS.map(x => x[1]),
      value: labelOf(KINDS, curKind),
      act: 'kind',
    },
    {
      tag: 'select',
      drop: true,
      icon: 'E8CB',
      text: zh ? '排序' : 'Sort',
      options: SORTS.map(x => x[1]),
      value: labelOf(SORTS, curSort),
      act: 'sort',
    },
    {
      tag: 'select',
      drop: true,
      icon: 'E9CE',
      text: zh ? '引擎' : 'Engine',
      options: BACKENDS.map(x => x[1]),
      value: labelOf(BACKENDS, curBackend),
      act: 'backend',
    },
    {
      tag: 'button',
      icon: 'E71C',
      text: zh ? (curNoise ? '精简结果' : '显示全部') : (curNoise ? 'Clean' : 'Show all'),
      check: curNoise,
      act: 'toggle_noise',
    },
  ];

  const q = query.trim();
  if (!shouldSearchNow(q)) {
    const eng = active ? active.name : backendOrder().map(k => providers[k].name).join(' / ');
    ui.push({
      tag: 'text',
      text: zh
        ? `当前引擎：${eng} · 支持原生语法（ext:pdf、size:>10mb、folder:）· 切换「类型」可直接浏览`
        : `Engine: ${eng} · Native syntax (ext:pdf, size:>10mb, folder:) · Pick a Type to browse`,
      dim: true,
      size: 11.5,
    });
    if (notice) ui.push({ tag: 'text', text: notice, color: warnColor(), size: 11.5 });
    desk.panel(ui);
    return;
  }

  if (state !== 'idle' && state !== 'ok') {
    ui.push({ tag: 'text', text: statusText(), color: warnColor(), size: 12.5 });
    if (notice) ui.push({ tag: 'text', text: notice, color: warnColor(), size: 11.5 });
    for (const id of backendOrder()) {
      const p = providers[id];
      ui.push({
        tag: 'button',
        icon: 'E768',
        text: zh ? `启动 ${p.name}` : `Start ${p.name}`,
        act: `start:${id}`,
      });
    }
    ui.push({ tag: 'button', icon: 'E72C', text: zh ? '重试' : 'Retry', act: 'retry' });
    desk.panel(ui);
    return;
  }

  if (busy && hits.length === 0) {
    ui.push({ tag: 'text', text: zh ? '正在搜索…' : 'Searching…', dim: true, size: 12 });
    desk.panel(ui);
    return;
  }

  if (hits.length === 0) {
    ui.push({
      tag: 'text',
      text: q
        ? (zh ? `未找到与「${q}」匹配的结果` : `No results matched “${q}”`)
        : (zh ? '该分类下暂无结果' : 'No items in this category'),
      dim: true,
      size: 12.5,
    });
  } else {
    hits.forEach((h, i) => {
      const row = {
        tag: 'row',
        icon: fileIcon(h),
        text: h.name,
        sub: trimDir(h.dir),
        right: h.isDir ? (zh ? '文件夹' : 'Folder') : fmtSize(h.size),
        aux_icon: 'E838',
        aux_act: `reveal:${hitsSeq}:${i}`,
        copy: h.path,
      };
      if (previewer.enabled() && isLocalPath(h.path)) row.preview_act = `preview:${hitsSeq}:${i}`;
      if (isLocalPath(h.path)) row.open = h.path;
      ui.push(row);
    });
  }

  if (notice) ui.push({ tag: 'text', text: notice, color: warnColor(), size: 11.5 });

  if (active) {
    const countLabel = total > 0 ? (!exactTotal && more ? `${total}+` : `${total}`) : '';
    ui.push({ tag: 'line' });
    const partialSort = active.id === 'arke' && more && curSort !== 'smart';
    const openAllRow = {
      tag: 'row',
      icon: 'E8A7',
      text: zh
        ? `在 ${active.name} 中查看全部${countLabel ? `（${countLabel}）` : ''}`
        : `View all in ${active.name}${countLabel ? ` (${countLabel})` : ''}`,
      dim: true,
      act: 'open_all',
    };
    if (partialSort) {
      openAllRow.sub = zh
        ? 'Arke 接口暂不支持服务端排序，当前仅在返回窗口内排序'
        : 'Arke API has no server-side sort; sorted within the fetched window only';
    }
    ui.push(openAllRow);
  }

  desk.panel(ui);
}

function clearPreviewState() {
  const wasOpen = previewOpen;
  previewSeq += 1;
  previewOpen = false;
  previewFile = '';
  pendingSwitch = null;
  return wasOpen;
}

async function pumpSwitch() {
  if (switchInFlight) return;
  switchInFlight = true;
  try {
    while (pendingSwitch) {
      const job = pendingSwitch;
      pendingSwitch = null;
      if (!previewOpen || job.seq !== previewSeq) continue;
      let res = { ok: false };
      try { res = await previewer.switchTo(job.path); } catch {}
      if (job.seq !== previewSeq || !previewOpen) continue;
      if (res && res.ok) {
        previewFile = job.path;
      } else {
        previewOpen = false;
        previewFile = '';
        pendingSwitch = null;
        render();
      }
    }
  } finally {
    switchInFlight = false;
  }
}

async function runSearch(raw) {
  query = raw;
  notice = '';
  const wasPreviewOpen = clearPreviewState();
  const q = raw.trim();
  lastTrimmed = q;
  const mySeq = ++seq;
  if (!shouldSearchNow(q)) {
    busy = false;
    state = 'idle';
    stateMsg = '';
    hits = [];
    hitsSeq = mySeq;
    total = 0;
    exactTotal = true;
    more = false;
    render();
    return;
  }
  busy = true;
  if (hits.length === 0 || wasPreviewOpen) render();

  const order = backendOrder();
  const limit = limitOf();
  const fetchLimit = Math.min(200, Math.max(limit * 10, 120));
  let last = null;
  let lastId = order[0];
  for (const id of order) {
    let res;
    try {
      res = await providers[id].search(q, fetchLimit, curKind, curNoise, curSort);
    } catch (e) {
      res = { status: 'error', message: String(e?.message ?? e), hits: [], more: false, total: 0, exactTotal: true };
    }
    if (mySeq !== seq) return;
    if (res.status === 'ok') {
      activeId = id;
      state = 'ok';
      stateMsg = '';
      hits = processHits(res.hits, q, limit);
      hitsSeq = mySeq;
      total = res.total;
      exactTotal = res.exactTotal !== false;
      more = !!res.more;
      busy = false;
      render();
      return;
    }
    last = res;
    lastId = id;
    if (order.length > 1 && ['not_running', 'uipi', 'index_unavailable', 'unavailable'].includes(res.status)) {
      continue;
    }
    break;
  }
  activeId = lastId;
  state = last?.status || 'error';
  stateMsg = String(last?.message ?? last?.error ?? '');
  hits = [];
  hitsSeq = mySeq;
  total = 0;
  exactTotal = true;
  more = false;
  busy = false;
  render();
}

function handleLaunchError(p, res, mySeq) {
  if (mySeq !== seq || !res || res.ok) return;
  notice = zh
    ? `找不到 ${p.name} 可执行文件，请在插件设置中填写 ${p.id === 'arke' ? 'arke.exe' : 'Everything.exe'} 路径`
    : `Could not locate ${p.name} executable. Set its path in plugin settings.`;
  render();
}

function previewErrorText(res) {
  switch (res?.error) {
    case 'qlite_pipe_off':
      return zh
        ? '检测到 qlite，请先在 %APPDATA%\\qlite\\settings.toml 中开启 quicklook_apps = true'
        : 'qlite detected: set quicklook_apps = true in %APPDATA%\\qlite\\settings.toml';
    case 'not_found':
      return zh
        ? '未检测到 QuickLook 或 qlite，可在插件设置中配置外部预览程序'
        : 'QuickLook or qlite not found. Configure an external previewer in plugin settings.';
    case 'bad_syntax':
      return zh
        ? '外部预览配置格式不正确（支持 auto / quicklook / qlite、命令 {file}，或 pipe:\\\\.\\pipe\\名称 消息 {file} || 命令）'
        : 'Invalid preview format (use auto / quicklook / qlite, cmd {file}, or pipe:\\\\.\\pipe\\name msg {file} || cmd)';
    case 'uipi':
      return zh
        ? '预览程序正在以管理员权限运行，系统阻止了跨权限通信'
        : 'Preview app is running as administrator (blocked by Windows UIPI)';
    case 'no_sid':
      return zh ? '无法获取当前用户 SID，无法连接预览管道' : 'Could not resolve current user SID for preview pipe';
    case 'not_running':
      return zh ? '预览程序未运行且未配置启动回退命令' : 'Preview app is not running and no fallback command is set';
    case 'pipe_error':
      return res.code
        ? (zh ? `无法写入预览管道（错误码 ${res.code}）` : `Could not write to preview pipe (code ${res.code})`)
        : (zh ? '无法写入预览管道' : 'Could not write to preview pipe');
    default:
      return zh ? '无法打开外部预览' : 'Could not open external preview';
  }
}

desk.on('show', () => {
  seq += 1;
  hitsSeq = seq;
  syncFromSettings(true);
  query = '';
  lastTrimmed = '';
  busy = false;
  clearPreviewState();
  lastPreviewOn = previewer.enabled();
  lastPreviewCmd = String(desk.settings.preview_cmd ?? '').trim();
  state = 'idle';
  stateMsg = '';
  notice = '';
  hits = [];
  total = 0;
  exactTotal = true;
  more = false;
  if (curKind !== 'all') runSearch('');
  else render();
  previewer.refreshHints(false);
});

desk.on('input', ({ text }) => {
  const s = String(text ?? '');
  const trimmed = s.trim();
  if (trimmed === lastTrimmed && (trimmed.length > 0 || curKind === 'all')) {
    query = s;
    return;
  }
  runSearch(s);
});

desk.on('act', async ({ act, text }) => {
  if (act === 'q') {
    runSearch(String(text ?? query));
  } else if (act === 'kind') {
    curKind = keyOf(KINDS, text);
    markLocalQueryKey();
    desk.set('kind', curKind);
    runSearch(query);
  } else if (act === 'sort') {
    curSort = keyOf(SORTS, text);
    markLocalQueryKey();
    desk.set('sort', curSort);
    runSearch(query);
  } else if (act === 'backend') {
    curBackend = keyOf(BACKENDS, text);
    activeId = null;
    markLocalQueryKey();
    desk.set('backend', curBackend);
    runSearch(query);
  } else if (act === 'toggle_noise') {
    curNoise = !curNoise;
    markLocalQueryKey();
    desk.set('hide_noise', curNoise ? '1' : '0');
    runSearch(query);
  } else if (act === 'retry') {
    runSearch(query);
  } else if (act === 'open_all') {
    const p = activeId ? providers[activeId] : providers[backendOrder()[0]];
    if (!p) return;
    const mySeq = seq;
    let res;
    try { res = await p.openAll(query, curKind, curNoise); }
    catch { res = { ok: false }; }
    handleLaunchError(p, res, mySeq);
  } else if (act.startsWith('reveal:')) {
    const [, rawSeq, rawIdx] = act.split(':');
    if (Number(rawSeq) !== hitsSeq) return;
    const item = hits[Number(rawIdx)];
    if (!item || !isLocalPath(item.path)) return;
    const handled = await providers.arke.reveal(item);
    if (!handled) helpers.revealExplorer(item.path);
  } else if (act.startsWith('preview:')) {
    const [, rawSeq, rawIdx] = act.split(':');
    if (Number(rawSeq) !== hitsSeq) return;
    const item = hits[Number(rawIdx)];
    if (!item || !isLocalPath(item.path)) return;
    const mySeq = hitsSeq;
    const myPrevSeq = ++previewSeq;
    pendingSwitch = null;
    let res;
    try { res = await previewer.toggle(item); }
    catch { res = { ok: false, error: 'error' }; }
    if (mySeq !== hitsSeq || myPrevSeq !== previewSeq) return;
    if (res.ok) {
      const wasOpen = previewOpen;
      if (previewOpen && previewFile === item.path) {
        previewOpen = false;
        previewFile = '';
      } else {
        previewOpen = !!res.canSwitch;
        previewFile = previewOpen ? item.path : '';
      }
      if (notice || previewOpen !== wasOpen) { notice = ''; render(); }
    } else if (res.error !== 'disabled') {
      previewOpen = false;
      previewFile = '';
      notice = previewErrorText(res);
      render();
    }
  } else if (act === 'preview_close') {
    const wasOpen = clearPreviewState();
    if (wasOpen) {
      render();
      try { await previewer.close(); } catch {}
    }
  } else if (act === 'sel') {
    if (!previewOpen || !text || !text.startsWith('preview:')) return;
    const [, rawSeq, rawIdx] = text.split(':');
    if (Number(rawSeq) !== hitsSeq) return;
    const item = hits[Number(rawIdx)];
    if (!item || !isLocalPath(item.path)) return;
    pendingSwitch = { seq: previewSeq, path: item.path };
    pumpSwitch();
  } else if (act.startsWith('start:')) {
    const id = act.slice(6);
    const p = providers[id];
    if (!p) return;
    const mySeq = seq;
    let res;
    try { res = await p.start(); }
    catch { res = { ok: false }; }
    handleLaunchError(p, res, mySeq);
  }
});

desk.on('set', () => {
  const prevOn = previewer.enabled();
  const prevCmd = String(desk.settings.preview_cmd ?? '').trim();
  const previewChanged = prevOn !== lastPreviewOn || prevCmd !== lastPreviewCmd;
  lastPreviewOn = prevOn;
  lastPreviewCmd = prevCmd;
  if (previewChanged) clearPreviewState();
  const { barChanged, queryChanged } = syncFromSettings(false);
  if (barChanged) updateBar();
  if (queryChanged) {
    if (shouldSearchNow(query.trim())) runSearch(query);
    else render();
  } else if (previewChanged) {
    render();
  }
  previewer.refreshHints(false);
});

desk.on('theme', () => {
  render();
});

syncFromSettings(true);
lastPreviewOn = previewer.enabled();
lastPreviewCmd = String(desk.settings.preview_cmd ?? '').trim();
updateBar();
render();
previewer.refreshHints(true);
