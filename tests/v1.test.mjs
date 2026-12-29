// 旧商店：已发布的 DeskGlaze 一直要用
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { gate, extra } from '../tools/check-v1.mjs';
import { parse, load } from '../tools/lib/legacy.mjs';
import { repoFiles } from '../tools/catalog.mjs';
import { Branch } from '../tools/lib/github.mjs';

const { index, read } = repoFiles(), later = index.replace(/^time=(\d+)$/m, (_, t) => `time=${+t + 1}`);
test('现在的清单：每个文件都与它记的提交一致', () => { assert.deepEqual(gate(index, null, read), []); assert.deepEqual(gate(later, index, read), []); });
test('坏的候选清单都拦下', () => {
  const no = (t, m, was = null) => assert.match(gate(t, was, read).join('\n'), m);
  no(index, /time/, index);
  no(later.replace(/^ref=.+$/m, 'ref=' + '0'.repeat(40)), /本地没有/);
  no(later.replace(/(\[todo\][^[]*file=plugin\.ini\|)[0-9a-f]{4}/, '$10000'), /与清单不符/);
  no(later.replace(/(\[todo\][^[]*file=)plugin\.ini/, '$1../plugin.ini'), /不合规/);
  no(later.replace(/(\[todo\][^[]*file=plugin\.ini\|\w+\|)\d+/, '$11048577'), /不合规/);
  no(later.replace(/^top=.+$/m, 'top=nope'), /不在清单里/);
  no(later.replace(/^top=.+\n/m, ''), /推荐/, index);
  no(later.replace(/\n\[todo\][^[]*/, '\n'), /todo 不见了/, index);
  no(later.replaceAll('\n', '\r\n'), /LF/);
  no('<html>404</html>', /不合规/); no('', /不合规/);
});
test('有大文件的插件：不进旧清单，新目录里有', () => {
  const big = later.replace(/(\[todo\][^[]*file=plugin\.ini\|\w+\|)\d+/, '$12000000');
  assert.throws(() => parse(big), /不合规/);
  assert.equal(parse(big, 20 << 20).list.length, parse(index).list.length);
  // 同一个插件不能两边都有；内容照样要与提交一致
  const one = index.slice(0, index.search(/^\[/m)).replace(/^top=.+\n/m, '') + index.match(/^\[todo\][^[]*/m)[0];
  assert.match(extra(one, index, read).join(), /todo 同时在/);
  assert.deepEqual(extra(one, index.replace(/\n\[todo\][^[]*/, '\n'), read), []);
  assert.match(extra(one.replace(/^ref=.+$/m, 'ref=' + '0'.repeat(40)), index.replace(/\n\[todo\][^[]*/, '\n'), read).join(), /本地没有/);
});
test('导入：一个不少，运行时用的图片也在包里', () => {
  const x = parse(index), { plugins } = load(index, read);
  assert.deepEqual(Object.keys(plugins), x.list.map(e => e.id));
  const f = plugins.capybara.release.files.map(f => f.name);
  assert.ok(f.includes('capy0.png') && !f.includes('icon.png'));
  // 已发布的旧岛没有版本，API 10 声明式提供者有明确版本。以所引用的清单为准。
  for (const entry of x.list) {
    assert.equal(plugins[entry.id].release.version, entry.v.version ?? null, entry.id);
    assert.equal(plugins[entry.id].release.api, Number(entry.v.api ?? 0), entry.id);
  }
});
test('dist-v1 分支：真的 Git，抢先提交时推不上去，历史都在', async t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-branch-')), git = (...a) => execFileSync('git', a, { stdio: 'pipe' }).toString().trim();
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const bare = path.join(d, 'o.git'); git('init', '-q', '--bare', bare);
  const mk = n => { const p = path.join(d, n); git('init', '-q', p); git('-C', p, 'remote', 'add', 'origin', bare); return new Branch({ dir: p }); };
  const a = mk('a'), b = mk('b');
  assert.equal(await a.load(), null);
  await a.save({ 'x.json': Buffer.from('1') }, '一');
  assert.equal(String((await b.load())['x.json']), '1');
  await a.save({ 'x.json': Buffer.from('2') }, '二');
  await assert.rejects(b.save({ 'x.json': Buffer.from('3') }, '三'));
  assert.equal(String((await b.load())['x.json']), '2');
  assert.equal(git('-C', bare, 'rev-list', '--count', 'dist-v1'), '2');
  await assert.rejects(new Branch({ dir: path.join(d, 'a'), remote: path.join(d, 'none') }).load());
});
