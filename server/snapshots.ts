import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './db';

const AUTO = /^finances-[a-z0-9-]+-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)\.db$/;
const LIMIT = 20;

export function snapshots(db: Db, directory: string) {
  function listBackups() {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.db'))
      .map(({ name: file }) => {
        const st = fs.statSync(path.join(directory, file));
        return { file, mtime: st.mtime.toISOString(), size: st.size };
      })
      .sort((a, b) => b.mtime.localeCompare(a.mtime));
  }

  function snapshot(label: string) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = `finances-${slug || 'manual'}-${stamp}.db`;
    const dest = path.join(directory, file);
    db.backup(dest);

    // Keep this snapshot even if the system clock moved backwards. Never
    // prune other databases, links or user-named archives in this directory.
    const older = listBackups()
      .filter(b => b.file !== file && AUTO.test(b.file))
      .sort((a, b) => AUTO.exec(b.file)![1].localeCompare(AUTO.exec(a.file)![1]));
    for (const old of older.slice(LIMIT - 1)) {
      try { fs.unlinkSync(path.join(directory, old.file)); }
      catch { console.warn('Could not prune an old snapshot.'); }
    }
    return dest;
  }

  return { listBackups, snapshot };
}
