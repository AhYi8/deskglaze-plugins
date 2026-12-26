// node tools/catalog.mjs --offline --dry-run：用真实的旧清单加一个假作者，把整个流程走一遍
import { newKey, loadKey } from '../tools/lib/seal.mjs';
import { approval } from '../tools/lib/catalog.mjs';
import { Cnb } from '../tools/lib/cnb.mjs';
import { GitHub } from '../tools/lib/github.mjs';
import { baseline, collect, publish, repoFiles, summary } from '../tools/catalog.mjs';
import { author, Memory, png, World } from './mock.mjs';

export const NOW = 1798264800, ID = 'sample-weather', REPO = 'sample-author/deskglaze-weather';
/** 一套可以反复运行的环境；round() 是一轮收集加发布 */
export function stage(files = repoFiles()) {
  const w = new World(), k = newKey(), keys = { 'test-store': k.hex }, key = loadKey(k.b64), branch = new Memory();
  w.repo(REPO, 123456789, 12345678);
  const repo = { ...files, regs: [{ file: `${ID}.json`, r: { id: ID, repo: REPO, repositoryId: 123456789, ownerId: 12345678, channel: 'stable', category: '生活', license: 'MIT', status: 'active' } }], approvals: {}, revoked: [], removed: [] };
  const s = {
    w, repo, keys, branch, now: NOW, cnb: new Cnb({ repo: 'ORG/deskglaze-plugins', token: 'cnb-token', fetch: w.fetch, pause: 1 }),
    async round(o = {}) {
      const base = await baseline(branch, keys, s.now, !branch.files), gh = new GitHub({ fetch: w.fetch, token: 'gh', pause: 1 });
      const got = o.renew ? { plugins: {}, blobs: new Map(), report: [], cursor: null } : await collect({ repo, base, gh, ...o });
      const res = await publish({ repo, base, got, branch, cnb: s.cnb, keys, kid: 'test-store', key, now: s.now, log: () => {}, ...o });
      s.now += 3600 * 3;
      return { got, res, of: id => got.report.find(r => r.id === id), plugin: id => JSON.parse(Buffer.from(JSON.parse(branch.files['index-v2.json']).payload, 'base64')).plugins.find(p => p.id === id) };
    },
    /** 按报告里给的内容批准，和维护者照着摘要做的一样 */
    approve(r) { repo.approvals[`${ID}/${r.next}`] = { ...r.approve, reviewedBy: 'perfree' }; },
    ship(v, more, files, o) { return w.release(REPO, `v${v}`, { ...author(ID, v, more, files), 'icon.png': png(256, 256) }, o); },
  };
  return s;
}

export async function demo({ id = ID, dry }) {
  const s = stage(), say = (t, r) => console.log(`\n===== ${t} =====\n${summary(r.got, r.res)}`);
  if (id !== ID && !s.repo.regs.some(x => x.r.id === id)) throw new Error(`自带的假数据里只有 ${ID}`);
  s.ship('1.0.0'); let r = await s.round(); say('首次发布，等待审核', r);
  s.approve(r.of(ID)); r = await s.round(); say('批准后收录', r);
  s.ship('1.1.0'); r = await s.round(); say('普通更新，自动收录', r);
  s.ship('1.2.0', { permissions: 'net' }); r = await s.round(); say('新增权限，等待审核', r);
  s.repo.regs[0].r.status = 'delisted'; r = await s.round(); say('下架', r);
  s.repo.regs[0].r.status = 'active'; r = await s.round(); say('恢复', r);
  const p = r.plugin(ID);
  if (p.releases[0].version !== '1.1.0') throw new Error('演示结果不对');
  console.log(`✓ 全部在内存里完成，${dry ? '没有写任何文件，' : ''}没有联网（${s.w.calls.length} 次模拟请求）`);
}
export { approval };
