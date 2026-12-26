// 仓库里现有的登记、批准、模板本身都要合规
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { repoFiles, check } from '../tools/catalog.mjs';
import { inspect } from '../tools/lib/plugin.mjs';
import { validate } from '../tools/lib/util.mjs';

const root = path.resolve(import.meta.dirname, '..'), schema = n => JSON.parse(fs.readFileSync(path.join(root, 'schemas', n + '.json'), 'utf8'));
test('登记、撤销、批准的写法', () => {
  const r = repoFiles();
  check(r);
  for (const { file, r: x } of r.regs) assert.deepEqual(validate(schema('registry'), x), [], file);
  for (const [k, a] of Object.entries(r.approvals)) assert.deepEqual(validate(schema('approval'), a), [], k);
  const k = JSON.parse(fs.readFileSync(path.join(root, 'policy/keys.json'), 'utf8'));
  for (const [n, h] of Object.entries(k.keys)) assert.ok(!n.startsWith('test') && /^[0-9a-f]{64}$/.test(h));
});
test('登记写错时说得出原因', () => {
  const r = repoFiles(), ok = { id: 'a1', repo: 'a/b', repositoryId: 1, ownerId: 1, channel: 'stable', category: '生活', license: 'MIT', status: 'active' };
  const no = (x, m, file = `${x.id}.json`) => assert.throws(() => check({ ...r, regs: [{ file, r: x }] }), m);
  check({ ...r, regs: [{ file: 'a1.json', r: ok }] });
  no({ ...ok, id: 'island' }, /保留/); no({ ...ok, id: 'nul' }, /保留/); no({ ...ok, id: 'weather' }, /takeover/); no(ok, /文件名/, 'x.json');
  for (const repo of ['https://github.com/a/b', 'a/b?x', '../b', 'a/..', 'a%2fb/c', 'a/b/c']) no({ ...ok, repo }, /repo/);
  no({ ...ok, more: 1 }, /不认识/); no({ ...ok, status: 'on' }, /status/);
  assert.throws(() => check({ ...r, regs: [ok, { ...ok, id: 'a2', repo: 'A/B' }].map(x => ({ file: `${x.id}.json`, r: x })) }), /只收一个/);
});
test('模板复制到别处就能用，打出来的包能通过检查', t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-template-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.cpSync(path.join(root, 'template'), d, { recursive: true, filter: f => path.basename(f) !== 'dist' });
  execFileSync('node', ['tools/package.mjs', 'v1.0.0'], { cwd: d });
  assert.deepEqual(inspect('sample-weather', '1.0.0', fs.readFileSync(path.join(d, 'dist/sample-weather-1.0.0.zip'))).errs, []);
  assert.throws(() => execFileSync('node', ['tools/package.mjs', 'v1.0.1'], { cwd: d, stdio: 'pipe' }));
});
