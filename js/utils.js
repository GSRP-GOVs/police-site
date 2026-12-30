// Общие утилиты: транслит ников, экранирование HTML, дата, понятные ошибки Firebase.
// Вынесено из app.js отдельным модулем.

/* ==================== УТИЛИТЫ ==================== */
export const TRANSLIT = {
  'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'e','ж':'zh','з':'z',
  'и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r',
  'с':'s','т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sch',
  'ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya',
  'А':'A','Б':'B','В':'V','Г':'G','Д':'D','Е':'E','Ё':'E','Ж':'Zh','З':'Z',
  'И':'I','Й':'Y','К':'K','Л':'L','М':'M','Н':'N','О':'O','П':'P','Р':'R',
  'С':'S','Т':'T','У':'U','Ф':'F','Х':'H','Ц':'Ts','Ч':'Ch','Ш':'Sh','Щ':'Sch',
  'Ъ':'','Ы':'Y','Ь':'','Э':'E','Ю':'Yu','Я':'Ya'
};
export function translit(str) {
  return str.split('').map(ch => TRANSLIT[ch] !== undefined ? TRANSLIT[ch] : ch).join('');
}
export function nickToEmail(nick) {
  const lat = translit(nick).toLowerCase().replace(/\s+/g,'_').replace(/[^a-z0-9_]/g,'').slice(0,40);
  return lat + '@ppd.local';
}
export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => (
    {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]
  ));
}
export function fmtDate(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
}
export function translateErr(code) {
  const map = {
    'auth/email-already-in-use':'Этот ник уже занят',
    'auth/invalid-credential':'Неверный ник или пароль',
    'auth/wrong-password':'Неверный пароль',
    'auth/user-not-found':'Такого пользователя нет',
    'auth/weak-password':'Пароль слишком простой',
    'auth/invalid-email':'Ник содержит недопустимые символы',
    'auth/network-request-failed':'Нет соединения с интернетом',
    'auth/too-many-requests':'Слишком много попыток, подожди'
  };
  return map[code] || ('Ошибка: ' + code);
}
