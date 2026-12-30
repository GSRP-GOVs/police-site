// Тесты изменённой логики app.js (без сети и без браузера)
import fs from 'fs';
import vm from 'vm';

// stdout в пайпах PowerShell теряется при быстром выходе — копим и пишем синхронно в fd 1
const __out = [];
console.log = (...a) => { const s = a.map(String).join(' '); __out.push(s); try { fs.writeSync(2, s + '\n'); } catch (e) {} };
const dump = (tag, e) => { try { fs.writeSync(2, __out.join('\n') + '\n' + tag + ' ' + (e && e.stack || e) + '\n'); } catch (x) {} };
process.on('unhandledRejection', e => { process.exitCode = 1; dump('UNHANDLED', e); });
process.on('uncaughtException', e => { process.exitCode = 1; dump('UNCAUGHT', e); });

import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const dataSrc = fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8');
const utilsSrc = fs.readFileSync(path.join(ROOT, 'js', 'utils.js'), 'utf8');

// ==== 1. Загружаем data.js (снимаем export) ====
const dataPlain = dataSrc.replace(/^export\s+(const|let|function)/gm, '$1');
const dataCtx = {};
vm.createContext(dataCtx);
vm.runInContext(dataPlain + '\n;this.__x = { ROLES, ROLES_ORDERED, LAWS, DOCS, CAN_MANAGE_STAFF, CAN_DELETE_REPORTS, CAN_GIVE_AWARDS, CAN_RELEASE_EARLY, CAN_EDIT_ANY_DETENTION, STATUS_LABELS, AWARD_TYPES, WARNING_LEVELS, REPORT_TAGS, CAN_RESET_PASSWORDS_FROM_LEVEL };', dataCtx);
const D = dataCtx.__x;

// ==== 2. Извлекаем функции из app.js (баланс скобок) ====
function extractFn(name, srcArg) {
  const src = (typeof srcArg === 'string') ? srcArg : appSrc;
  const re = new RegExp('^(?:export\\s+)?(?:async\\s+)?function\\s+' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('function not found: ' + name);
  const fIdx = src.indexOf('function', m.index);
  // слово «export» отрезаем (vm его не понимает), а «async» оставляем на месте
  const fstart = /^async\s*$/.test(src.slice(m.index, fIdx).trim()) ? m.index : fIdx;
  let i = src.indexOf('{', fstart);
  let depth = 0, inS = null, esc = false, inLine = false, inBlock = false;
  for (; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (inLine) { if (c === '\n') inLine = false; continue; }
    if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
    if (inS) {
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === inS) inS = null;
      continue;
    }
    if (c === '/' && n === '/') { inLine = true; i++; continue; }
    if (c === '/' && n === '*') { inBlock = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inS = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return src.slice(fstart, i + 1); }
  }
  throw new Error('unbalanced: ' + name);
}

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' -> ' + JSON.stringify(extra) : '')); }
}

// ==== 3. Общий контекст для прав ====
function makeAuthCtx(profile) {
  const ctx = {
    ...D,
    lvl: null,
    currentProfile: profile,
    currentUser: profile ? { uid: profile.uid } : null,
    toast: (m, t) => { ctx.__toasts.push([m, t]); },
    __toasts: [],
    console,
  };
  vm.createContext(ctx);
  vm.runInContext(['lvl', 'isPolice', 'canReview', 'canReview', 'canEditUser', 'canHireUser', 'canFireUser', 'rolesIAssign', 'rolesIHire', 'rolesIAssignViaInvite', 'canWarnAwardReset', 'canGiveAwards', 'canPinReports', 'canUnpinAny'].map(n => extractFn(n)).join('\n'), ctx);
  // lvl/isPolice/canReview etc. are const arrow functions, not function declarations — handle separately
  return ctx;
}

// const-стрелки извлекаем регулярками
function extractConst(name) {
  const re = new RegExp('^const\\s+' + name + '\\s*=.*$', 'm');
  const m = re.exec(appSrc);
  if (!m) throw new Error('const not found: ' + name);
  return m[0];
}

const U = (uid, rank) => ({ uid, rank, nickname: 'U_' + uid });

const authHelpers = ['lvl', 'isPolice', 'canReview', 'canDelReports', 'canManageStaff', 'isAdmin'];
const authFns = ['canEditUser', 'canWarnAwardReset', 'canHireUser', 'rolesIHire', 'canFireUser', 'rolesIAssign', 'rolesIAssignViaInvite', 'canViewStaff', 'canViewDashboard'];

function makePermCtx() {
  const ctx = { ...D, console, __toasts: [] };
  vm.createContext(ctx);
  vm.runInContext(authHelpers.map(extractConst).join('\n') + '\n' + authFns.map(extractFn).join('\n'), ctx);
  return ctx;
}

console.log('== ТЕСТ 1: ключи статей (коллизии УК/АК/ДК) ==');
{
  const ctx = { ...D, selectedArticles: [], selectedArticlesFine: [], refreshLawSelection: () => {}, console };
  vm.createContext(ctx);
  vm.runInContext([extractFn('lawKey'), extractFn('addLawToSelection'), extractFn('removeLawFromSelection')].join('\n'), ctx);
  const keys = vm.runInContext('LAWS.map(lawKey)', ctx);
  check('все ключи уникальны', new Set(keys).size === keys.length, { total: keys.length, unique: new Set(keys).size });
  const dupCodes = Object.entries(D.LAWS.reduce((m, l) => { (m[l.code] = m[l.code] || []).push(l.codeType); return m; }, {})).filter(([, v]) => v.length > 1);
  check('в data.js есть дубли кодов (условие теста)', dupCodes.length > 0, dupCodes.length);
  // АК 6.1 — тот самый дубль с УК 6.1
  vm.runInContext(`addLawToSelection('АК||6.1', 'detentions')`, ctx);
  let arr = vm.runInContext(`selectedArticles.map(l => l.codeType + ' ' + l.code)`, ctx);
  check('АК 6.1 добавляется именно как АК', arr.length === 1 && arr[0] === 'АК 6.1', arr);
  vm.runInContext(`addLawToSelection('ДК||6.1', 'detentions')`, ctx);
  arr = vm.runInContext(`selectedArticles.map(l => l.codeType + ' ' + l.code)`, ctx);
  check('ДК 6.1 добавляется рядом с АК 6.1', arr.length === 2 && arr.includes('ДК 6.1') && arr.includes('АК 6.1'), arr);
  vm.runInContext(`addLawToSelection('ДК||6.1', 'detentions')`, ctx);
  check('повторное добавление ДК 6.1 — no-op', vm.runInContext('selectedArticles.length', ctx) === 2);
  vm.runInContext(`removeLawFromSelection('АК||6.1', 'detentions')`, ctx);
  arr = vm.runInContext(`selectedArticles.map(l => l.codeType + ' ' + l.code)`, ctx);
  check('удаляется только АК 6.1, ДК остаётся', arr.length === 1 && arr[0] === 'ДК 6.1', arr);
}

console.log('== ТЕСТ 2: canWarnAwardReset (как в правилах canUpdateUser) ==');
{
  const ctx = makePermCtx();
  const t = (meRank, tgRank) => ctx.canWarnAwardReset(U('me', meRank), U('tg', tgRank));
  check('Полковник → Сержант: да', t('Полковник', 'Сержант') === true);
  check('Полковник → Майор: нет', t('Полковник', 'Майор') === false);
  check('Майор → Рядовой: нет (правила не дают)', t('Майор', 'Рядовой') === false);
  check('Капитан → Рядовой: нет', t('Капитан', 'Рядовой') === false);
  check('Подполковник → Сержант: нет', t('Подполковник', 'Сержант') === false);
  check('Генерал → Полковник: да', t('Генерал полиции', 'Полковник') === true);
  check('Генерал → Гражданский: нет', t('Генерал полиции', 'Гражданский') === false);
  check('Руководитель ОБН → Агент ОБН: да', t('Руководитель ОБН', 'Агент ОБН') === true);
  check('Руководитель ОБН → Сержант: нет', t('Руководитель ОБН', 'Сержант') === false);
  check('Губернатор → Генерал: да', t('Губернатор', 'Генерал полиции') === true);
  check('Правительство → Рядовой: нет', t('Правительство', 'Рядовой') === false);
  check('Старший администратор → Генерал: да', t('Старший администратор', 'Генерал полиции') === true);
  check('Старший администратор → Гражданский: нет (выговоры гражданским нельзя)', t('Старший администратор', 'Гражданский') === false);
  check('себе: нет', ctx.canWarnAwardReset(U('x', 'Генерал полиции'), U('x', 'Генерал полиции')) === false);
}

console.log('== ТЕСТ 3: rolesIAssign (кто какую роль может выставить селектом) ==');
{
  const ctx = makePermCtx();
  const r = rank => ctx.rolesIAssign(U('me', rank));
  check('Старший администратор может выставить Гражданского', r('Старший администратор').includes('Гражданский'));
  check('Генерал НЕ может выставить Гражданского', !r('Генерал полиции').includes('Гражданский'));
  check('Губернатор НЕ может выставить Гражданского', !r('Губернатор').includes('Гражданский'));
  check('РП-Куратор НЕ может выставить Гражданского', !r('РП-Куратор').includes('Гражданский'));
  check('РП-Куратор может выставить Генерала', r('РП-Куратор').includes('Генерал полиции'));
  check('Полковник: только Рядовой/Капрал/Сержант', JSON.stringify(r('Полковник').sort()) === JSON.stringify(['Капрал', 'Рядовой', 'Сержант'].sort()), r('Полковник'));
  check('Руководитель ОБН: только Агент ОБН', JSON.stringify(r('Руководитель ОБН')) === JSON.stringify(['Агент ОБН']));
  check('Рядовой: пусто', r('Рядовой').length === 0);
  check('Гражданский: пусто', r('Гражданский').length === 0);
  check('Правительство: пусто', r('Правительство').length === 0);
}

console.log('== ТЕСТ 4: saveUserRole ==');
{
  const calls = [];
  const ctx = {
    ...D, console, __toasts: [],
    cachedUsers: [U('t1', 'Сержант'), U('t2', 'Рядовой')],
    currentProfile: U('me', 'Старший администратор'),
    currentUser: { uid: 'me' },
    updateDoc: async (...a) => { calls.push(['updateDoc', ...a]); },
    doc: (...a) => a,
    db: 'DB',
    toast: (m, t) => ctx.__toasts.push([m, t]),
  };
  vm.createContext(ctx);
  vm.runInContext(authHelpers.map(extractConst).join('\n') + '\n' + authFns.map(extractFn).join('\n') + '\n' + extractFn('saveUserRole'), ctx);

  await ctx.saveUserRole('t1', 'Полковник');
  check('СА может повысить Сержанта до Полковника', calls.length === 1 && calls[0][2].rank === 'Полковник', calls);
  await ctx.saveUserRole('t1', 'Гражданский');
  const upd = calls[calls.length - 1][2];
  check('перевод в Гражданского пишет firedInfo и status=active', upd.rank === 'Гражданский' && upd.firedInfo && upd.firedInfo.by === 'U_me' && upd.status === 'active' && upd.firedAcknowledged === false, upd);
  // Понижение до Гражданского для не-СА
  calls.length = 0;
  ctx.currentProfile = U('me', 'Генерал полиции');
  await ctx.saveUserRole('t2', 'Гражданский');
  check('Генерал не может выставить Гражданского (rolesIAssign)', calls.length === 0 && ctx.__toasts.length > 0, { calls: calls.length, toasts: ctx.__toasts });
  ctx.__toasts.length = 0;
  await ctx.saveUserRole('t2', 'Полковник');
  check('Генерал может выдать Полковника', calls.length === 1);
  // Полковник не может повысить Майора
  calls.length = 0; ctx.__toasts.length = 0;
  ctx.currentProfile = U('me', 'Полковник');
  ctx.cachedUsers = [U('t3', 'Майор')];
  await ctx.saveUserRole('t3', 'Генерал полиции');
  check('Полковник не может выдать Генерала', calls.length === 0);
  await ctx.saveUserRole('t3', 'Подполковник');
  check('Полковник не может выдать Подполковника (не в rolesIAssign)', calls.length === 0, calls);
}

console.log('== ТЕСТ 5: doRegister (инвайт + профиль Гражданский + откат) ==');
{
  const mkCtx = (opts = {}) => {
    const log = [];
    const ctx = {
      console, __toasts: [], __log: log,
      isRegistering: false,
      // DOM
      document: { getElementById: id => ({ value: opts.inputs?.[id] ?? '', textContent: '' }) },
      TRANSLIT: null,
    };
    ctx.translit = null;
    vm.createContext(ctx);
    // translit/nickToEmail/translateErr берём из app.js
    const transStart = utilsSrc.indexOf('const TRANSLIT =');
    let transEnd = utilsSrc.indexOf('export function escapeHtml');
    if (transEnd < 0) transEnd = utilsSrc.indexOf('function escapeHtml');
    const trans = utilsSrc.slice(transStart, transEnd).replace(/^export\s+/gm, '');   // vm не понимает export
    vm.runInContext(trans + '\n' + extractFn('translateErr', utilsSrc), ctx);

    ctx.auth = {};
    ctx.createUserWithEmailAndPassword = async (a, email, pass) => {
      log.push(['createUser', email]);
      return { user: { uid: 'NEWUID', delete: async () => { log.push(['rollbackDelete']); } } };
    };
    ctx.firestoreWithRetry = async (op) => op();
    ctx.db = 'DB';
    ctx.doc = (db, col, id) => ({ col, id });
    ctx.serverTimestamp = () => 'TS';
    ctx.arrayUnion = v => ({ __arrayUnion: v });
    ctx.Timestamp = { fromDate: d => ({ __ts: d.toISOString() }) };
    ctx.getDoc = async (ref) => {
      log.push(['getDoc', ref.col, ref.id]);
      if (opts.invite === 'none') return { exists: () => false };
      return { exists: () => true, data: () => opts.invite };
    };
    ctx.setDoc = async (ref, data) => { log.push(['setDoc', ref.col, ref.id, data]); };
    ctx.updateDoc = async (ref, data) => { log.push(['updateDoc', ref.col, ref.id, data]); if (opts.inviteUpdateFails) throw new Error('boom'); };
    ctx.getDocs = async () => { throw new Error('getDocs не должен вызываться при регистрации'); };
    ctx.query = () => { throw new Error('query не должен вызываться при регистрации'); };
    ctx.where = () => { throw new Error('where не должен вызываться при регистрации'); };
    ctx.collection = (db, name) => ({ col: name });

    vm.runInContext(extractFn('doRegister'), ctx);
    return ctx;
  };

  // 5.1 Без кода: профиль Гражданский, никаких чтений invites/списка users
  let ctx = mkCtx({ inputs: { 'reg-nick': 'Иван Тест', 'reg-pass': '123456' } });
  await ctx.doRegister();
  let log = ctx.__log;
  check('5.1 нет getDocs по users/invites при регистрации без кода', !log.some(x => x[0] === 'getDocs'), log);
  const set1 = log.find(x => x[0] === 'setDoc');
  check('5.1 профиль создан Гражданским', set1 && set1[3].rank === 'Гражданский', set1);
  check('5.1 email сформирован', log[0][0] === 'createUser' && log[0][1] === 'ivan_test@ppd.local', log[0]);

  // 5.2 С кодом: getDoc(invites, code), профиль всё равно Гражданский, инвайт помечен +1
  const invite = { role: 'Полковник', expiresAt: new Date(Date.now() + 3600000).toISOString(), maxUses: 2, usedCount: 0, usedBy: [], usedByNicks: [], expiresAtTs: {} };
  ctx = mkCtx({ inputs: { 'reg-nick': 'Пётр Тест', 'reg-pass': '123456', 'reg-code': 'ppd-abc234' }, invite });
  await ctx.doRegister();
  log = ctx.__log;
  const gd = log.find(x => x[0] === 'getDoc');
  check('5.2 инвайт читается точечно getDoc(invites, PPD-ABC234)', gd && gd[1] === 'invites' && gd[2] === 'PPD-ABC234', gd);
  const set2 = log.find(x => x[0] === 'setDoc');
  check('5.2 профиль Гражданский (роль из инвайта НЕ присваивается)', set2 && set2[3].rank === 'Гражданский', set2 && set2[3]);
  const upd = log.find(x => x[0] === 'updateDoc');
  check('5.2 инвайт обновлён: usedCount+1, usedBy arrayUnion', upd && upd[1] === 'invites' && upd[2] === 'PPD-ABC234' && upd[3].usedCount === 1 && upd[3].usedBy?.__arrayUnion === 'NEWUID' && upd[3].usedByNicks?.__arrayUnion === 'Пётр Тест', upd);

  // 5.3 Истёкший код: откат аккаунта
  ctx = mkCtx({ inputs: { 'reg-nick': 'Пётр Тест', 'reg-pass': '123456', 'reg-code': 'PPD-OLD234' }, invite: { ...invite, expiresAt: new Date(Date.now() - 1000).toISOString() } });
  await ctx.doRegister();
  check('5.3 истёкший код → откат (удаление Auth-аккаунта), профиль не создан',
    ctx.__log.some(x => x[0] === 'rollbackDelete') && !ctx.__log.some(x => x[0] === 'setDoc'), ctx.__log.map(x => x[0]));

  // 5.4 Неверный код
  ctx = mkCtx({ inputs: { 'reg-nick': 'Пётр Тест', 'reg-pass': '123456', 'reg-code': 'PPD-NOPE22' }, invite: 'none' });
  await ctx.doRegister();
  check('5.4 неверный код → откат, профиль не создан',
    ctx.__log.some(x => x[0] === 'rollbackDelete') && !ctx.__log.some(x => x[0] === 'setDoc'), ctx.__log.map(x => x[0]));

  // 5.5 Исчерпанный код
  ctx = mkCtx({ inputs: { 'reg-nick': 'Пётр Тест', 'reg-pass': '123456', 'reg-code': 'PPD-FULL22' }, invite: { ...invite, usedCount: 2, maxUses: 2 } });
  await ctx.doRegister();
  check('5.5 исчерпанный код → откат', ctx.__log.some(x => x[0] === 'rollbackDelete') && !ctx.__log.some(x => x[0] === 'setDoc'), ctx.__log.map(x => x[0]));

  // 5.6 Сбой отметки инвайта не откатывает регистрацию
  ctx = mkCtx({ inputs: { 'reg-nick': 'Пётр Тест', 'reg-pass': '123456', 'reg-code': 'PPD-ABC234' }, invite, inviteUpdateFails: true });
  await ctx.doRegister();
  check('5.6 сбой updateDoc инвайта: профиль создан, отката нет',
    ctx.__log.some(x => x[0] === 'setDoc') && !ctx.__log.some(x => x[0] === 'rollbackDelete'), ctx.__log.map(x => x[0]));
}

console.log('== ТЕСТ 6: subscribeTestResults (запрос результатов) ==');
{
  const mk = (rank) => {
    const calls = [];
    const ctx = {
      ...D, console,
      currentProfile: U('me', rank), currentUser: { uid: 'me' },
      testResultsUnsub: null,
      db: 'DB',
      cachedTestResults: [],
      location: { hash: '#/tests' },
      render: () => {},
      onSnapshot: (q, cb) => { calls.push(['onSnapshot', q]); return () => {}; },
      collection: (db, name) => ({ __col: name }),
      query: (...args) => ({ __query: args }),
      where: (f, op, v) => ({ __where: [f, op, v] }),
      orderBy: (...a) => ({ __orderBy: a }),
    };
    vm.createContext(ctx);
    vm.runInContext(authHelpers.map(extractConst).join('\n') + '\n' + extractFn('subscribeTestResults'), ctx);
    ctx.subscribeTestResults();
    return calls[0][1];
  };
  const q1 = mk('Рядовой');
  check('Рядовой: query с where(userId==me), без orderBy',
    q1.__query.length === 2 && q1.__query[0].__col === 'testResults' && JSON.stringify(q1.__query[1]) === JSON.stringify({ __where: ['userId', '==', 'me'] }), q1);
  const q2 = mk('Майор');
  check('Майор: вся коллекция (только collection, без where/orderBy)',
    q2.__query.length === 1 && q2.__query[0].__col === 'testResults', q2);
  const q3 = mk('Старший администратор');
  check('Старший администратор: вся коллекция', q3.__query.length === 1, q3);
  const q4 = mk('Гражданский');
  check('Гражданский: только свои (where userId)', q4.__query.length === 2 && q4.__query[1].__where?.[0] === 'userId', q4);
}

console.log('== ТЕСТ 7: статистика/мелочи (регулярки) ==');
{
  check('fmtInput без toISOString', !/const fmtInput = d => d\.toISOString/.test(appSrc));
  check('active считает только полицию', /const active = cachedUsers\.filter\(u => isPolice\(u\) && u\.status === 'active'\)\.length;/.test(appSrc));
  check('requiredTests сохраняются', /requiredTests: promotionRules\.byRole\?\.\[role\]\?\.requiredTests \|\| \[\]/.test(appSrc));
  check('лимит попыток renderTestResult', /function renderTestResult\(resultId, attempt = 0\)/.test(appSrc) && /attempt >= 20/.test(appSrc));
  check('реестр: hash startsWith registry/detentions', /location\.hash\.startsWith\('#\/registry\/detentions'\)/.test(appSrc) && !/location\.hash === '#\/detentions'/.test(appSrc));
  check('реестр: hash startsWith registry/fines', /location\.hash\.startsWith\('#\/registry\/fines'\)/.test(appSrc) && !/location\.hash === '#\/fines'/.test(appSrc));
  check('usersUnsub отписывается при выходе', /if \(usersUnsub\) \{ usersUnsub\(\); usersUnsub = null; \}/.test(appSrc));
  check('глобальный unhandledrejection', /addEventListener\('unhandledrejection'/.test(appSrc));
  check('Timestamp импортирован', /arrayUnion, arrayRemove, Timestamp\s*\} from 'firebase\/firestore'/.test(appSrc));
  check('кнопки проверки скрыты на своей записи (отчёты/задержания/штрафы)', (appSrc.match(/const canRev = canReview\(currentProfile\) && r\.authorUid !== currentUser\.uid/g) || []).length === 3, (appSrc.match(/const canRev = canReview\(currentProfile\) && r\.authorUid !== currentUser\.uid/g) || []).length);
  check('поиск из открытого документа перерисовывает документ (goToDocBlock → render)', /if \(location\.hash === targetHash\) \{\s*\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*render\(\);/.test(appSrc));
  check('блок отпуска в профиле обновляется по подписке', /location\.hash === '#\/staff' \|\| location\.hash\.startsWith\('#\/profile\/'\)\) render\(\);/.test(appSrc));
  check('поиск v2: ё-нормализация', appSrc.includes("return l === 'ё' ? 'е' : l;"));
  check('поиск v2: единая классификация строк (разметка/поиск/TOC)', (appSrc.match(/classifyDocLine\(/g) || []).length >= 4, (appSrc.match(/classifyDocLine\(/g) || []).length);
  check('поиск v2: метки совпадений search-mark', appSrc.includes("mark.className = 'search-mark'"));
  check('поиск v2: группировка и «Показать ещё»', appSrc.includes('search-group-count') && appSrc.includes('btnSearchMore'));
  check('поиск v2: крестик/Enter/Esc (initSearchUI подключён)', appSrc.includes('function initSearchUI()') && /^initSearchUI\(\);$/m.test(appSrc));
  check('ловушка goToLawArticle исправлена (проверка hash + лимит попыток)', appSrc.includes('if (location.hash !== targetHash) return;') && appSrc.includes('attempt < 15'));
  check('render() сбрасывает поиск', appSrc.includes('resetSearchState();'));
  check('поиск v2: кодекс в запросе сужает поиск («ук 6.2»)', appSrc.includes("const CODEBOOK_DOCS = { 'ук': 'uk', 'ак': 'ak', 'дк': 'dk' };"));
  check('оглавление: автоматическое (без жёсткого DOCS_WITH_TOC)', !appSrc.includes('DOCS_WITH_TOC') && appSrc.includes('chapters.length >= 3'));
}

console.log('== ТЕСТ 8: разбор ответов — только для проверяющих ==');
{
  // 8.1 saveTestResultAndGetId: результат без answers, разбор в private/answers
  const log = [];
  const ctx = {
    ...D, console,
    currentUser: { uid: 'me' }, currentProfile: { uid: 'me', nickname: 'Я', rank: 'Рядовой' },
    db: 'DB',
    collection: (db, name) => ({ __col: name }),
    addDoc: async (ref, data) => { log.push(['addDoc', ref.__col, data]); return { id: 'R1' }; },
    doc: (...a) => ({ path: a.slice(1).join('/') }),
    setDoc: async (ref, data) => { log.push(['setDoc', ref.path, data]); },
    getDoc: async () => ({ exists: () => true, data: () => ({ answers: [{ q: 1 }] }) }),
    serverTimestamp: () => 'TS',
  };
  vm.createContext(ctx);
  vm.runInContext([extractFn('saveTestResultAndGetId'), extractFn('saveTestResultAnswers'), extractFn('loadTestResultAnswers')].join('\n'), ctx);
  const answers = [{ questionId: 'q1', isCorrect: true }];
  const id = await ctx.saveTestResultAndGetId({ id: 'T1', title: 'Тест', passScore: 80 }, answers, 1, 1, 100, true, 'start');
  const add = log.find(x => x[0] === 'addDoc');
  const set = log.find(x => x[0] === 'setDoc');
  check('8.1 результат создан без поля answers', add && !('answers' in add[2]) && add[2].userId === 'me', add);
  check('8.1 разбор записан в testResults/R1/private/answers', set && set[1] === 'testResults/R1/private/answers' && Array.isArray(set[2].answers), set);
  check('8.1 возвращается id', id === 'R1', id);
  const loaded = await ctx.loadTestResultAnswers('R1');
  check('8.1 загрузка разбора проверяющим', Array.isArray(loaded) && loaded.length === 1, loaded);

  // 8.2 processInterruptedTest
  const log2 = [];
  const ctx2 = {
    ...D, console,
    currentUser: { uid: 'me' }, currentProfile: { uid: 'me', nickname: 'Я', rank: 'Рядовой' },
    db: 'DB', location: { hash: '' }, toast: () => {},
    collection: (db, name) => ({ __col: name }),
    addDoc: async (ref, data) => { log2.push(['addDoc', data]); return { id: 'R2' }; },
    doc: (...a) => ({ path: a.slice(1).join('/') }),
    setDoc: async (ref, data) => { log2.push(['setDoc', ref.path, data]); },
    getDoc: async () => ({ exists: () => false }),
    serverTimestamp: () => 'TS',
  };
  vm.createContext(ctx2);
  vm.runInContext([extractFn('saveTestResultAnswers'), extractFn('processInterruptedTest')].join('\n'), ctx2);
  const run = { testId: 'T1', test: { title: 'Тест', audience: 'all' }, startedAt: 's', answers: {}, questions: [{ id: 'q1', text: 'Q', options: [{ text: 'A', correct: true }, { text: 'B', correct: false }] }] };
  await ctx2.processInterruptedTest(run, 'уход со страницы');
  const add2 = log2.find(x => x[0] === 'addDoc'); const set2 = log2.find(x => x[0] === 'setDoc');
  check('8.2 прерванный тест: результат без answers', add2 && !('answers' in add2[1]) && add2[1].failReason === 'уход со страницы', add2);
  check('8.2 прерванный тест: разбор в private/answers', set2 && set2[1] === 'testResults/R2/private/answers', set2);

  // 8.3 рендеры
  check('8.3 renderTestResult: разбор только через canSeeAllTests', /const canViewDetails = canSeeAllTests\(currentProfile\);/.test(appSrc) && !/canViewDetails = r\.userId === currentUser\.uid/.test(appSrc));
  check('8.3 showTestResultDetails асинхронно грузит разбор', /async function showTestResultDetails\(resultId\)/.test(appSrc));
  check('8.3 ответы больше не пишутся в документ результата', (appSrc.match(/answers:\s*answerLog/g) || []).length === 0);
}

console.log('\nИТОГ: pass=' + pass + ' fail=' + fail);
fs.writeSync(2, __out.join('\n') + '\n');
process.exitCode = fail ? 1 : 0;
