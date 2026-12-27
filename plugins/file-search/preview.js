// Generic external quick-preview adapter (compatible with Arke's `external_preview` syntax):
//   pipe:\\.\pipe\<name> <message> [|| <command line>]
// Also supports built-in channel aliases: "", "auto", "quicklook", "qlite".
// Placeholders: {file}, {sid} (current Windows user SID, resolved once via `whoami /user`), {{ / }}.
// When no custom command is configured, auto-detects QuickLook / qlite (QuickLook pipe protocol).
const QL_PIPE_PREFIX = 'QuickLook.App.Pipe.';
const QL_TOGGLE = 'QuickLook.App.PipeMessages.Toggle|{file}';
const QL_SWITCH = 'QuickLook.App.PipeMessages.Switch|{file}';
const QL_CLOSE = 'QuickLook.App.PipeMessages.Close|';
const PROBE_TTL = 60 * 1000;
const ERR_TTL = 5 * 1000;
const zh = desk.lang === 'zh';

let cachedSid = '';
let sidFlight = null;
let probeCache = null; // { at, ttl, ql, qlite, qlApps }
let probeFlight = null;
let probeGen = 0;
let lastSettingSig = '';

function cleanPipeLine(s) {
  return String(s ?? '').replace(/[\r\n\0]/g, '') + '\r\n';
}

function hasPlaceholder(tpl, name) {
  const re = new RegExp(`(^|[^{])\\{${name}\\}`);
  return re.test(String(tpl ?? '').replace(/\{\{/g, ''));
}

function escapeInnerArg(s) {
  return String(s ?? '').replace(/[\r\n\0]/g, '').replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1');
}

function expandTemplate(tpl, vars, quoteFile) {
  const s = String(tpl ?? '');
  if (!quoteFile) {
    return s.replace(/\{\{|\}\}|\{(file|sid)\}/g, (m, k) => {
      if (m === '{{') return '{';
      if (m === '}}') return '}';
      return vars[k] != null ? String(vars[k]) : '';
    });
  }
  // Track quote state so `"{file}"` and `--arg="{file}"` are not double-quoted.
  let out = '';
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{' && s[i + 1] === '{') { out += '{'; i += 1; continue; }
    if (ch === '}' && s[i + 1] === '}') { out += '}'; i += 1; continue; }
    if (ch === '"' && (i === 0 || s[i - 1] !== '\\')) { inQuotes = !inQuotes; out += ch; continue; }
    if (s.startsWith('{file}', i)) {
      const f = String(vars.file ?? '');
      out += inQuotes ? escapeInnerArg(f) : helpers.quoteArg(f);
      i += 5;
      continue;
    }
    if (s.startsWith('{sid}', i)) {
      out += vars.sid != null ? String(vars.sid) : '';
      i += 4;
      continue;
    }
    out += ch;
  }
  return out;
}

function parseCmd(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let exe = '';
  let args = '';
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1);
    if (end <= 1) return null;
    exe = s.slice(1, end).trim();
    args = s.slice(end + 1).trim();
  } else {
    const m = /^(.+?\.(?:exe|bat|cmd|ps1))(?:\s+(.*))?$/i.exec(s);
    if (m) {
      exe = m[1].trim();
      args = (m[2] || '').trim();
    } else {
      const sp = s.search(/\s/);
      if (sp < 0) { exe = s; args = ''; }
      else { exe = s.slice(0, sp); args = s.slice(sp + 1).trim(); }
    }
  }
  if (!exe) return null;
  if (!hasPlaceholder(args, 'file')) args = args ? `${args} {file}` : '{file}';
  return { exe, args };
}

function parseTemplate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^pipe:/i.test(s)) {
    const sep = s.indexOf(' || ');
    const left = (sep >= 0 ? s.slice(0, sep) : s).trim();
    const fbRaw = sep >= 0 ? s.slice(sep + 4).trim() : '';
    const body = left.slice(5).trim();
    const sp = body.search(/\s/);
    if (sp < 0) return null;
    const pipePath = body.slice(0, sp).trim();
    const msgTemplate = body.slice(sp + 1).trim();
    const pipeName = pipePath.replace(/^\\\\\.\\pipe\\/i, '');
    if (!/^\\\\\.\\pipe\\[^\\/\x00-\x1f]+$/i.test(pipePath) || pipeName.length > 200 || !msgTemplate) return null;
    let fallback = null;
    if (fbRaw) {
      fallback = parseCmd(fbRaw);
      if (!fallback) return null;
    }
    return { kind: 'pipe', pipePath, msgTemplate, fallback };
  }
  const cmd = parseCmd(s);
  return cmd ? { kind: 'cmd', cmd } : null;
}

async function getSid() {
  if (cachedSid) return cachedSid;
  if (sidFlight) return sidFlight;
  sidFlight = (async () => {
    try {
      const out = await desk.run('whoami /user /fo csv /nh', { timeout: 4 });
      const m = /"(S-1-\d+(?:-\d+)+)"/.exec(String(out ?? ''));
      if (m) cachedSid = m[1];
    } catch {}
    return cachedSid;
  })();
  try { return await sidFlight; }
  finally { sidFlight = null; }
}

async function sendPipe(pipePath, msg, timeoutMs) {
  const name = pipePath.replace(/^\\\\\.\\pipe\\/i, '');
  const res = await desk.ipc.pipe({
    name,
    text: cleanPipeLine(msg),
    messageMode: false,
    writeOnly: true,
    timeout: timeoutMs || 800,
    encoding: 'utf8',
  });
  // With writeOnly=true the host never calls ReadFile, so ok=false means connect or write failed.
  if (res.ok) return { found: true, sent: true, error: 0 };
  return { found: !!res.found, sent: false, error: res.error || 0 };
}

async function listQlPipe() {
  let live = [];
  try {
    const r = await desk.ipc.listPipes(QL_PIPE_PREFIX);
    if (Array.isArray(r)) live = r.map(String).filter(Boolean);
  } catch {}
  if (live.length === 0) return '';
  if (live.length === 1) return live[0];
  const sid = await getSid();
  if (sid) {
    const mine = live.find(n => n.toLowerCase() === `${QL_PIPE_PREFIX}${sid}`.toLowerCase());
    if (mine) return mine;
  }
  return live[0];
}

async function probeDisk(force) {
  if (!force && probeCache && Date.now() - probeCache.at < probeCache.ttl) return probeCache;
  if (!force && probeFlight && probeFlight.gen === probeGen) return probeFlight.promise;
  const myGen = probeGen;
  const promise = (async () => {
    const ps = [
      "$ErrorActionPreference = 'SilentlyContinue';",
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8;",
      "$res = @{ ql = ''; qlite = ''; ql_apps = $false };",
      "$qp = Get-Process 'QuickLook' | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path;",
      "if (-not $qp) { foreach ($r in 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\QuickLook','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\QuickLook','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\QuickLook') { $d = (Get-ItemProperty $r).InstallLocation; if ($d) { $c = Join-Path $d 'QuickLook.exe'; if (Test-Path -LiteralPath $c) { $qp = $c; break } } } };",
      "if (-not $qp) { foreach ($f in (Join-Path $env:LOCALAPPDATA 'Programs\\QuickLook\\QuickLook.exe'),'C:\\Program Files\\QuickLook\\QuickLook.exe','C:\\Program Files (x86)\\QuickLook\\QuickLook.exe',(Join-Path $env:USERPROFILE 'scoop\\apps\\quicklook\\current\\QuickLook.exe')) { if (Test-Path -LiteralPath $f) { $qp = $f; break } } };",
      "if ($qp) { $res.ql = $qp };",
      "$lt = Get-Process 'qlite' | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path;",
      "if (-not $lt) { $ak = Get-Process 'arke' | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path; if ($ak) { $c = Join-Path (Split-Path $ak -Parent) 'qlite\\qlite.exe'; if (Test-Path -LiteralPath $c) { $lt = $c } } };",
      "if (-not $lt) { foreach ($f in (Join-Path $env:LOCALAPPDATA 'Programs\\qlite\\qlite.exe'),'C:\\Program Files\\qlite\\qlite.exe') { if (Test-Path -LiteralPath $f) { $lt = $f; break } } };",
      "if ($lt) { $res.qlite = $lt; $cfg = Join-Path $env:APPDATA 'qlite\\settings.toml'; if (-not (Test-Path -LiteralPath $cfg)) { $cfg = Join-Path (Split-Path $lt -Parent) 'settings.toml' }; if (Test-Path -LiteralPath $cfg) { $t = Get-Content -LiteralPath $cfg -Raw; if ($t -match '(?m)^\\s*quicklook_apps\\s*=\\s*true\\b') { $res.ql_apps = $true } } };",
      "$res | ConvertTo-Json -Compress",
    ].join(' ');
    let info = null;
    try {
      const out = await desk.run(`powershell.exe -NoProfile -Command "${ps}"`, { timeout: 6 });
      const lines = String(out ?? '').split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('{'));
      if (lines.length) info = JSON.parse(lines[lines.length - 1]);
    } catch {}
    const entry = {
      at: Date.now(),
      ttl: info ? PROBE_TTL : ERR_TTL,
      ql: info && info.ql ? String(info.ql) : '',
      qlite: info && info.qlite ? String(info.qlite) : '',
      qlApps: !!(info && info.ql_apps),
    };
    if (myGen === probeGen) probeCache = entry;
    return entry;
  })();
  const flight = { gen: myGen, promise };
  probeFlight = flight;
  try { return await promise; }
  finally { if (probeFlight === flight) probeFlight = null; }
}

async function probeChannels(force) {
  const liveQlPipe = await listQlPipe();
  const disk = await probeDisk(force);
  return {
    liveQlPipe,
    qlExe: disk.ql,
    qliteExe: disk.qlite,
    qliteCfgOn: disk.qlApps,
    qlitePipeOn: disk.qlApps || (!!liveQlPipe && !disk.ql && !!disk.qlite),
  };
}

function buildHints(ch) {
  const list = [
    { label: zh ? '自动检测（推荐）' : 'Auto detect (recommended)', value: '' },
  ];
  if (ch.qlExe || (ch.liveQlPipe && !(ch.qliteExe && ch.qliteCfgOn))) {
    list.push({ label: 'QuickLook', value: 'quicklook' });
  }
  if (ch.qliteExe) {
    list.push({
      label: ch.qlitePipeOn
        ? (zh ? 'qlite（QuickLook 管道）' : 'qlite (QuickLook pipe)')
        : (zh ? 'qlite（需开启 quicklook_apps）' : 'qlite (needs quicklook_apps)'),
      value: 'qlite',
    });
  }
  return list;
}

function invalidateIfChanged() {
  const sig = `${desk.settings.preview_on !== '0'}|${String(desk.settings.preview_cmd ?? '').trim()}`;
  if (sig !== lastSettingSig) {
    lastSettingSig = sig;
    probeGen += 1;
    probeCache = null;
  }
}

function isAutoCmd(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return !s || s === 'auto';
}

function pipeWithFallback(liveQlPipe, exe) {
  const target = liveQlPipe ? `\\\\.\\pipe\\${liveQlPipe}` : `\\\\.\\pipe\\${QL_PIPE_PREFIX}{sid}`;
  const base = `pipe:${target} ${QL_TOGGLE}`;
  return exe ? `${base} || ${helpers.quoteArg(exe)} {file}` : base;
}

async function resolveConfig() {
  invalidateIfChanged();
  if (desk.settings.preview_on === '0') return { status: 'disabled', tpl: null, swTpl: '', auto: false };
  const custom = String(desk.settings.preview_cmd ?? '').trim();
  const customSw = String(desk.settings.preview_switch ?? '').trim();
  const alias = custom.toLowerCase();

  if (alias === 'quicklook') {
    const ch = await probeChannels(false);
    if (ch.liveQlPipe && (!ch.qliteExe || ch.qlExe || !ch.qliteCfgOn)) {
      return { status: 'ok', tpl: parseTemplate(pipeWithFallback(ch.liveQlPipe, ch.qlExe)), swTpl: customSw || QL_SWITCH, auto: false };
    }
    if (ch.qlExe) {
      return { status: 'ok', tpl: parseTemplate(pipeWithFallback('', ch.qlExe)), swTpl: customSw || QL_SWITCH, auto: false };
    }
    return { status: 'not_found', tpl: null, swTpl: '', auto: false };
  }
  if (alias === 'qlite') {
    const ch = await probeChannels(false);
    if (ch.qlitePipeOn && (ch.liveQlPipe || ch.qliteExe)) {
      return { status: 'ok', tpl: parseTemplate(pipeWithFallback(ch.liveQlPipe, ch.qliteExe)), swTpl: customSw || QL_SWITCH, auto: false };
    }
    if (ch.qliteExe) return { status: 'qlite_pipe_off', tpl: null, swTpl: '', auto: false };
    return { status: 'not_found', tpl: null, swTpl: '', auto: false };
  }
  if (!isAutoCmd(custom)) {
    const tpl = parseTemplate(custom);
    if (!tpl) return { status: 'bad_syntax', tpl: null, swTpl: '', auto: false };
    return { status: 'ok', tpl, swTpl: customSw, auto: false };
  }

  const liveQlPipe = await listQlPipe();
  if (liveQlPipe) {
    return { status: 'ok', tpl: parseTemplate(pipeWithFallback(liveQlPipe, '')), swTpl: customSw || QL_SWITCH, auto: true, livePipeOnly: true };
  }
  const disk = await probeDisk(false);
  if (disk.ql) {
    return { status: 'ok', tpl: parseTemplate(pipeWithFallback('', disk.ql)), swTpl: customSw || QL_SWITCH, auto: true };
  }
  if (disk.qlite && disk.qlApps) {
    return { status: 'ok', tpl: parseTemplate(pipeWithFallback('', disk.qlite)), swTpl: customSw || QL_SWITCH, auto: true };
  }
  if (disk.qlite) return { status: 'qlite_pipe_off', tpl: null, swTpl: '', auto: true };
  return { status: 'not_found', tpl: null, swTpl: '', auto: true };
}

async function resolvePipeSid(tpl, extraTpl) {
  const needs = hasPlaceholder(tpl.pipePath, 'sid')
    || hasPlaceholder(tpl.msgTemplate, 'sid')
    || hasPlaceholder(extraTpl, 'sid')
    || (tpl.fallback && hasPlaceholder(tpl.fallback.args, 'sid'));
  if (!needs) return { ok: true, sid: '' };
  const sid = await getSid();
  return sid ? { ok: true, sid } : { ok: false, sid: '' };
}

const previewer = {
  enabled() {
    return desk.settings.preview_on !== '0';
  },
  resetCache() {
    probeGen += 1;
    probeCache = null;
  },
  async refreshHints(force) {
    invalidateIfChanged();
    if (typeof desk.hints !== 'function') return [];
    const ch = await probeChannels(!!force);
    const list = buildHints(ch);
    try { desk.hints('preview_cmd', list); } catch {}
    return list;
  },
  async toggle(item) {
    const filePath = typeof item === 'string' ? item : item?.path;
    if (!helpers.isLocalPath(filePath)) return { ok: false, error: 'bad_path' };
    let cfg = await resolveConfig();
    if (cfg.status !== 'ok' || !cfg.tpl) return { ok: false, error: cfg.status };

    if (cfg.tpl.kind === 'pipe') {
      let sidRes = await resolvePipeSid(cfg.tpl, '');
      if (!sidRes.ok) return { ok: false, error: 'no_sid' };
      let pipe = expandTemplate(cfg.tpl.pipePath, { sid: sidRes.sid }, false);
      let msg = expandTemplate(cfg.tpl.msgTemplate, { file: filePath, sid: sidRes.sid }, false);
      let res = await sendPipe(pipe, msg, 900);
      if (res.sent) return { ok: true, canSwitch: !!cfg.swTpl };
      if (res.found && res.error === 5) return { ok: false, error: 'uipi' };
      if (!res.found && cfg.livePipeOnly && cfg.auto) {
        // Pipe exited between listPipes and sendPipe; try disk-installed fallback.
        const disk = await probeDisk(false);
        const exe = disk.ql || (disk.qlApps ? disk.qlite : '');
        if (exe) {
          const fbTpl = parseTemplate(pipeWithFallback('', exe));
          if (fbTpl && fbTpl.fallback) {
            sidRes = await resolvePipeSid(fbTpl, '');
            if (!sidRes.ok) return { ok: false, error: 'no_sid' };
            desk.open(fbTpl.fallback.exe, expandTemplate(fbTpl.fallback.args, { file: filePath, sid: sidRes.sid }, true));
            return { ok: true, canSwitch: !!cfg.swTpl };
          }
        }
      }
      if (!res.found && cfg.tpl.fallback) {
        desk.open(cfg.tpl.fallback.exe, expandTemplate(cfg.tpl.fallback.args, { file: filePath, sid: sidRes.sid }, true));
        return { ok: true, canSwitch: !!cfg.swTpl };
      }
      return { ok: false, error: res.found ? 'pipe_error' : 'not_running', code: res.error };
    }
    const sidRes = hasPlaceholder(cfg.tpl.cmd.args, 'sid')
      ? { ok: !!(await getSid()), sid: cachedSid }
      : { ok: true, sid: '' };
    if (!sidRes.ok) return { ok: false, error: 'no_sid' };
    desk.open(cfg.tpl.cmd.exe, expandTemplate(cfg.tpl.cmd.args, { file: filePath, sid: sidRes.sid }, true));
    return { ok: true, canSwitch: false };
  },
  async switchTo(filePath) {
    if (!helpers.isLocalPath(filePath)) return { ok: false };
    const cfg = await resolveConfig();
    if (cfg.status !== 'ok' || !cfg.tpl || cfg.tpl.kind !== 'pipe' || !cfg.swTpl) return { ok: false };
    const sidRes = await resolvePipeSid(cfg.tpl, cfg.swTpl);
    if (!sidRes.ok) return { ok: false };
    const pipe = expandTemplate(cfg.tpl.pipePath, { sid: sidRes.sid }, false);
    const msg = expandTemplate(cfg.swTpl, { file: filePath, sid: sidRes.sid }, false);
    const res = await sendPipe(pipe, msg, 400);
    return { ok: res.sent };
  },
  async close() {
    const cfg = await resolveConfig();
    if (cfg.status !== 'ok' || !cfg.tpl || cfg.tpl.kind !== 'pipe') return { ok: false };
    if (!/^QuickLook\.App\.PipeMessages\./i.test(cfg.tpl.msgTemplate)) return { ok: false };
    const sidRes = await resolvePipeSid(cfg.tpl, '');
    if (!sidRes.ok) return { ok: false };
    const pipe = expandTemplate(cfg.tpl.pipePath, { sid: sidRes.sid }, false);
    const res = await sendPipe(pipe, QL_CLOSE, 400);
    return { ok: res.sent };
  },
};
