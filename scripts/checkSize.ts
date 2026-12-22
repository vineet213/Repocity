import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * Gzipped bytes of all scripts and styles. The 3D scene is a separate chunk, but every visitor
 * downloads it straight away, so it counts. Set to 374,771, the size when the budget was introduced, plus 10%.
 */
const BUDGET = 412_248;

const folder = join(import.meta.dirname, '../dist/assets');
const files = readdirSync(folder).filter((name) => /\.(?:js|css)$/.test(name));
if (files.length === 0) throw new Error('dist/assets has no scripts. Run "npm run build" first.');

let total = 0;
for (const name of files) {
  const size = gzipSync(readFileSync(join(folder, name))).length;
  total += size;
  console.log(`${String(size).padStart(8)}  ${name}`);
}
console.log(`${String(total).padStart(8)}  total, budget ${BUDGET}`);
if (total > BUDGET) {
  console.error(`First load is ${total - BUDGET} bytes over budget.`);
  process.exitCode = 1;
}
