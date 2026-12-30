import fs from 'fs';
import vm from 'vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
const plSrc = fs.readFileSync(path.join(ROOT, 'js', 'preloader.js'), 'utf8');
let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 200) : '')); } };

// ---- разметка ----
const cnt = (s, sub) => s.split(sub).length - 1;
check('index: новый preloader один раз', cnt(html, '<div id="preloader"') === 1);
check('index: старые классы загрузчика убраны из разметки', !html.includes('preloader-star') && !html.includes('preloader-bar') && !html.includes('preloader-ring'));
check('index: элементы чертежа на месте', ['pl-svg', 'pl-contour-outer', 'pl-contour-inner', 'pl-emblem', 'pl-logo', 'pl-sweep', 'plType', 'pl-progress', 'preloaderStatus', 'pl-slow'].every(c => html.includes(c)));
check('index: ровно 4 сегмента прогресса', cnt(html, 'class="pl-cell"') === 4);
check('index: 4 угловые пометки', ['pl-frame-tl', 'pl-frame-tr', 'pl-frame-bl', 'pl-frame-br'].every(c => html.includes(c)));
check('index: noscript-заглушка есть', html.includes('<noscript>') && html.includes('#preloader{display:none!important}'));
check('index: preloaderStatus один', cnt(html, 'id="preloaderStatus"') === 1);
check('index: plType с data-text', /id="plType"\s+data-text="POLICE DEPARTMENT \/\/ GENIUS SCULPTOR RP"/.test(html));
check('index: скрипт app.js и стили на месте', html.includes('src="app.js"') && html.includes('href="style.css"'));
// баланс тегов div в блоке preloader
{
  const a = html.indexOf('<div id="preloader"');
  const b = html.indexOf('<noscript>', a);
  const seg = html.slice(a, b);
  check('index: баланс <div> внутри preloader', cnt(seg, '<div') === cnt(seg, '</div>'), { open: cnt(seg, '<div'), close: cnt(seg, '</div>') });
}

// ---- стили ----
{
  const open = cnt(css, '{'), close = cnt(css, '}');
  check('css: баланс фигурных скобок', open === close, { open, close });
  check('css: ключевые анимации объявлены', ['@keyframes plDraw', '@keyframes plLogoIn', '@keyframes plLogoFloat', '@keyframes plSweep', '@keyframes plTargetPulse', '@keyframes plOrbitSpin', '@keyframes plCaret', '@keyframes plFadeIn'].every(k => css.includes(k)));
  check('css: reduced-motion учтён', css.includes('prefers-reduced-motion: reduce') && css.includes('stroke-dashoffset: 0 !important'));
  check('css: подсказка is-slow', css.includes('#preloader.is-slow .pl-slow'));
  check('css: мобильные правила', css.includes('@media (max-width: 820px)') && css.includes('.pl-frame-bl, .pl-frame-br { display: none; }'));
  check('css: старые стили загрузчика не удалены (экран ошибки работает)', css.includes('.preloader-star.preloader-logo') && css.includes('.preloader-title'));
}

// ---- логика app.js на заглушках DOM ----
function extractFn(name) {
  const re = new RegExp('^(?:export\\s+)?function\\s+' + name + '\\s*\\(', 'm');
  const m = re.exec(plSrc);
  if (!m) throw new Error('fn not found: ' + name);
  const fstart = plSrc.indexOf('function', m.index);   // без слова export — vm не понимает export
  let i = plSrc.indexOf('{', m.index), depth = 0, inS = null, esc = false;
  for (; i < plSrc.length; i++) {
    const c = plSrc[i];
    if (inS) { if (esc) { esc = false; continue; } if (c === '\\') { esc = true; continue; } if (c === inS) inS = null; continue; }
    if (c === '"' || c === "'" || c === '`') { inS = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return plSrc.slice(fstart, i + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
// мини-заглушка DOM
function mkClassList() { const s = new Set(); return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c), toggle: (c, f) => (f === undefined ? (s.has(c) ? s.delete(c) : s.add(c)) : (f ? s.add(c) : s.delete(c))), _set: s }; }
function mkEl(id) { return { id, textContent: '', dataset: {}, classList: mkClassList(), removed: false, remove() { this.removed = true; } }; }
const cells = [0, 1, 2, 3].map(() => mkEl('cell'));
const statusEl = mkEl('preloaderStatus');
const preEl = Object.assign(mkEl('preloader'), { querySelectorAll(sel) { return sel === '.pl-cell' ? cells : []; } });
const typeEl = Object.assign(mkEl('plType'), { dataset: { text: 'ABC' } });
const timers = [];
const ctx = {
  console,
  window: { matchMedia: () => ({ matches: true }) },
  setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  document: { getElementById: id => ({ preloader: preEl, preloaderStatus: statusEl, plType: typeEl }[id] || null) },
};
vm.createContext(ctx);
vm.runInContext([extractFn('setPreloaderStage'), extractFn('initPreloaderFX'), extractFn('hidePreloader')].join('\n'), ctx);

ctx.setPreloaderStage('Проверка профиля…', 2);
check('setPreloaderStage: подпись обновлена', statusEl.textContent === 'Проверка профиля…', statusEl.textContent);
check('setPreloaderStage: заполнены сегменты 1–2', cells.map(c => c.classList.contains('done')).join(',') === 'true,true,false,false', cells.map(c => c.classList.contains('done')));
ctx.setPreloaderStage(null, 3);
check('setPreloaderStage: без текста подпись не трогается', statusEl.textContent === 'Проверка профиля…');
check('setPreloaderStage: сегменты 1–3', cells.map(c => c.classList.contains('done')).join(',') === 'true,true,true,false');

// initPreloaderFX при reduce=true: без печати, но таймер подсказки ставится
timers.length = 0;
ctx.initPreloaderFX();
check('initPreloaderFX: при «уменьшить движение» печать не запускается', typeEl.textContent === '' && timers.length === 1);
const hintTimer = timers.find(t => t.ms === 7000);
check('initPreloaderFX: таймер подсказки 7 с зарегистрирован', !!hintTimer);
if (hintTimer) { hintTimer.fn(); check('подсказка: при долгом ожидании добавляется is-slow', preEl.classList.contains('is-slow')); }

// печать при обычном режиме
{
  const t2 = [];
  const type2 = Object.assign(mkEl('plType'), { dataset: { text: 'ABC' } });
  const ctx2 = { console, window: { matchMedia: () => ({ matches: false }) }, setTimeout: (fn, ms) => { t2.push({ fn, ms }); return t2.length; }, document: { getElementById: id => ({ preloader: preEl, preloaderStatus: statusEl, plType: type2 }[id] || null) } };
  vm.createContext(ctx2); vm.runInContext([extractFn('initPreloaderFX')].join('\n'), ctx2);
  ctx2.initPreloaderFX();
  const runTyping = () => { let guard = 0; while (guard++ < 20) { const idx = t2.findIndex(t => t.ms === 26); if (idx < 0) break; const t = t2.splice(idx, 1)[0]; t.fn(); } };
  runTyping();
  check('печать строки: текст набран полностью «ABC»', type2.textContent === 'ABC', type2.textContent);
}

// hidePreloader: все сегменты + fade-out + удаление
preEl.classList.remove('fade-out');
timers.length = 0;
ctx.hidePreloader('Готово');
check('hidePreloader: подпись «Готово»', statusEl.textContent === 'Готово');
check('hidePreloader: все сегменты заполнены', cells.every(c => c.classList.contains('done')));
const fadeT = timers.find(t => t.ms === 300);
check('hidePreloader: fade-out через 300 мс', !!fadeT);
if (fadeT) {
  fadeT.fn();
  check('hidePreloader: класс fade-out добавлен', preEl.classList.contains('fade-out'));
  const remT = timers.find(t => t.ms === 600);
  check('hidePreloader: удаление элемента через 600 мс', !!remT);
  if (remT) { remT.fn(); check('hidePreloader: элемент удалён', preEl.removed === true); }
}

// ---- этапы в коде ----
check('app: вызовы этапов 1/2/3 на месте', app.includes("setPreloaderStage('Подключение к базе данных…', 1);") && app.includes("setPreloaderStage('Проверка профиля…', 2);") && app.includes("setPreloaderStage('Загрузка данных…', 3);"));
check('app: initPreloaderFX вызван', /^initPreloaderFX\(\);$/m.test(app));
check('app: старые классы (.preloader-content и т.п.) остались только для экрана ошибки', app.includes('preloader-star') && app.includes('preloader-content'));

console.log('\nИТОГ: pass=' + pass + ' fail=' + fail);
process.exitCode = fail ? 1 : 0;
