// The index is what can be published, including files added with git add -f.
import { execFileSync } from 'node:child_process';
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const privatePath = /^(?:data|output|tmp|design_handoff_private_ledger|\.codex-attachments|coverage|dist|node_modules)\/|(?:^|\/)\.env(?:$|\.)|\.(?:db(?:$|[-.])|sqlite|pem$|key$|crt$|csv$|xlsx?$|pdf$|ofx$|qif$|jpe?g$|png$|heic$|webp$|zip$|bundle$|local\.json$)/i;
const blocked = files.filter(p => p !== 'data/.gitkeep' && p !== '.env.example' && privatePath.test(p));
if (blocked.length) {
  console.error('Remove private artifacts from the Git index. Files flagged:', blocked.length);
  process.exitCode = 1;
} else {
  console.log('Checked', files.length, 'tracked paths. No private artifact paths found.');
}
