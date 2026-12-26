// 旧清单导入新目录的核对报告。只读，不改仓库里的文件
//   node tools/import-legacy.mjs --index index.txt --dry-run [--out 目录]    --out 时把安装包和条目写到那里
import fs from 'node:fs';
import path from 'node:path';
import { args } from './lib/util.mjs';
import { load, parse, verify, fromGit } from './lib/legacy.mjs';

const root = path.resolve(import.meta.dirname, '..');
const a = args(process.argv.slice(2), { index: 1, 'dry-run': 0, out: 1 }), text = fs.readFileSync(path.resolve(a.index ?? path.join(root, 'index.txt')), 'utf8');
try {
  const x = parse(text), { n, bad } = verify(x, fromGit(root));
  console.log(`提交 ${x.ref}\n${x.list.length} 个插件，${n} 个文件，${bad.length} 个不符`);
  if (bad.length) throw new Error(bad.join('\n'));
  const { plugins, blobs } = load(text, fromGit(root)), v = Object.entries(plugins);
  const files = v.reduce((s, [, p]) => s + p.release.files.length, 0);
  console.log(`安装包 ${v.length} 个，内含 ${files} 个文件；没写版本的 ${v.filter(([, p]) => !p.release.version).length} 个；能运行外部程序的 ${v.filter(([, p]) => p.release.permissions.includes('run') || p.release.capabilities.some(c => c === 'run' || c === 'external-open')).length} 个`);
  for (const [id, { release: r }] of v) console.log([id.padEnd(16), (r.version ?? '—').padEnd(8), `api ${r.api}`, `${r.files.length} 个文件`.padEnd(8), `${r.package.size} 字节`.padEnd(14), [...r.permissions, ...r.capabilities].join(' ')].join('  '));
  if (a.out) {
    for (const [k, b] of blobs) { const f = path.join(a.out, k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); }
    fs.writeFileSync(path.join(a.out, 'legacy.json'), JSON.stringify(plugins, null, 1));
  }
  console.log('✓ 可以导入');
} catch (e) { console.error('✗ ' + e.message); process.exitCode = 1; }
