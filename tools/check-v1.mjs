// 旧商店清单的发布门禁：已发布的 DeskGlaze 都读 main 上的 index.txt，坏了没法补救，所以推送前先在这里核对
//   node tools/check-v1.mjs [新清单] [--was 旧清单]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse, verify, fromGit } from './lib/legacy.mjs';
import { LIMIT } from './lib/plugin.mjs';

const root = path.resolve(import.meta.dirname, '..');
/** index-more.txt：文件太大、不能写进 index.txt 的插件，只有新商店读。返回问题 */
export function extra(more, text, read) {
  let x, o; try { x = parse(more, LIMIT.total); o = parse(text); } catch (e) { return [`index-more.txt：${e.message}`]; }
  return [...verify(x, read).bad, ...x.list.filter(e => o.list.some(n => n.id === e.id)).map(e => `${e.id} 同时在 index.txt 和 index-more.txt 里`)];
}
/** 返回问题；was 是线上现在的清单 */
export function gate(text, was, read, removed = []) {
  let x; try { x = parse(text); } catch (e) { return [e.message]; }
  const errs = verify(x, read).bad;
  if (was) {
    const o = parse(was);
    if (x.time <= o.time) errs.push('time 要比线上的大，否则用户会一直用旧缓存');
    for (const e of o.list) if (!x.list.some(n => n.id === e.id) && !removed.includes(e.id)) errs.push(`${e.id} 不见了。确实要下架时写进 policy/v1-removed.json`);
    if (o.top && !x.top) errs.push('推荐的插件不见了');
  }
  return errs;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const a = process.argv.slice(2), i = a.indexOf('--was'), was = i >= 0 ? fs.readFileSync(a.splice(i, 2)[1], 'utf8') : null, f = a[0] ?? path.join(root, 'index.txt');
  const errs = gate(fs.readFileSync(f, 'utf8'), was, fromGit(root), JSON.parse(fs.readFileSync(path.join(root, 'policy/v1-removed.json'), 'utf8')));
  const more = path.join(path.dirname(path.resolve(f)), 'index-more.txt');
  if (fs.existsSync(more)) errs.push(...extra(fs.readFileSync(more, 'utf8'), fs.readFileSync(f, 'utf8'), fromGit(root)));
  if (errs.length) { console.error(errs.map(e => '✗ ' + e).join('\n')); process.exit(1); }
  console.log(`✓ ${parse(fs.readFileSync(f, 'utf8')).list.length} 个插件，旧版 DeskGlaze 都能读`);
}
