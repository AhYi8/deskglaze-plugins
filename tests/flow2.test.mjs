// 第三方插件从登记到下架，以及各种故障
import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, REPO, stage } from './demo.mjs';
import { author, png } from './mock.mjs';
import { repoFiles } from '../tools/catalog.mjs';
import { open } from '../tools/lib/seal.mjs';
import { sha } from '../tools/lib/util.mjs';

const files = repoFiles(), CH = 'channel-v1', IX = 'index-v2.json';
const cnbFile = (s, t = CH, f = IX) => s.w.cnb['ORG/deskglaze-plugins']?.[t]?.files[f];
/** 已经收录了 1.0.0 的环境 */
async function listed() { const s = stage(files); s.ship('1.0.0'); s.approve((await s.round()).of(ID)); const r = await s.round(); assert.equal(r.of(ID).what, 'new'); return s; }
const top = r => r.plugin(ID)?.releases[0].version;

test('CNB 传到一半失败：不收录新版，恢复后只补缺的', async () => {
  const s = await listed(); s.ship('1.1.0');
  s.w.fail('asset-upload-confirmation', 500, 60);
  let r = await s.round();
  assert.ok(r.res.failed.length && top(r) === '1.0.0');
  s.w.faults.length = 0;
  r = await s.round();
  assert.deepEqual([top(r), r.res.failed], ['1.1.0', []]);
});
test('固定入口没放成：下一次补上同一份，不另签', async () => {
  const s = await listed(); s.ship('1.1.0');
  const put = s.cnb.put.bind(s.cnb);
  s.cnb.put = (t, ...x) => t === CH ? Promise.reject(new Error('断了')) : put(t, ...x);
  await s.round();
  assert.ok(!cnbFile(s).equals(s.branch.files[IX]));
  s.cnb.put = put;
  const r = await s.round();
  assert.equal(r.res.doc, null); assert.ok(cnbFile(s).equals(s.branch.files[IX]));
});
test('撤销：马上从目录消失，作者离线也能发，之后不能删', async () => {
  const s = await listed(); s.ship('1.1.0'); let r = await s.round();
  const bad = r.plugin(ID).releases[0].package.sha256;
  s.w.down = ['api.github.com', 'github.com'];
  s.repo.revoked = [{ id: ID, scope: 'package', sha256: bad, reason: '测试' }]; r = await s.round();
  assert.equal(top(r), '1.0.0');
  s.repo.revoked = []; r = await s.round();
  assert.equal(r.res.state.revoked.length, 1); assert.equal(top(r), '1.0.0');
  s.repo.revoked = [{ id: ID, scope: 'all', sha256: null, reason: '测试' }]; r = await s.round();
  assert.equal(r.plugin(ID), undefined);
});
test('下架、冻结、恢复', async () => {
  const s = await listed(), reg = s.repo.regs[0].r;
  reg.status = 'frozen'; s.ship('1.1.0'); let r = await s.round();
  assert.equal(top(r), '1.0.0');
  reg.status = 'delisted'; r = await s.round(); assert.equal(r.plugin(ID), undefined);
  reg.status = 'active'; r = await s.round(); assert.equal(top(r), '1.1.0');
});
test('续签只换时间和序号', async () => {
  const s = await listed(), before = JSON.parse(Buffer.from(JSON.parse(s.branch.files[IX]).payload, 'base64'));
  s.now += 8 * 86400; s.ship('1.1.0');
  const { res } = await s.round({ renew: true });
  assert.equal(res.doc.serial, before.serial + 1); assert.deepEqual(res.doc.plugins, before.plugins);
});
test('别人抢先发布时停下，序号不倒退', async () => {
  const s = await listed(); s.ship('1.1.0');
  const save = s.branch.save.bind(s.branch); s.branch.save = f => { s.branch.saves++; return save(f); };
  const was = s.branch.files; await assert.rejects(s.round(), /抢先/); assert.equal(s.branch.files, was);
});
