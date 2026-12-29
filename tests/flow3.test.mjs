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

test('旧清单少了插件时不发布；写明下架的可以', async () => {
  const s = await listed(), i = s.repo.index.indexOf('[weather]'), j = s.repo.index.indexOf('\n[', i);
  s.repo.index = s.repo.index.slice(0, i) + s.repo.index.slice(j + 1);
  await assert.rejects(s.round(), /weather 不见了/);
  s.repo.removed = ['weather'];
  assert.equal((await s.round()).plugin('weather'), undefined);
});
test('旧插件没改内容时，清单换了提交号也不算更新', async () => {
  const s = await listed(), a = (await s.round()).plugin('weather').releases[0], ref = s.repo.index.match(/^ref=(.+)$/m)[1], read = s.repo.read, to = 'f'.repeat(40);
  s.repo.index = s.repo.index.replace(ref, to); s.repo.read = (r, p) => read(r === to ? ref : r, p);
  const r = await s.round();
  assert.deepEqual(r.plugin('weather').releases[0], a); assert.equal(r.res.doc, null);
});
test('转交旧插件：新旧两个来源都留着', async () => {
  const s = stage(files), reg = s.repo.regs[0]; reg.file = 'weather.json'; reg.r.id = 'weather';
  s.w.release(REPO, 'v2.0.0', { ...author('weather', '2.0.0', { api: '5' }), 'icon.png': png(256, 256) });
  await assert.rejects(s.round(), /takeover/);
  reg.r.takeover = true;
  const r = await s.round(), o = r.of('weather'); s.repo.approvals['weather/2.0.0'] = { ...o.approve, reviewedBy: 'perfree' };
  const p = (await s.round()).plugin('weather');
  assert.deepEqual(p.releases.map(x => x.source.type), ['github-release', 'legacy']); assert.equal(p.author, 'sample-author');
  reg.r.status = 'legacy';
  const fallback = (await s.round()).plugin('weather');
  assert.deepEqual(fallback.releases.map(x => x.source.type), ['legacy']);
  reg.r.status = 'active';
  assert.deepEqual((await s.round()).plugin('weather').releases, p.releases);
});
test('一千个作者：没有变化时不下载、不上传', async () => {
  const s = await listed(), n = 1000;
  for (let i = 0; i < n; i++) {
    const id = `p${i}`, repo = `a/r${i}`; s.w.repo(repo, 1000 + i, 5);
    s.repo.regs.push({ file: `${id}.json`, r: { ...s.repo.regs[0].r, id, repo, repositoryId: 1000 + i, ownerId: 5 } });
  }
  s.w.left = 5000; let r = await s.round();
  assert.equal(r.got.report.length, n + 1); assert.equal(r.got.report.filter(x => x.what === 'fail').length, n);
  s.w.left = 50; r = await s.round();
  assert.ok(r.got.cursor && r.got.report.some(x => x.what === 'later'), '额度不够时记下位置');
});
test('清单可以被验签，状态里没有私钥和临时地址', async () => {
  const s = await listed();
  assert.equal(open('store', s.keys, s.branch.files[IX].toString(), s.now).late, false);
  assert.doesNotMatch(s.branch.files['state.json'].toString(), /PRIVATE|sig=|upload\.example|cnb-token/);
});
