// Static inspection only. Never import or execute a private helper.
import { readdirSync, readFileSync, lstatSync } from 'node:fs';
import { join, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

function* files(dir) {
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isFile()) yield file;
    if (entry.isDirectory() && !['node_modules', '.git', '.venv'].includes(entry.name)) yield* files(file);
  }
}

const python = [];
let scripts = 0, queries = 0, invalid = 0;
for (const root of ['data', 'output', 'design_handoff_private_ledger', 'tmp']) {
  for (const file of files(root)) {
    const ext = extname(file);
    if (ext === '.py') python.push(file);
    if (ext === '.sql') queries++;
    if (!/^\.[cm]?[jt]sx?$/.test(ext)) continue;
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    scripts++;
    if (source.parseDiagnostics.length) {
      console.error('Syntax error in', file, 'at offset', source.parseDiagnostics[0].start);
      invalid++;
    }
  }
}

if (python.length) {
  const result = spawnSync('python3', ['-I', '-c', `
import ast, json, pathlib, sys
failed = False
for path in json.load(sys.stdin):
    try:
        ast.parse(pathlib.Path(path).read_bytes())
    except SyntaxError as exc:
        print("Syntax error in", path, "at line", exc.lineno)
        failed = True
sys.exit(int(failed))
`], { input: JSON.stringify(python), stdio: ['pipe', 'inherit', 'inherit'] });
  if (result.error) throw result.error;
  if (result.status !== 0) invalid++;
}
console.log('Parsed', scripts, 'JavaScript/TypeScript and', python.length, 'Python files. Counted', queries, 'SQL files.');
if (invalid) process.exitCode = 1;
