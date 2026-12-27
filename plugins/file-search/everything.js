// voidtools Everything IPC v2 adapter (EVERYTHING_IPC_COPYDATA_QUERY2W = 18).
// Binary struct layout follows Everything's MIT-licensed everything_ipc.h (#pragma pack(1)).
const EV_CLASS_BASE = 'EVERYTHING_TASKBAR_NOTIFICATION';
const EV_COPYDATA_QUERY2W = 18;
const EV_REPLY_DW = 0x44474556; // "DGEV"
const EV_REQ_NAME = 0x00000001;
const EV_REQ_PATH = 0x00000002;
const EV_REQ_FULL_PATH = 0x00000004;
const EV_REQ_EXT = 0x00000008;
const EV_REQ_SIZE = 0x00000010;
const EV_ITEM_FOLDER = 0x00000001;
const SORT_MAP = {
  smart: 1, // NAME_ASCENDING (always fast without extra index)
  name: 1,
  path: 3,
  size: 6, // SIZE_DESCENDING
  type: 7, // EXTENSION_ASCENDING
};

function sanitizeInstance() {
  return String(desk.settings.ev_inst ?? '')
    .replace(/[\x00-\x1f\x7f"]/g, '')
    .trim()
    .slice(0, 200);
}

function className() {
  const inst = sanitizeInstance();
  return inst ? `${EV_CLASS_BASE}_(${inst})` : EV_CLASS_BASE;
}

function hasExplicitExt(qLow) {
  if (/(^|\s)ext:/i.test(qLow)) return true;
  // Require a non-digit before the dot or non-digit extension so version tokens like "v1.0" do not disable noise filtering.
  if (/\*\.[a-z][a-z0-9]{0,7}\b/i.test(qLow)) return true;
  return /(^|[\s"'\\/*?])[^\s"'\\/*?]+\.(?!\d+\b)[a-z0-9]{1,8}\b/i.test(qLow);
}

function buildQuery(query, kind, filterNoise) {
  const raw = String(query ?? '').trim();
  const qLow = raw.toLowerCase();
  const parts = [];
  const extSet = helpers.kindExt[kind];
  if (kind === 'file' && !/(^|\s)file:/i.test(qLow)) parts.push('file:');
  else if (kind === 'folder' && !/(^|\s)folder:/i.test(qLow)) parts.push('folder:');
  else if (extSet && !/(^|\s)ext:/i.test(qLow)) parts.push(`ext:${extSet.join(';')}`);

  if (raw) parts.push(raw.includes('|') ? `<${raw}>` : raw);

  if (filterNoise && !extSet && kind !== 'folder' && !hasExplicitExt(qLow)) {
    parts.push(`!ext:${helpers.noiseExtList}`);
  }
  if (filterNoise && !helpers.mentionsHardNoise(qLow)) {
    for (const d of helpers.hardNoiseDirs) parts.push(d.includes(' ') ? `!path:"${d}"` : `!path:${d}`);
  }
  return parts.join(' ').trim();
}

function encodeQuery(query, maxResults, sortType) {
  const len = query.length;
  const buf = new ArrayBuffer(28 + (len + 1) * 2);
  const dv = new DataView(buf);
  dv.setUint32(0, 0, true); // reply_hwnd patched by desk.ipc.copyData(replyAt: 0)
  dv.setUint32(4, EV_REPLY_DW, true); // reply_copydata_message
  dv.setUint32(8, 0, true); // search_flags
  dv.setUint32(12, 0, true); // offset
  dv.setUint32(16, maxResults, true); // max_results
  dv.setUint32(20, EV_REQ_FULL_PATH | EV_REQ_SIZE, true); // request_flags
  dv.setUint32(24, sortType || 1, true); // sort_type
  for (let i = 0; i < len; i++) dv.setUint16(28 + i * 2, query.charCodeAt(i), true);
  dv.setUint16(28 + len * 2, 0, true);
  return new Uint8Array(buf);
}

function readUtf16(bytes, offset, count) {
  const end = offset + count * 2;
  let out = '';
  const step = 4096;
  for (let p = offset; p < end; p += step * 2) {
    const n = Math.min(step, (end - p) >> 1);
    const units = new Array(n);
    for (let i = 0; i < n; i++) {
      const k = p + i * 2;
      units[i] = bytes[k] | (bytes[k + 1] << 8);
    }
    out += String.fromCharCode.apply(null, units);
  }
  return out;
}

function skipPrefixedStr(dv, pos, end) {
  if (pos + 4 > end) return -1;
  const chars = dv.getUint32(pos, true);
  const next = pos + 4 + (chars + 1) * 2;
  return next <= end ? next : -1;
}

function parseList2(bytes) {
  if (!bytes || bytes.length < 20) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = dv.getUint32(0, true);
  const count = dv.getUint32(4, true);
  const flags = dv.getUint32(12, true);
  const end = bytes.byteLength;
  const hits = [];
  for (let i = 0; i < count; i++) {
    const itemPos = 20 + i * 8;
    if (itemPos + 8 > end) break;
    const itemFlags = dv.getUint32(itemPos, true);
    let pos = dv.getUint32(itemPos + 4, true);
    if (pos < 20 || pos >= end) continue;
    const isDir = (itemFlags & EV_ITEM_FOLDER) !== 0;
    let full = '';
    if (flags & EV_REQ_NAME) { pos = skipPrefixedStr(dv, pos, end); if (pos < 0) continue; }
    if (flags & EV_REQ_PATH) { pos = skipPrefixedStr(dv, pos, end); if (pos < 0) continue; }
    if (flags & EV_REQ_FULL_PATH) {
      if (pos + 4 > end) continue;
      const chars = dv.getUint32(pos, true);
      pos += 4;
      const byteLen = (chars + 1) * 2;
      if (pos + byteLen > end) continue;
      full = readUtf16(bytes, pos, chars);
      pos += byteLen;
    }
    if (flags & EV_REQ_EXT) { pos = skipPrefixedStr(dv, pos, end); if (pos < 0) continue; }
    let size = null;
    if (flags & EV_REQ_SIZE) {
      if (pos + 8 <= end) {
        const lo = dv.getUint32(pos, true);
        const hi = dv.getUint32(pos + 4, true);
        if (!(lo === 0xFFFFFFFF && hi === 0xFFFFFFFF) && !isDir) {
          size = lo + hi * 4294967296;
        }
      }
    }
    if (!full) continue;
    const { name, dir } = helpers.splitPath(full);
    hits.push({ path: full, name, dir, isDir, size });
  }
  return { total, hits, more: total > hits.length };
}

function classify(res) {
  if (!res.found) return { status: 'not_running' };
  if (!res.sent && res.error === 5) return { status: 'uipi' };
  if (!res.sent || !res.replied) return { status: 'unavailable', error: res.error || 0 };
  return null;
}

const exeCfg = {
  settingKey: 'ev_path',
  storageKey: 'ev_exe',
  procNames: ['Everything', 'Everything64'],
  exeName: 'Everything.exe',
  displayMatch: 'Everything',
  fallbackDirs: ['C:\\Program Files\\Everything\\Everything.exe', 'C:\\Program Files (x86)\\Everything\\Everything.exe'],
};

const provider = {
  id: 'everything',
  name: 'Everything',
  async search(query, limit, kind, filterNoise, sortMode) {
    const q = buildQuery(query, kind, filterNoise);
    const data = encodeQuery(q, limit, SORT_MAP[sortMode] || 1);
    const res = await desk.ipc.copyData({
      class: className(),
      dwData: EV_COPYDATA_QUERY2W,
      data,
      replyAt: 0,
      replyDwData: EV_REPLY_DW,
      encoding: 'bytes',
      timeout: 2000,
    });
    const bad = classify(res);
    if (bad) return { ...bad, hits: [], more: false, total: 0, exactTotal: true };
    const parsed = parseList2(res.bytes);
    if (!parsed) return { status: 'error', message: 'invalid_reply', hits: [], more: false, total: 0, exactTotal: true };
    return {
      status: 'ok',
      hits: parsed.hits,
      more: parsed.more || !!res.truncated,
      total: parsed.total,
      exactTotal: !res.truncated,
    };
  },
  reveal(item) {
    helpers.revealExplorer(item.path);
  },
  async openAll(query, kind) {
    const exe = await helpers.resolveExe(exeCfg);
    if (!exe) return { ok: false, error: 'exe_not_found' };
    const inst = sanitizeInstance();
    const clean = buildQuery(query, kind, false).replace(/[\r\n\0]/g, '').trim();
    const parts = [];
    if (inst) parts.push(`-instance ${helpers.quoteArg(inst)}`);
    if (clean) parts.push(`-s ${helpers.quoteArg(clean)}`);
    desk.open(exe, parts.join(' '));
    return { ok: true };
  },
  async start() {
    const exe = await helpers.resolveExe(exeCfg);
    if (!exe) return { ok: false, error: 'exe_not_found' };
    const inst = sanitizeInstance();
    desk.open(exe, inst ? `-instance ${helpers.quoteArg(inst)}` : '');
    return { ok: true };
  },
};
