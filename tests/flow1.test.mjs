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

test('首发要审核，普通更新自动收录，没有变化就什么都不传', async () => {
  const s = stage(files); s.ship('1.0.0');
  let r = await s.round();
  assert.deepEqual([r.of(ID).what, r.of(ID).why, r.plugin(ID), r.res.doc.plugins.length], ['hold', ['第一次收录'], undefined, `${files.index}\n${files.more ?? ''}`.match(/^\[/gm).length]);
  s.approve(r.of(ID)); r = await s.round();
  assert.equal(top(r), '1.0.0');
  s.ship('1.1.0'); r = await s.round();
  assert.deepEqual([r.of(ID).what, top(r)], ['new', '1.1.0']);
  // 两个入口是同一份文件，镜像的包与作者发布的一字不差
  assert.ok(cnbFile(s).equals(s.branch.files[IX]));
  assert.equal(sha(cnbFile(s, `p-${ID}-v1.1.0`, `${ID}-1.1.0.zip`)), r.plugin(ID).releases[0].package.sha256);
  const n = [s.w.count('asset-upload-url'), s.branch.saves, s.w.count('/releases/download/v1')];
  r = await s.round();
  assert.deepEqual([r.of(ID).what, r.res.doc, s.w.count('asset-upload-url'), s.branch.saves, s.w.count('/releases/download/v1')], ['same', null, ...n]);
});
test('加权限、改入口、运行程序都要审核，期间保留旧版', async () => {
  for (const [more, extra, why] of [[{ permissions: 'net' }, {}, /新增权限 net/], [{ js: 'b.js' }, { 'b.js': Buffer.from('1') }, /执行入口/], [{ menu: '记事本 | open=notepad.exe' }, {}, /外部程序/], [{ control: 'tile' }, {}, /新增能力 control/]]) {
    const s = await listed(); s.ship('1.1.0', more, extra);
    let r = await s.round();
    assert.match(r.of(ID).why.join(), why); assert.equal(top(r), '1.0.0');
    s.approve(r.of(ID)); r = await s.round();
    assert.equal(top(r), '1.1.0');
  }
});
test('批准只对那一个包有效', async () => {
  const s = stage(files); s.ship('1.0.0');
  s.approve((await s.round()).of(ID));
  s.ship('1.0.0', { desc: '换了内容' });
  assert.equal((await s.round()).of(ID).what, 'hold');
});
test('换包、移动标签、转让、降版本、预发布都不推进', async () => {
  const s = await listed();
  s.ship('1.0.0', { desc: '偷偷换掉' }); let r = await s.round();
  assert.match(r.of(ID).why.join(), /换过/); assert.equal(top(r), '1.0.0');
  s.ship('0.9.0'); r = await s.round();
  assert.equal(r.of(ID).what, 'older');
  s.w.release(REPO, 'v2.0.0-rc.1', author(ID, '2.0.0')); r = await s.round();
  assert.match(r.of(ID).why.join(), /标签/);
  s.w.repos[REPO].owner = 9; s.ship('1.1.0'); r = await s.round();
  assert.match(r.of(ID).why.join(), /转让/); assert.equal(top(r), '1.0.0');
});
test('作者的包不合规：说明原因，旧版照常', async () => {
  const s = await listed();
  s.ship('1.1.0', {}, { 'x.exe': Buffer.from('MZ') });
  const r = await s.round();
  assert.match(r.of(ID).why.join(), /x\.exe/); assert.equal(top(r), '1.0.0');
});
test('作者仓库连不上只影响它自己', async () => {
  const s = await listed(); s.w.fail(`/repos/${REPO}`, 500);
  const r = await s.round();
  assert.equal(r.of(ID).what, 'fail'); assert.equal(top(r), '1.0.0');
});
