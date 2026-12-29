import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { sha, ver, cmp, validate, quiet, args } from '../tools/lib/util.mjs';
import { seal, open, next, newKey, loadKey } from '../tools/lib/seal.mjs';
import { pack, unpack } from '../tools/lib/zip.mjs';
import { inspect, picture } from '../tools/lib/plugin.mjs';
import { pull } from '../tools/lib/net.mjs';
import { Cnb } from '../tools/lib/cnb.mjs';
import { author, png, World } from './mock.mjs';

const at = f => new URL(f, import.meta.url), V = JSON.parse(fs.readFileSync(at('vectors.json'), 'utf8')), NOW = V.now;
const keys = r => ({ [V[r].kid]: V[r].public_key_hex }), text = r => JSON.stringify({ kid: V[r].kid, payload: Buffer.from(JSON.stringify(V[r].payload)).toString('base64'), signature: V[r].signature });

test('文档里的签名样本：两种角色都能验过，改一处就不行', () => {
  for (const r of ['app', 'store']) {
    assert.equal(open(r, keys(r), text(r), NOW).sha, V[r].payload_sha256);
    const o = JSON.parse(text(r)), other = r === 'app' ? 'store' : 'app', b = Buffer.from(o.payload, 'base64');
    b[40] ^= 1;
    for (const bad of [{ ...o, payload: b.toString('base64') }, { ...o, kid: 'x' }, { ...o, kid: V[other].kid }, { ...o, more: '1' }, { ...o, signature: o.signature.replace(/=+$/, '') }]) assert.throws(() => open(r, keys(r), JSON.stringify(bad), NOW));
    assert.throws(() => open(other, keys(r), text(r), NOW), /签名|种类/);
    assert.throws(() => open(r, { [V[r].kid]: V[other].public_key_hex }, text(r), NOW), /签名/);
    assert.equal(open(r, keys(r), text(r), V[r].payload.expiresAt).late, true);
    assert.throws(() => open(r, keys(r), text(r), V[r].payload.issuedAt - 601), /未来/);
  }
});
test('样本符合 schema', () => {
  for (const [r, f] of [['app', 'app-v1'], ['store', 'index-v2']]) {
    const s = JSON.parse(fs.readFileSync(at(`../schemas/${f}.json`), 'utf8'));
    assert.deepEqual(validate(s, V[r].payload), []);
    assert.notDeepEqual(validate(s, { ...V[r].payload, serial: 1.5 }), []);
    assert.notDeepEqual(validate(s, { ...V[r].payload, x: 1 }), []);
  }
});
test('签发：内容没变就不签，快过期才续', () => {
  const k = newKey(), key = loadKey(k.b64), a = next('store', null, { plugins: [1] }, NOW, 1);
  assert.equal(open('store', { t: k.hex }, seal('store', 't', a, key), NOW).doc.serial, 1);
  assert.equal(next('store', a, { plugins: [1] }, NOW + 6 * 86400, 2), null);
  assert.equal(next('store', a, { plugins: [1] }, NOW + 7 * 86400, 2).serial, 2);
  assert.equal(next('store', a, { plugins: [2] }, NOW, 2).serial, 2);
  assert.throws(() => open('store', { t: k.hex }, seal('store', 't', { ...a, expiresAt: a.issuedAt + 15 * 86400 }, key), NOW), /有效期/);
  assert.throws(() => open('store', { t: k.hex }, seal('store', 't', { ...a, serial: 2 ** 53 }, key), NOW));
});
test('版本号按数值比', () => {
  assert.ok(cmp('0.10.0', '0.9.9') > 0 && cmp('1.0.0', '1.0.0') === 0);
  for (const s of ['01.0.0', '1.0', '1.0.0-rc', 'v1.0.0', '1.0.1234567', '', null]) assert.equal(ver(s), null);
});
test('外来文字不会变成 Markdown 或命令', () => {
  assert.doesNotMatch(quiet('<img> [x](y) `a` ${{ secrets.X }}\n# t'), /[<>`[\]#$\n]/);
  assert.throws(() => args(['--nope'], { a: 0 }), /不认识/);
});

const L = { total: 1000, each: 600, most: 3 }, f = (name, s = 'x') => ({ name, data: Buffer.from(s) });
test('压缩包：同样的内容一字不差，能读回', () => {
  const z = pack([f('b'), f('a', '你好')]);
  assert.equal(sha(z), sha(pack([f('a', '你好'), f('b')])));
  assert.deepEqual(unpack(z, L).map(x => [x.name, x.data.toString()]), [['a', '你好'], ['b', 'x']]);
});
test('压缩包：可疑的都拒绝', () => {
  const no = (z, m) => assert.throws(() => unpack(z, L), m);
  no(pack([f('a'), f('A')]), /重复/); no(pack([f('a', 'x'.repeat(700))]), /太大/); no(pack([f('a'), f('b'), f('c'), f('d')]), /最多/);
  no(pack([f('a', 'x'.repeat(600)), f('b', 'x'.repeat(600))]), /太大/); no(Buffer.from('<html>'), /目录/);
  const z = pack([f('a', 'hello')]), at = z.indexOf('PK\x01\x02', 0, 'latin1'), mod = g => { const b = Buffer.from(z); g(b); return b; };
  for (let i = 0; i < z.length; i++) no(z.subarray(0, i), /不可用/);
  no(Buffer.concat([z, Buffer.from('x')]), /目录/);
  no(mod(b => { b[at + 8] |= 1; }), /加密/); no(mod(b => { b[at + 5] = 3; b.writeUInt32LE(0xA1FF0000, at + 38); }), /普通文件/);
  no(mod(b => { b[31] ^= 1; }), /对不上/); no(mod(b => { b[30] = 98; }), /文件头/);
  // 谎报大小的压缩数据：解到上限就停
  const d = deflateRawSync(Buffer.alloc(1 << 20)), h = pack([{ name: 'a', data: d }]), c = h.indexOf('PK\x01\x02', 0, 'latin1');
  h.writeUInt16LE(8, c + 10); h.writeUInt32LE(10, c + 24);
  assert.throws(() => unpack(h, { total: 9e6, most: 3 }), /解压失败|对不上/);
});

const see = (more, files, v = '1.0.0') => inspect('sample', v, author('sample', '1.0.0', more, files)['sample-1.0.0.zip']);
test('插件：能力由清单推出来', () => {
  const m = see({ permissions: 'net, run', menu: '记事本 | open=notepad.exe', control: 'tile', look_dark: '000000,FFFFFF' });
  assert.deepEqual([m.errs, m.meta.permissions, m.meta.capabilities], [[], ['net', 'run'], ['js', 'external-open', 'control', 'theme']]);
  assert.deepEqual(see({ menu: '主页 | open=https://a.example', ui: 'row x | open=:next' }).meta.capabilities, ['js']);
  assert.deepEqual(see({ menu: 'x | open="{@p}"' }).meta.capabilities, ['js', 'external-open']);
});
test('插件：不合规的都说得出原因', () => {
  const has = (r, m) => assert.match(r.errs.join('\n'), m);
  has(see({}, {}, '1.0.1'), /不一致/); has(see({ version: '1.0' }), /三段/); has(see({ api: null }), /api=/); has(see({ permissions: 'net,root' }), /root/);
  has(see({ 'permissions.en': 'run' }), /permissions= 只能写一次/); has(see({ 'js ': 'other.js' }), /js= 只能写一次/);
  has(see({ permissions: 'layer' }), /api=5/); has(see({ permissions: 'ipc' }), /api=7/); has(see({ js: 'x.js' }), /没有这个/); has(see({ flash_net: '1' }), /灵动岛/); has(see({ name: '' }), /缺少 name/);
  for (const n of ['a/b.js', '..\\x.js', 'CON.txt', 'x.exe', 'x.zip', 'a.js.', 'a:b.js', '中.js']) assert.ok(see({}, { [n]: Buffer.from('1') }).errs.length, n);
  has(see({}, { 'plugin.ini': null }), /plugin\.ini/); has(see({}, { 'plugin.ini': Buffer.from([0xff, 0x3d]) }), /UTF-8/);
});
test('图标包：能力推得出来，压缩包里只能是图片', () => {
  const zip = pack([f('sub/Code.png'), f('微信.ico')]), go = (more, files) => see({ js: null, api: '6', ...more }, { 'main.js': null, ...files });
  const ok = go({ icons: 'a.zip', icon_app: 'Code.exe, VS Code | code.PNG', icon_sys: 'bell | b.png' }, { 'a.zip': zip, 'b.png': Buffer.from('1') });
  assert.deepEqual([ok.errs, ok.meta.capabilities], [[], ['icons']]);
  assert.deepEqual(go({ icons: '{@z}', set: 'z | 样式 | choice 甲:a.zip; 乙:b.zip' }, { 'a.zip': zip, 'b.zip': zip }).errs, []);
  const no = (r, m) => assert.match(r.errs.join('\n'), m);
  no(go({ icons: 'a.zip', api: '5' }, { 'a.zip': zip }), /api=6/); no(go({ icons: 'a.zip' }), /没有这个/); no(go({}, { 'a.zip': zip }), /不收压缩包/);
  no(go({ icons: 'a.zip' }, { 'a.zip': pack([f('x.exe')]) }), /只能放图片/); no(go({ icons: 'a.zip' }, { 'a.zip': Buffer.from('坏的') }), /不可用/);
  no(go({ icon_app: 'Code | 没有.png' }), /不存在/); no(go({ icon_app: 'Code' }), /名字 \| 图片/);
});
test('大文件不另外限制，只看总共多少', () => {
  assert.deepEqual(see({}, { 'a.png': Buffer.alloc(5 << 20) }).errs, []);
  assert.match(see({}, { 'a.png': Buffer.alloc(11 << 20), 'b.png': Buffer.alloc(11 << 20) }).errs.join(), /太大/);
});
test('商店图片', () => {
  assert.equal(picture('icon', 'icon.png', png(256, 256)), '');
  assert.ok(picture('icon', 'icon.png', png(256, 200)) && picture('preview', 'preview.png', png(300, 150)) && picture('icon', 'icon.png', Buffer.from('<html>')) && picture('icon', 'icon.png', png(256, 256, 70000)));
});

test('下载：只跟认可的主机走', async () => {
  const go = loc => pull(async () => new Response('', { status: 302, headers: { location: loc } }), 'https://cnb.cool/a', ['cnb.cool'], { pause: 1 });
  await assert.rejects(go('https://evil.example/x'), /不认可/);
  await assert.rejects(go('http://cnb.cool/x'), /https/);
  await assert.rejects(go('https://cnb.cool/a'), /跳转太多/);
});
const cnb = w => new Cnb({ repo: 'ORG/x', token: 'cnb-token', fetch: w.fetch, pause: 1 });
test('CNB：上传、跳过、不许换包、固定入口可以换', async () => {
  const w = new World(), c = cnb(w), a = Buffer.from('a'), b = Buffer.from('b');
  assert.equal(await c.put('v1', 'x.zip', a), true);
  const n = w.count('asset-upload-url');
  assert.equal(await c.put('v1', 'x.zip', a), false);
  assert.equal(w.count('asset-upload-url'), n);
  await assert.rejects(c.put('v1', 'x.zip', b), /不能换包/);
  assert.equal(await c.put('v1', 'x.zip', b, { over: true }), true);
  assert.equal(String(await c.read('v1', 'x.zip')), 'b');
  assert.equal(w.cnb['ORG/x'].v1.latest, 'false');
  // 下载和预签名上传都不带令牌
  assert.ok(w.calls.every(x => !x.auth || x.url.startsWith('https://api.cnb.cool/')));
});
test('CNB：临时故障会重试，没权限不会当成没有', async () => {
  const w = new World();
  w.fail('asset-upload-confirmation', 503, 2);
  assert.equal(await cnb(w).put('v1', 'a', Buffer.from('a')), true);
  w.fail('/tags/', 429, 1);
  assert.equal(await cnb(w).put('v1', 'b', Buffer.from('b')), true);
  await assert.rejects(new Cnb({ repo: 'ORG/x', token: 'bad', fetch: w.fetch, pause: 1 }).put('v1', 'c', Buffer.from('c')), /401/);
});
test('CNB：刚建好的发布暂时 404 会再试，一直 404 就报错', async () => {
  const w = new World();
  w.fail('asset-upload-url', 404, 2);
  assert.equal(await cnb(w).put('v1', 'a', Buffer.from('a')), true);
  w.fail('asset-upload-url', 404, 9);
  await assert.rejects(cnb(w).put('v1', 'b', Buffer.from('b')), /404/);
});
test('CNB：确认地址不对就停，令牌不会发出去', async () => {
  for (const v of ['https://evil.example/x', 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/t', 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/t/a%2f%2e%2e%2fx', 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/t/%zz', '//evil.example/a']) {
    const w = new World(); w.verify = v;
    await assert.rejects(cnb(w).put('v1', 'a', Buffer.from('a')), /确认地址/);
    assert.equal(w.count('upload.example.com'), 0);
  }
  // 出错时不写出凭据
  assert.throws(() => cnb(new World()).confirm('https://api.cnb.cool/a/asset-upload-confirmation/SECRET123', 'r1'), e => !e.message.includes('SECRET123'));
});
test('CNB：确认时只用自己的地址，别的主机和仓库都不会收到令牌', () => {
  const c = cnb(new World()), want = 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/tok/ORG/x/a%20b.zip?ttl=0';
  for (const v of ['https://evil.example/asset-upload-confirmation/tok/ORG/x/a%20b.zip?ttl=9', 'https://cnb.cool/ORG/other/-/releases/r9/asset-upload-confirmation/tok/ORG/x/a%20b.zip', '/x/asset-upload-confirmation/tok/ORG/x/a%20b.zip']) assert.equal(c.confirm(v, 'r1'), want);
});

test('API 10 provider, capabilities and declaration validation', () => {
  const provider = { api: '10', provides: 'island-host', opt_shape: '1', flash_idle: '1' };
  assert.deepEqual(see({ ...provider, js: null }, { 'main.js': null }).errs, []);
  assert.deepEqual(see({ ...provider, permissions: 'island' }).errs, []);
  assert.match(see(provider).errs.join(), /island/);
  assert.match(see({ ...provider, instance: 'two' }).errs.join(), /多实例/);
  assert.match(see({ api: '9', permissions: 'audio' }).errs.join(), /api=10/);
  assert.match(see({ api: '10', contribute: 'unknown:a' }).errs.join(), /contribute/);
  assert.match(see({ api: '10', command: 'missing-title' }).errs.join(), /command/);
  assert.ok(see({ api: '10', contribute: 'control:stats' }).meta.capabilities.includes('control'));
});
