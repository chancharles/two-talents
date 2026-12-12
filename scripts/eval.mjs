import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildSync } from 'esbuild';

const entry = path.resolve(process.cwd(), 'scripts/evaluate-model.ts');
const tmpOut = path.join(os.tmpdir(), `lagom-retire-eval-${process.pid}.mjs`);

try {
  buildSync({
    entryPoints: [entry],
    outfile: tmpOut,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    logLevel: 'silent',
  });

  execFileSync(process.execPath, [tmpOut, ...process.argv.slice(2)], {
    stdio: 'inherit',
  });
} finally {
  if (fs.existsSync(tmpOut)) {
    fs.unlinkSync(tmpOut);
  }
}
