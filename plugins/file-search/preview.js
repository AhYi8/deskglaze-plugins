// Generic external quick-preview adapter (compatible with Arke's `external_preview` syntax):
//   pipe:\\.\pipe\<name> <message> [|| <command line>]
// Placeholders: {file}, {sid} (current Windows user SID, resolved once via `whoami /user`), {{ / }}.
// When no custom command is configured, auto-detects QuickLook / qlite (QuickLook pipe protocol).
const QL_PIPE_PREFIX = 'QuickLook.App.Pipe.';
const QL_TOGGLE = 'QuickLook.App.PipeMessages.Toggle|{file}';
const QL_SWITCH = 'QuickLook.App.PipeMessages.Switch|{file}';
const AUTO_MISS_TTL = 60 * 1000;

let cachedSid = '';
let sidTried = false;
let autoCache = null; // { at, status, cmd, sw, source }
let lastSettingSig = '';

function cleanPipeLine(s) {
  return String(s ?? '').replace(/[\r\n\0]/g, '') + '\r\n';
}

function expandTemplate(tpl, vars) {
  return String(tpl ?? '').replace(/\{\{|\}\}|\{(file|sid)\}/g, (m, k) => {
    if (m === '{{') return '{';
    if (m === '}}') return '}';
    return vars[k] != null ? String(vars[k]) : '';
  });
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
  const hasFile = /(^|[^{])\{file\}/.test(args.replace(/\{\{/g, ''));
  if (!hasFile) args = args ? `${args} {file}` : '{file}';
  return { exe, args };
}

function parseTemplate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const sep = s.indexOf(' || ');
  const left = (sep >= 0 ? s.slice(0, sep) : s).trim();
  const fbRaw = sep >= 0 ? s.slice(sep + 4).trim() : '';
  if (!left) return null;
  if (/^pipe:/i.test(left)) {
    const body = left.slice(5).trim();
    const sp = body.search(/\s/);
    if (sp < 0) return null;
    const pipePath = body.slice(0, sp).trim();
    const msgTemplate = body.slice(sp + 1).trim();
    if (!/^\\\\\.\\pipe\\[^\\/\x00-\x1f]+$/i.test(pipePath) || !msgTemplate) return null;
    return {
      kind: 'pipe',
      pipePath,
      msgTemplate,
      fallback: fbRaw ? parseCmd(fbRaw) : null,
    };
  }
  const cmd = parseCmd(left);
  return cmd ? { kind: 'cmd', cmd } : null;
}

function formatCmdArgs(argsTpl, file, sid) {
  return String(argsTpl ?? '').replace(/\{\{|\}\}|\{(file|sid)\}/g, (m, k) => {
    if (m === '{{') return '{';
    if (m === '}}') return '}';
    if (k === 'file') return helpers.quoteArg(file);
    return sid || '';
  });
}

async function getSid() {
  if (sidTried) return cachedSid;
  sidTried = true;
  try {
    const out = await desk.run('whoami /user /fo csv /nh', { timeout: 4 });
    const m = /S-1-[0-9-]+/i.exec(String(out ?? ''));
    if (m) cachedSid = m[0];
  } catch {}
  return cachedSid;
}

async function sendPipe(pipePath, msg, timeoutMs) {
  const name = pipePath.replace(/^\\\\\.\\pipe\\/i, '');
  const res = await desk.ipc.pipe({
    name,
    text: cleanPipeLine(msg),
    messageMode: false,
    timeout: timeoutMs || 800,
    encoding: 'utf8',
  });
  // QuickLook/qlite close the pipe without writing a reply; ERROR_BROKEN_PIPE (109)
  // or ERROR_PIPE_NOT_CONNECTED (233) after a successful write means delivery succeeded.
  if (res.ok) return { found: true, sent: true, error: 0 };
  if (res.found && (res.error === 109 || res.error === 233)) return { found: true, sent: true, error: 0 };
  return { found: !!res.found, sent: false, error: res.error || 0 };
}

async function detectAuto() {
  const live = await desk.ipc.listPipes(QL_PIPE_PREFIX);
  if (Array.isArray(live) && live.length > 0) {
    return {
      status: 'ok',
      source: 'pipe',
      cmd: `pipe:\\\\.\\pipe\\${live[0]} ${QL_TOGGLE}`,
      sw: QL_SWITCH,
    };
  }
  if (autoCache && Date.now() - autoCache.at < AUTO_MISS_TTL) return autoCache;

  const ps = [
    "$res = @{ ql = ''; qlite = ''; ql_apps = $false };",
    "$qp = Get-Process 'QuickLook' -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path;",
    "if (-not $qp) { foreach ($r in 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\QuickLook','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\QuickLook','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\QuickLook') { $d = (Get-ItemProperty $r -ErrorAction SilentlyContinue).InstallLocation; if ($d) { $c = Join-Path $d 'QuickLook.exe'; if (Test-Path -LiteralPath $c) { $qp = $c; break } } } };",
    "if (-not $qp) { foreach ($f in (Join-Path $env:LOCALAPPDATA 'Programs\\QuickLook\\QuickLook.exe'),'C:\\Program Files\\QuickLook\\QuickLook.exe','C:\\Program Files (x86)\\QuickLook\\QuickLook.exe',(Join-Path $env:USERPROFILE 'scoop\\apps\\quicklook\\current\\QuickLook.exe')) { if (Test-Path -LiteralPath $f) { $qp = $f; break } } };",
    "if ($qp) { $res.ql = $qp };",
    "$lt = Get-Process 'qlite' -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path;",
    "if (-not $lt) { $ak = Get-Process 'arke' -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path; if ($ak) { $c = Join-Path (Split-Path $ak -Parent) 'qlite\\qlite.exe'; if (Test-Path -LiteralPath $c) { $lt = $c } } };",
    "if (-not $lt) { foreach ($f in (Join-Path $env:LOCALAPPDATA 'Programs\\qlite\\qlite.exe'),'C:\\Program Files\\qlite\\qlite.exe') { if (Test-Path -LiteralPath $f) { $lt = $f; break } } };",
    "if ($lt) { $res.qlite = $lt; $cfg = Join-Path $env:APPDATA 'qlite\\settings.toml'; if (-not (Test-Path -LiteralPath $cfg)) { $cfg = Join-Path (Split-Path $lt -Parent) 'settings.toml' }; if (Test-Path -LiteralPath $cfg) { $t = Get-Content -LiteralPath $cfg -Raw -ErrorAction SilentlyContinue; if ($t -match '(?m)^\\s*quicklook_apps\\s*=\\s*true\\b') { $res.ql_apps = $true } } };",
    "$res | ConvertTo-Json -Compress",
  ].join(' ');
  let info = null;
  try {
    const out = (await desk.run(`powershell.exe -NoProfile -Command "${ps}"`, { timeout: 6 })).trim();
    if (out) info = JSON.parse(out.split(/\r?\n/)[0]);
  } catch {}
  let res;
  if (info && info.ql) {
    res = {
      at: Date.now(),
      status: 'ok',
      source: 'quicklook',
      cmd: `pipe:\\\\.\\pipe\\${QL_PIPE_PREFIX}{sid} ${QL_TOGGLE} || ${helpers.quoteArg(info.ql)} {file}`,
      sw: QL_SWITCH,
    };
  } else if (info && info.qlite && info.ql_apps) {
    res = {
      at: Date.now(),
      status: 'ok',
      source: 'qlite',
      cmd: `pipe:\\\\.\\pipe\\${QL_PIPE_PREFIX}{sid} ${QL_TOGGLE} || ${helpers.quoteArg(info.qlite)} {file}`,
      sw: QL_SWITCH,
    };
  } else if (info && info.qlite) {
    res = { at: Date.now(), status: 'qlite_pipe_off', source: 'qlite', cmd: '', sw: '' };
  } else {
    res = { at: Date.now(), status: 'not_found', source: '', cmd: '', sw: '' };
  }
  autoCache = res;
  return res;
}

function invalidateIfChanged() {
  const sig = `${desk.settings.preview_on !== '0'}|${String(desk.settings.preview_cmd ?? '').trim()}|${String(desk.settings.preview_switch ?? '').trim()}`;
  if (sig !== lastSettingSig) {
    lastSettingSig = sig;
    autoCache = null;
  }
}

async function resolveConfig() {
  invalidateIfChanged();
  if (desk.settings.preview_on === '0') return { status: 'disabled', tpl: null, swTpl: '' };
  const custom = String(desk.settings.preview_cmd ?? '').trim();
  const customSw = String(desk.settings.preview_switch ?? '').trim();
  if (custom) {
    const tpl = parseTemplate(custom);
    if (!tpl) return { status: 'bad_syntax', tpl: null, swTpl: '' };
    return { status: 'ok', tpl, swTpl: customSw };
  }
  const auto = await detectAuto();
  if (auto.status !== 'ok') return { status: auto.status, tpl: null, swTpl: '' };
  return { status: 'ok', tpl: parseTemplate(auto.cmd), swTpl: customSw || auto.sw };
}

const previewer = {
  enabled() {
    return desk.settings.preview_on !== '0';
  },
  resetCache() {
    autoCache = null;
  },
  async toggle(filePath) {
    if (!helpers.isLocalPath(filePath)) return { ok: false, error: 'bad_path' };
    const cfg = await resolveConfig();
    if (cfg.status !== 'ok' || !cfg.tpl) return { ok: false, error: cfg.status };
    const needsSid = (cfg.tpl.pipePath && cfg.tpl.pipePath.includes('{sid}'))
      || (cfg.tpl.msgTemplate && cfg.tpl.msgTemplate.includes('{sid}'))
      || (cfg.tpl.cmd && cfg.tpl.cmd.args.includes('{sid}'))
      || (cfg.tpl.fallback && cfg.tpl.fallback.args.includes('{sid}'));
    const sid = needsSid ? await getSid() : '';
    if (needsSid && !sid) return { ok: false, error: 'no_sid' };

    if (cfg.tpl.kind === 'pipe') {
      const pipe = expandTemplate(cfg.tpl.pipePath, { sid });
      const msg = expandTemplate(cfg.tpl.msgTemplate, { file: filePath, sid });
      const res = await sendPipe(pipe, msg, 900);
      if (res.sent) return { ok: true, canSwitch: !!cfg.swTpl };
      if (res.found && res.error === 5) return { ok: false, error: 'uipi' };
      if (!res.found && cfg.tpl.fallback) {
        desk.open(cfg.tpl.fallback.exe, formatCmdArgs(cfg.tpl.fallback.args, filePath, sid));
        return { ok: true, canSwitch: !!cfg.swTpl };
      }
      return { ok: false, error: res.found ? 'pipe_error' : 'not_running', code: res.error };
    }
    desk.open(cfg.tpl.cmd.exe, formatCmdArgs(cfg.tpl.cmd.args, filePath, sid));
    return { ok: true, canSwitch: false };
  },
  async switchTo(filePath) {
    if (!helpers.isLocalPath(filePath)) return { ok: false };
    const cfg = await resolveConfig();
    if (cfg.status !== 'ok' || !cfg.tpl || cfg.tpl.kind !== 'pipe' || !cfg.swTpl) return { ok: false };
    const needsSid = cfg.tpl.pipePath.includes('{sid}') || cfg.swTpl.includes('{sid}');
    const sid = needsSid ? await getSid() : '';
    if (needsSid && !sid) return { ok: false };
    const pipe = expandTemplate(cfg.tpl.pipePath, { sid });
    const msg = expandTemplate(cfg.swTpl, { file: filePath, sid });
    const res = await sendPipe(pipe, msg, 400);
    return { ok: res.sent };
  },
};
