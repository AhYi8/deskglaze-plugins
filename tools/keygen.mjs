// 生成一对签名密钥：node tools/keygen.mjs 私钥文件（放在仓库外面）
// 屏幕上只显示公钥；私钥文件的内容贴进 GitHub 的 Environment Secret，另存一份离线备份后删掉
import fs from 'node:fs';
import path from 'node:path';
import { newKey } from './lib/seal.mjs';

const f = path.resolve(process.argv[2] ?? ''), root = path.resolve(import.meta.dirname, '..');
if (!process.argv[2]) { console.error('用法：node tools/keygen.mjs 私钥文件'); process.exit(1); }
for (let d = path.dirname(f); ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, '.git')) || d === root) { console.error('✗ 私钥不要放在 Git 仓库里'); process.exit(1); } if (d === path.dirname(d)) break; }
const k = newKey();
fs.writeFileSync(f, k.b64, { flag: 'wx', mode: 0o600 });
console.log(`公钥：${k.hex}\n私钥已写到 ${f}`);
