// Запускает все проверки сайта подряд. Используется и локально (npm test), и в GitHub Actions.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = ['logic.test.mjs', 'search.test.mjs', 'preloader.test.mjs'];
let failed = 0;

for (const f of files) {
  console.log('\n===== ' + f + ' =====');
  const r = spawnSync(process.execPath, [path.join(dir, f)], { stdio: 'inherit' });
  if (r.status !== 0) {
    failed++;
    console.error('ПРОВАЛЕН: ' + f);
  }
}
console.log(failed ? ('\nЕСТЬ ПРОВАЛЕННЫЕ НАБОРЫ: ' + failed) : '\nВСЕ НАБОРЫ ПРОЙДЕНЫ');
process.exit(failed ? 1 : 0);
