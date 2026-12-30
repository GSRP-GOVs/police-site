// Юнит-тесты поискового движка (чистые функции из app.js)
import fs from 'fs';
import vm from 'vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
function extractFn(name) {
  const re = new RegExp('^function\\s+' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('function not found: ' + name);
  let i = src.indexOf('{', m.index), depth = 0, inS = null, esc = false;
  for (; i < src.length; i++) {
    const c = src[i];
    if (inS) { if (esc) { esc = false; continue; } if (c === '\\') { esc = true; continue; } if (c === inS) inS = null; continue; }
    if (c === '"' || c === "'" || c === '`') { inS = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return src.slice(m.index, i + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
function extractConst(name) {
  const re = new RegExp('^const\\s+' + name + '\\s*=.*$', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('const not found: ' + name);
  return m[0];
}
const ctx = { console };
vm.createContext(ctx);
vm.runInContext([
  extractConst('WORD_CHAR_RE'), extractConst('SEARCH_ENDINGS'),
  ['normSearchChar', 'normSearchStr', 'stemSearchWord', 'parseSearchQuery', 'findTokenInNorm', 'mergeRanges', 'rangesForNorm', 'findTokenRanges'].map(extractFn).join('\n')
].join('\n'), ctx);

let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); } };
const norm = s => ctx.normSearchStr(s);
const parse = q => ctx.parseSearchQuery(q);

check('нормализация: «Ещё Ёжик» → «еще ежик»', norm('Ещё Ёжик') === 'еще ежик', norm('Ещё Ёжик'));
check('нормализация сохраняет длину строки', norm('Ещё').length === 'Ещё'.length);
check('токены: «Штраф, 500!» → штраф + 500', JSON.stringify(parse('Штраф, 500!').map(t => t.text)) === JSON.stringify(['штраф', '500']), parse('Штраф, 500!').map(t => t.text));
const t500 = parse('Штраф 500');
check('500 — числовой токен, штраф — нет', t500[1].numeric === true && t500[0].numeric === false);
check('6.3 — числовой токен', parse('6.3')[0].numeric === true && parse('6.3')[0].text === '6.3');
check('стем «тайна» → «тайн»', parse('тайна')[0].stem === 'тайн', parse('тайна')[0].stem);
check('«статья 9.5» → остаётся только номер 9.5', JSON.stringify(parse('статья 9.5').map(t => t.text)) === JSON.stringify(['9.5']), parse('статья 9.5').map(t => t.text));
check('«ст. 6.2» → остаётся только 6.2', JSON.stringify(parse('ст. 6.2').map(t => t.text)) === JSON.stringify(['6.2']), parse('ст. 6.2').map(t => t.text));
check('без номера слово «статья» не выкидывается', parse('статья закона').length === 2);
check('стем «убийство» → «убийств»', parse('убийство')[0].stem === 'убийств', parse('убийство')[0].stem);
check('короткие слова не стеммируются («дело»)', parse('дело')[0].stem === null, parse('дело')[0].stem);
const r63 = ctx.rangesForNorm(norm('Статья 16.3, 6.30 и 6.3, ещё 6.3.'), parse('6.3'));
check('«6.3» не ловит 16.3 и 6.30, но находит «6.3» и «6.3.» в конце (2 шт.)', !!r63 && r63.length === 2, r63);
check('«6.3» не находит внутри «6.3.1»', ctx.rangesForNorm(norm('Статья 6.3.1 — часть'), parse('6.3')) === null);
const r12 = ctx.rangesForNorm(norm('Статьи 12.7 и 12.10; 112 и 120'), parse('12'));
check('целое «12» находит 12.7 и 12.10, но не 112/120', !!r12 && r12.length === 2, r12);
const r163 = ctx.rangesForNorm(norm('Статья 16.3 и 6.3'), parse('16.3'));
check('«16.3» находит только 16.3', !!r163 && r163.length === 1, r163);
const txtA = 'Кража, включая кражу со взломом любого запирающего устройства';
check('несколько слов: «кража взлом» найдено', !!ctx.rangesForNorm(norm(txtA), parse('кража взлом')));
check('несколько слов: «кража тайна» — нет (нужны все)', ctx.rangesForNorm(norm(txtA), parse('кража тайна')) === null);
check('«штраф 500» находит «Штраф: 500 exp»', !!ctx.rangesForNorm(norm('Наказание: Штраф: 500 exp.'), parse('штраф 500')));
check('стемминг: «тайна» находит «тайну/тайны»', !!ctx.rangesForNorm(norm('Разглашение государственной тайны'), parse('тайна')) && !!ctx.rangesForNorm(norm('раскрыть тайну'), parse('тайна')));
check('ё=е: «еще» находит «ещё» и наоборот', !!ctx.rangesForNorm(norm('и ещё раз'), parse('еще')) && !!ctx.rangesForNorm(norm('и еще раз'), parse('ещё')));
const txt = 'Раз: 6.3 — тут; ещё: 16.3';
const rr = ctx.rangesForNorm(norm(txt), parse('6.3'));
check('индексы совпадений указывают точно на «6.3» в исходном тексте', !!rr && txt.slice(rr[0][0], rr[0][1]) === '6.3', rr && txt.slice(rr[0][0], rr[0][1]));
const rp = ctx.rangesForNorm(norm(txt), parse('статья'));
check('слова без совпадений → null', rp === null);
const rmulti = ctx.rangesForNorm(norm('кража со взломом'), parse('кража взлом'));
check('несколько совпадений в строке (кража… и взломом)', !!rmulti && rmulti.length === 2, rmulti);

console.log('\nИТОГ: pass=' + pass + ' fail=' + fail);
process.exitCode = fail ? 1 : 0;
