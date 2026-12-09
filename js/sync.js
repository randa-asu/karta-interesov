// Журнал событий и автосохранение в закрытый GitHub-репозиторий.
// Журнал ведётся ТОЛЬКО когда родитель подключил облако (иначе он никому не нужен), без адресов страниц
// и данных устройства. Рисунки уходят в облако только с отдельной галочкой.
// Журнал нужен для разбора качества сервиса: сколько ребёнок думал над вопросом, где путался, где бросил.
// Синхронизация включается только если родитель ввёл ключ доступа в Настройках. Ключ хранится в этом браузере
// (отдельно от данных, в резервную копию не попадает) и в коде сервиса не лежит.
window.PO = window.PO || {};

(function () {
  const LOG_KEY = 'prof-orient.log.v1';
  const CFG_KEY = 'prof-orient.sync.v1';
  const API = 'https://api.github.com';

  // ---------- Журнал ----------
  let log = [];
  try { log = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch (e) { log = []; }

  PO.log = function (type, data) {
    if (!enabled()) return;
    const e = Object.assign({ t: new Date().toISOString() }, data || {}, { type });
    const st = PO.store && PO.store.state;
    if (st && st.activeProfileId) e.p = st.activeProfileId;
    log.push(e);
    try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch (err) { console.error('[PO] журнал не сохранён', err); }
    PO.sync.schedule();
  };
  PO.logEntries = () => log;
  PO.replaceLog = (entries) => { log = entries; localStorage.setItem(LOG_KEY, JSON.stringify(log)); };

  // ---------- Настройки синхронизации ----------
  function loadCfg() {
    try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null') || {}; } catch (e) { return {}; }
  }
  let cfg = loadCfg();
  const saveCfg = () => localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  const enabled = () => !!(cfg.token && cfg.repo && cfg.device);

  // Подсказка для поля «репозиторий»: если сервис открыт с <user>.github.io/<repo>/, предлагаем <user>/<repo>-data.
  function suggestRepo() {
    const m = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
    const first = location.pathname.split('/').filter(Boolean)[0];
    return m && first ? `${m[1]}/${first}-data` : '';
  }

  // ---------- GitHub Contents API ----------
  function b64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function unb64(s) {
    const bin = atob(s.replace(/\n/g, ''));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');

  async function gh(method, path, body, c) {
    c = c || cfg;
    const r = await fetch(`${API}/repos/${c.repo}/contents/${encPath(path)}`, {
      method,
      headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (r.status === 404 && method === 'GET') return null;
    if (!r.ok) {
      let msg = `${r.status}`;
      try { msg += ' ' + (await r.json()).message; } catch (e) { /* пусто */ }
      const err = new Error(msg); err.status = r.status; throw err;
    }
    return r.json();
  }

  const shas = {}; // path -> sha последней известной версии файла
  async function put(path, contentB64, message) {
    const body = { message, content: contentB64 };
    if (shas[path] === undefined) {
      const cur = await gh('GET', path);
      shas[path] = cur ? cur.sha : null;
    }
    if (shas[path]) body.sha = shas[path];
    try {
      const res = await gh('PUT', path, body);
      shas[path] = res.content.sha;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      const cur = await gh('GET', path); // файл поменяли в другом месте - берём свежий sha и пишем ещё раз
      if (cur) body.sha = cur.sha; else delete body.sha;
      const res = await gh('PUT', path, body);
      shas[path] = res.content.sha;
    }
  }

  // Простой хеш, чтобы не отправлять файл, если он не изменился.
  function hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return s.length + ':' + h;
  }

  const dir = () => `devices/${cfg.device}`;

  // Состояние без картинок: рисунки уходят отдельными файлами drawings/<id>.jpg.
  function stateForUpload() {
    const s = JSON.parse(JSON.stringify(PO.store.state));
    delete s.pin;
    Object.values(s.kids || {}).forEach((k) => (k.drawings || []).forEach((d) => {
      if (cfg.sendDrawings) d.file = `drawings/${d.id}.jpg`;
      delete d.dataUrl;
    }));
    return s;
  }

  // ---------- Отправка ----------
  let timer = null;
  let running = false;
  let again = false;
  const listeners = [];
  const status = () => ({ enabled: enabled(), sendDrawings: !!cfg.sendDrawings, running, lastOk: cfg.lastOk || null, lastError: cfg.lastError || null, device: cfg.device || '', repo: cfg.repo || '' });
  const notify = () => listeners.forEach((f) => { try { f(status()); } catch (e) { /* пусто */ } });

  function schedule(delay = 4000) {
    if (!enabled()) return;
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }

  async function flush() {
    if (!enabled()) return;
    if (running) { again = true; return; }
    if (!navigator.onLine) return;
    // Пустой браузер (очистили данные, новое устройство) не должен затирать то, что уже лежит в репозитории.
    if (!PO.store.state.profiles.length) return;
    running = true; again = false; notify();
    const stamp = new Date().toLocaleString('ru-RU');
    try {
      cfg.sent = cfg.sent || {};
      cfg.drawingsSent = cfg.drawingsSent || {};
      // 1. Новые рисунки
      for (const k of Object.values(PO.store.state.kids || {})) {
        for (const d of k.drawings || []) {
          if (!cfg.sendDrawings || cfg.drawingsSent[d.id] || !d.dataUrl) continue;
          await put(`${dir()}/drawings/${d.id}.jpg`, d.dataUrl.split(',')[1], `Рисунок ${cfg.device}, ${stamp}`);
          cfg.drawingsSent[d.id] = 1; saveCfg();
        }
      }
      // 2. Данные и журнал
      const files = [
        ['state.json', JSON.stringify(stateForUpload(), null, 1)],
        ['log.jsonl', log.map((e) => JSON.stringify(e)).join('\n') + '\n'],
      ];
      for (const [name, text] of files) {
        const h = hash(text);
        if (cfg.sent[name] === h) continue;
        await put(`${dir()}/${name}`, b64(text), `Сохранение ${cfg.device}, ${stamp}`);
        cfg.sent[name] = h; saveCfg();
      }
      cfg.lastOk = new Date().toISOString();
      cfg.lastError = null;
    } catch (e) {
      console.error('[PO] синхронизация', e);
      cfg.lastError = { at: new Date().toISOString(), message: String(e.message || e) };
    }
    saveCfg();
    running = false;
    notify();
    if (again) schedule(1000);
  }

  // Проверка ключа: есть ли доступ к репозиторию на запись.
  async function test(c) {
    const r = await fetch(`${API}/repos/${c.repo}`, { headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (r.status === 401) throw new Error('GitHub не принял ключ. Проверьте, что он скопирован целиком и не истёк.');
    if (r.status === 404) throw new Error('Репозиторий не найден или ключу не дан к нему доступ.');
    if (!r.ok) throw new Error('GitHub ответил ошибкой ' + r.status);
    const info = await r.json();
    if (!info.private) throw new Error('Этот репозиторий открытый. Для ответов нужен закрытый (private).');
    if (info.permissions && !info.permissions.push) throw new Error('У ключа нет права записи (Contents: Read and write).');
    return info;
  }

  async function configure({ repo, token, device, sendDrawings }) {
    const c = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token: (token || cfg.token || '').trim(), device: device.trim().toLowerCase(), sendDrawings: !!sendDrawings };
    if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new Error('Репозиторий пишется так: имя-аккаунта/имя-репозитория');
    if (!/^[a-z0-9-]{1,30}$/.test(c.device)) throw new Error('Имя устройства: латиница, цифры и дефис, например tablet');
    if (!c.token) throw new Error('Вставьте ключ доступа');
    await test(c);
    const changedTarget = c.repo !== cfg.repo || c.device !== cfg.device;
    cfg = Object.assign(cfg, c);
    if (changedTarget) { cfg.sent = {}; cfg.drawingsSent = {}; Object.keys(shas).forEach((k) => delete shas[k]); }
    saveCfg();
    if (!PO.store.state.profiles.length) {
      // Новое устройство: если в репозитории уже есть данные с таким именем устройства - забираем их.
      try { await restore(); cfg.lastOk = new Date().toISOString(); cfg.lastError = null; saveCfg(); return Object.assign(status(), { restored: true }); }
      catch (e) { if (!/нет данных/.test(e.message)) throw e; }
    }
    await flush();
    return status();
  }

  function disable() {
    cfg = {};
    localStorage.removeItem(CFG_KEY);
    Object.keys(shas).forEach((k) => delete shas[k]);
    notify();
  }

  // Восстановить данные этого устройства из репозитория (например, если браузер очистили).
  async function restore() {
    if (!enabled()) throw new Error('Сначала подключите сохранение');
    const st = await gh('GET', `${dir()}/state.json`);
    if (!st) throw new Error(`В репозитории нет данных устройства «${cfg.device}»`);
    // Большие файлы (больше 1 МБ) API отдаёт без содержимого - берём через download_url.
    const text = st.content ? unb64(st.content) : await (await fetch(st.download_url, { headers: { Authorization: `Bearer ${cfg.token}` } })).text();
    const s = JSON.parse(text);
    for (const k of Object.values(s.kids || {})) {
      for (const d of k.drawings || []) {
        if (!d.file) continue;
        const f = await gh('GET', `${dir()}/${d.file}`);
        if (f && f.content) d.dataUrl = 'data:image/jpeg;base64,' + f.content.replace(/\n/g, '');
        delete d.file;
      }
    }
    s.pin = PO.store.state.pin || null;
    PO.store.importJSON(JSON.stringify(s));
    const lg = await gh('GET', `${dir()}/log.jsonl`);
    if (lg) {
      const lt = lg.content ? unb64(lg.content) : await (await fetch(lg.download_url, { headers: { Authorization: `Bearer ${cfg.token}` } })).text();
      PO.replaceLog(lt.split('\n').filter(Boolean).map((l) => JSON.parse(l)));
    }
    cfg.drawingsSent = {};
    s.kids && Object.values(s.kids).forEach((k) => (k.drawings || []).forEach((d) => { cfg.drawingsSent[d.id] = 1; }));
    cfg.sent = {};
    saveCfg();
  }

  PO.sync = {
    schedule, flush, configure, disable, restore, status, suggestRepo,
    onChange: (f) => listeners.push(f),
  };

  window.addEventListener('online', () => schedule(500));
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
})();
