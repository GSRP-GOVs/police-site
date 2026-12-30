// Экран загрузки «Чертёж»: этапы, печать строки, подсказка «медленный сервер», скрытие.
// Вынесено из app.js отдельным модулем (ни от чего в app.js не зависит).

/* ==================== ЭКРАН ЗАГРУЗКИ («ЧЕРТЁЖ») ==================== */
// Минимальное время показа экрана загрузки (мс): «Чертёж» успевает красиво отыграть,
// даже если база ответила мгновенно. Дольше этого времени загрузка не тормозит:
// как только данные готовы и минимум прошёл — экран сразу растворяется.
export const PRELOADER_MIN_MS = 3500;
export const PRELOADER_SHOWN_AT = Date.now();

// Обновляет подпись этапа и заполняет сегменты прогресса (1..4)
export function setPreloaderStage(text, step) {
  const pl = document.getElementById('preloader');
  if (!pl) return;
  const st = document.getElementById('preloaderStatus');
  if (st && text) st.textContent = text;
  if (step != null) {
    pl.querySelectorAll('.pl-cell').forEach((cell, i) => cell.classList.toggle('done', i < step));
    // журнал загрузки: пройденные строки — с «✓», текущая — подсвечена
    pl.querySelectorAll('.pl-log-line').forEach((line, i) => {
      line.classList.toggle('done', i < step - 1);
      line.classList.toggle('active', i === step - 1);
    });
  }
}

// Анимации экрана загрузки: терминальная строка, подсказка при долгом ожидании
export function initPreloaderFX() {
  // Печать строки «POLICE DEPARTMENT // GENIUS SCULPTOR RP»
  const typeEl = document.getElementById('plType');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeEl && !reduce) {
    const full = typeEl.dataset.text || typeEl.textContent;
    typeEl.textContent = '';
    let i = 0;
    const tick = () => {
      if (!document.getElementById('preloader')) return;   // экран уже скрыт
      typeEl.textContent = full.slice(0, i++);
      if (i <= full.length) setTimeout(tick, 26);
    };
    tick();
  }
  // Если сервер молчит дольше 7 секунд — показываем подсказку и кнопку «Обновить»
  setTimeout(() => {
    const pl = document.getElementById('preloader');
    if (pl && !pl.classList.contains('fade-out')) pl.classList.add('is-slow');
  }, 7000);
}

export function hidePreloader(statusText) {
  const el = document.getElementById('preloader');
  if (!el) return;
  const st = document.getElementById('preloaderStatus');
  if (st && statusText) st.textContent = statusText;
  // все сегменты прогресса — заполнены, все строки журнала — с «✓»
  el.querySelectorAll('.pl-cell').forEach(cell => cell.classList.add('done'));
  el.querySelectorAll('.pl-log-line').forEach(line => {
    line.classList.remove('active');
    line.classList.add('done');
  });
  // Держим экран на виду минимум PRELOADER_MIN_MS с момента открытия страницы,
  // чтобы анимация «Чертежа» успела отыграть (защита на случай, если данные пришли сразу)
  const shownAt = (typeof PRELOADER_SHOWN_AT === 'number') ? PRELOADER_SHOWN_AT : 0;
  const minMs = (typeof PRELOADER_MIN_MS === 'number') ? PRELOADER_MIN_MS : 0;
  const hold = Math.max(300, minMs - (Date.now() - shownAt));
  setTimeout(() => {
    el.classList.add('fade-out');
    setTimeout(() => el.remove(), 600);
  }, hold);
}
