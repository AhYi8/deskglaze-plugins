// Arke Integration API v1 adapter.
// Search runs over Arke's local single-instance message-mode named pipe (`\\.\pipe\arke.<session>.<user>`),
// because Arke intentionally does not answer `search` over WM_COPYDATA (to avoid blocking its UI thread).
// `openAll` also uses the pipe's native `search` command first, so it never needs `arke.exe` in PATH.
const ARKE_CLASS = 'ArkeWindow';
const ARKE_DW = 0x454B5241;
const TYPE_QUERY = {
  docs: 'type:document',
  images: 'type:image',
  video: 'type:video',
  audio: 'type:audio',
  apps: 'type:app',
};

function encodeFrame(fields) {
  const s = fields.join('\0') + '\0';
  const out = new Uint8Array(s.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < s.length; i++) dv.setUint16(i * 2, s.charCodeAt(i), true);
  return out;
}

function buildQuery(query, kind) {
  const q = String(query ?? '').trim();
  const typeTok = TYPE_QUERY[kind];
  if (typeTok && !/(^|\s)type:/i.test(q)) return q ? `${typeTok} ${q}` : typeTok;
  if (kind === 'file' && !/(^|\s)file:/i.test(q)) return q ? `file: ${q}` : 'file:';
  if (kind === 'folder' && !/(^|\s)folder:/i.test(q)) return q ? `folder: ${q}` : 'folder:';
  return q;
}

let cachedPipe = null;

async function candidatePipes() {
  const list = await desk.ipc.listPipes('arke.');
  if (!Array.isArray(list)) return [];
  return list.filter(n => /^arke(-p[0-9a-f]+)?\.\d+\./i.test(n));
}

async function askPipe(fields, timeout, wantBytes) {
  const data = encodeFrame(fields);
  const encoding = wantBytes ? 'bytes' : 'utf8';
  const tried = new Set();
  const attempt = async name => {
    tried.add(name);
    return desk.ipc.pipe({ name, data, messageMode: true, timeout, encoding });
  };
  let last = { found: false, ok: false, error: 2, text: '', bytes: null };
  if (cachedPipe) {
    const res = await attempt(cachedPipe);
    if (res.ok) return res;
    cachedPipe = null;
    last = res;
  }
  const names = await candidatePipes();
  for (const name of names) {
    if (tried.has(name)) continue;
    const res = await attempt(name);
    if (res.ok) {
      cachedPipe = name;
      return res;
    }
    if (!last.found || last.error === 2 || res.error !== 5) last = res;
  }
  return last;
}

function classify(res) {
  if (!res.found) return { status: 'not_running' };
  if (!res.ok && res.error === 5) return { status: 'uipi' };
  if (!res.ok || !res.text) return { status: 'unavailable', error: res.error || 0 };
  return null;
}

const exeCfg = {
  settingKey: 'arke_path',
  storageKey: 'arke_exe',
  procNames: ['arke'],
  exeName: 'arke.exe',
  displayMatch: 'Arke',
  fallbackDirs: ['%LOCALAPPDATA%\\Programs\\Arke\\arke.exe', 'C:\\Program Files\\Arke\\arke.exe'],
};

const provider = {
  id: 'arke',
  name: 'Arke',
  async search(query, limit, kind) {
    const effective = buildQuery(query, kind);
    const req = { v: 1, cmd: 'search', query: effective, limit };
    const res = await askPipe(['api', JSON.stringify(req)], 2200, false);
    const bad = classify(res);
    if (bad) return { ...bad, hits: [], more: false, total: 0, exactTotal: true };
    let data;
    try {
      data = JSON.parse(res.text);
    } catch {
      return { status: 'error', message: 'invalid_json', hits: [], more: false, total: 0, exactTotal: true };
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { status: 'error', message: 'invalid_json', hits: [], more: false, total: 0, exactTotal: true };
    }
    const errObj = data.error && data.error.code ? data.error : data.code ? data : null;
    if (errObj) {
      if (errObj.code === 'unavailable') {
        return { status: 'index_unavailable', message: errObj.message || '', hits: [], more: false, total: 0, exactTotal: true };
      }
      return { status: 'error', message: errObj.message || errObj.code, hits: [], more: false, total: 0, exactTotal: true };
    }
    const raw = Array.isArray(data.hits) ? data.hits : [];
    const hits = raw.map(h => {
      const full = String(h.path ?? '');
      const { name, dir } = helpers.splitPath(full);
      return {
        path: full,
        name,
        dir,
        isDir: !!h.is_dir,
        size: typeof h.size === 'number' && Number.isFinite(h.size) ? h.size : null,
      };
    });
    const hasTotal = typeof data.total === 'number' && Number.isFinite(data.total);
    return {
      status: 'ok',
      hits,
      more: !!data.more || !!res.truncated,
      total: hasTotal ? data.total : hits.length,
      exactTotal: hasTotal && !res.truncated,
    };
  },
  async reveal(item) {
    if (item.dir && item.name) {
      try {
        const res = await desk.ipc.copyData({
          class: ARKE_CLASS,
          dwData: ARKE_DW,
          replyDwData: ARKE_DW,
          text: JSON.stringify({ v: 1, cmd: 'open', path: item.dir, select: [item.name] }),
          timeout: 800,
        });
        if (res.replied) {
          const data = JSON.parse(res.text || '{}');
          if (data && data.ok) return;
        }
      } catch {}
    }
    helpers.revealExplorer(item.path);
  },
  async openAll(query, kind) {
    const effective = buildQuery(query, kind);
    try {
      const res = await askPipe(['search', effective], 2000, true);
      if (res.ok && res.bytes && res.bytes.length >= 1 && res.bytes[0] === 1) return { ok: true };
    } catch {}
    const exe = await helpers.resolveExe(exeCfg);
    if (!exe) return { ok: false, error: 'exe_not_found' };
    const clean = effective.replace(/[\r\n\0]/g, '').trim();
    desk.open(exe, clean ? `--search ${helpers.quoteArg(clean)}` : '');
    return { ok: true };
  },
  async start() {
    const exe = await helpers.resolveExe(exeCfg);
    if (!exe) return { ok: false, error: 'exe_not_found' };
    desk.open(exe, '');
    return { ok: true };
  },
};
