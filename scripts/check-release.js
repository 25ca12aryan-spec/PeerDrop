import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function sensitivePath(path) {
  const p = path.replaceAll('\\', '/');
  if (p === '.env.example') return false;
  return /(^|\/)(\.certs|certs|secrets|node_modules|test-results|playwright-report)(\/|$)/i.test(p) ||
    /(^|\/)\.env(?!\.example$)(\.|$)/i.test(p) ||
    /\.(pem|key|crt|cer|csr|pfx|p12|jks|keystore|srl|env)(\.|$)/i.test(p) ||
    /(^|\/)(\.npmrc|credentials[^/]*\.json)$/i.test(p);
}
export function sensitiveContent(content) {
  return /-----BEGIN (?:[A-Z0-9 ]*PRIVATE KEY|CERTIFICATE)-----/.test(content) ||
    /^[ \t]*TURN_SHARED_SECRET[ \t]*=[ \t]*\S+/m.test(content);
}
export function checkRelease() {
  let files;
  try { files = execFileSync('git', ['ls-files', '--cached', '-z'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\0').filter(Boolean); }
  catch { throw new Error('Initialize Git and stage the intended source files first; no upload was attempted. See RENDER-DEPLOY.md.'); }
  if (!files.length) throw new Error('No staged/tracked source files to check. Stage source first.');
  const problems = [];
  for (const file of files) {
    if (sensitivePath(file)) { problems.push(file); continue; }
    const content = execFileSync('git', ['show', `:${file}`], { maxBuffer: 16 * 1024 * 1024 }).toString('utf8');
    if (sensitiveContent(content)) problems.push(file);
  }
  if (problems.length) throw new Error(`Sensitive files/content detected in the Git index. Unstage and review:\n${problems.join('\n')}`);
  console.log(`Release check passed for ${files.length} indexed files. Also review git diff --cached; pattern checks cannot detect every secret.`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { checkRelease(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
