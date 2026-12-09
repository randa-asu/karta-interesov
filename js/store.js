// Хранилище: всё лежит в localStorage этого браузера. Резервная копия - экспорт в JSON-файл
// и (если подключено) автосохранение в закрытый GitHub-репозиторий, см. sync.js.
window.PO = window.PO || {};

PO.store = (function () {
  const KEY = 'prof-orient.v1';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const now = () => new Date().toISOString();

  // Разовый сброс: всё, что заполнено до этой метки, было пробным. Профили (имя, аватар) остаются,
  // ответы, испытания, карточки, рисунки и журнал очищаются один раз на каждом устройстве.
  const EPOCH = '2026-12-08-test-reset';

  function empty() {
    return { version: 1, epoch: EPOCH, profiles: [], activeProfileId: null, pin: null, kids: {} };
  }

  function emptyKid() {
    return { waves: [], tasks: [], cards: {}, diary: [], drawings: [] };
  }

  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return empty();
      const s = JSON.parse(raw);
      if (!s || s.version !== 1) return empty();
      if (s.epoch !== EPOCH) {
        s.profiles = s.profiles.filter((p) => p.name !== 'Демо');
        s.kids = {};
        s.profiles.forEach((p) => { s.kids[p.id] = emptyKid(); });
        s.activeProfileId = s.profiles[0] ? s.profiles[0].id : null;
        s.epoch = EPOCH;
        localStorage.setItem(KEY, JSON.stringify(s));
        localStorage.removeItem('prof-orient.log.v1');
      }
      return s;
    } catch (e) {
      console.error('[PO] не удалось прочитать данные', e);
      return empty();
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      if (PO.sync) PO.sync.schedule();
      return true;
    } catch (e) {
      console.error('[PO] не удалось сохранить', e);
      PO.toast && PO.toast('Не получилось сохранить: место в браузере закончилось. Сделайте резервную копию и удалите старые рисунки.');
      return false;
    }
  }

  // ---------- Профили ----------
  function addProfile({ name, avatar, birthYear, grade, gender }) {
    const p = { id: uid(), name, avatar, birthYear: birthYear || null, grade: grade || null, gender: gender || null, createdAt: now() };
    state.profiles.push(p);
    state.kids[p.id] = emptyKid();
    state.activeProfileId = p.id;
    save();
    return p;
  }

  function updateProfile(id, patch) {
    const p = state.profiles.find((x) => x.id === id);
    if (!p) return;
    Object.assign(p, patch);
    save();
  }

  function removeProfile(id) {
    state.profiles = state.profiles.filter((p) => p.id !== id);
    delete state.kids[id];
    if (state.activeProfileId === id) state.activeProfileId = state.profiles[0] ? state.profiles[0].id : null;
    save();
  }

  function setActive(id) { state.activeProfileId = id; save(); }
  function active() { return state.profiles.find((p) => p.id === state.activeProfileId) || null; }
  function kid(id) {
    const pid = id || state.activeProfileId;
    if (!pid) return null;
    if (!state.kids[pid]) state.kids[pid] = emptyKid();
    return state.kids[pid];
  }

  // ---------- Сезоны (замеры раз в полгода) ----------
  // Полугодия по учебному году: сентябрь-февраль - «осень-зима», март-август - «весна-лето».
  // Январь 2027 - это «2026/27, осень-зима», а не «2027, весна-лето».
  function seasonLabel(date) {
    const d = new Date(date);
    const m = d.getMonth();
    const y = d.getFullYear();
    if (m >= 2 && m <= 7) return `${y}, весна-лето`;
    const start = m >= 8 ? y : y - 1;
    return `${start}/${String(start + 1).slice(2)}, осень-зима`;
  }

  function newWave(at) {
    const k = kid();
    const startedAt = at || now();
    const w = {
      id: uid(), startedAt, label: seasonLabel(startedAt),
      childSurvey: null, parentSurvey: null, ratings: {}, facts: {}, dream: null,
    };
    k.waves.push(w);
    save();
    return w;
  }

  function currentWave(create = true) {
    const k = kid();
    if (!k) return null;
    if (!k.waves.length) return create ? newWave() : null;
    return k.waves[k.waves.length - 1];
  }

  function wave(id) { return kid().waves.find((w) => w.id === id); }

  function removeWave(id) {
    const k = kid();
    k.waves = k.waves.filter((w) => w.id !== id);
    k.tasks = k.tasks.filter((t) => t.waveId !== id);
    save();
  }

  function monthsSince(iso) {
    return (Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24 * 30.4);
  }

  // ---------- Записи ----------
  // Анкета ребёнка - одна на сезон. Анкеты родителей - у каждого своя (parentSurveys[кто]);
  // parentSurvey хранит последнюю, чтобы старые проверки «есть ли анкета родителя» работали.
  function saveSurvey(who, answers, meta) {
    const w = currentWave();
    const rec = Object.assign({ answers, completedAt: now(), qv: PO.SURVEY_VERSION }, meta ? { meta } : {});
    if (who === 'child') { w.childSurvey = rec; delete w.childDraft; }
    else {
      const by = (meta && meta.who) || 'parent';
      w.parentSurveys = w.parentSurveys || {};
      w.parentSurveys[by] = rec;
      w.parentSurvey = rec;
    }
    save();
  }

  // Переспросить непонятные вопросы: родитель отмечает, ребёнок отвечает только на них.
  function requestRecheck(list) { const w = currentWave(); if (w.childSurvey) { w.childSurvey.recheck = list; save(); } }
  function finishRecheck(answers) {
    const w = currentWave();
    const cs = w.childSurvey;
    if (!cs) return;
    Object.assign(cs.answers, answers);
    cs.meta = cs.meta || {};
    cs.meta.rechecked = [...new Set([...(cs.meta.rechecked || []), ...(cs.recheck || [])])];
    delete cs.recheck;
    save();
  }

  // Текущее задание экспедиции: после перерыва ребёнок видит то же задание, а не новое.
  function expCurrent(step, taskId) {
    const e = expedition();
    if (taskId !== undefined) { e.current = { step, taskId }; save(); }
    return e.current && e.current.step === step ? e.current.taskId : null;
  }

  // Звание, которое ребёнок уже видел, - чтобы один раз поздравить с новым.
  function rankSeen(min) { const k = kid(); if (min !== undefined) { k.rankSeen = min; save(); } return k.rankSeen; }
  function setPinAsked() { state.pinAsked = true; save(); }

  // План экспедиции сезона: 2 блока по 4 типа, в каждом блоке случайный порядок.
  function expedition() {
    const w = currentWave();
    if (!w.expedition) {
      const types = Object.keys(PO.TASK_TYPES);
      const mix = () => types.map((t) => [Math.random(), t]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      w.expedition = { plan: [...mix(), ...mix()] };
      save();
    }
    return w.expedition;
  }

  function resetChildSurvey() { const w = currentWave(); w.childSurvey = null; w.childDraft = null; save(); }

  // Черновик анкеты ребёнка: если бросил(а) на середине, продолжит с того же места.
  function saveDraft(draft) { currentWave().childDraft = draft; save(); }

  function saveRatings(ratings) { currentWave().ratings = ratings; save(); }
  function saveFacts(facts) { currentWave().facts = facts; save(); }
  function saveDream(dream) { currentWave().dream = Object.assign({ at: now() }, dream); save(); }

  function addTask(rec) {
    const w = currentWave();
    const t = Object.assign({ id: uid(), at: now(), waveId: w.id }, rec);
    kid().tasks.push(t);
    save();
    return t;
  }

  function addDrawing(dataUrl, prompt) {
    const d = { id: uid(), at: now(), prompt, dataUrl };
    kid().drawings.push(d);
    if (!save()) { kid().drawings.pop(); return null; }
    return d;
  }

  function removeDrawing(id) {
    const k = kid();
    k.drawings = k.drawings.filter((d) => d.id !== id);
    save();
  }

  function openCard(cardId) {
    const c = kid().cards;
    if (!c[cardId]) { c[cardId] = { openedAt: now(), quests: {} }; save(); return true; }
    return false;
  }

  function doneQuest(cardId, kind, note) {
    openCard(cardId);
    const c = kid().cards[cardId];
    c.quests[kind] = { at: now(), note: note || '' };
    save();
  }

  function addDiary(text, roads) {
    kid().diary.unshift({ id: uid(), at: now(), text, roads: roads || [] });
    save();
  }

  function removeDiary(id) {
    const k = kid();
    k.diary = k.diary.filter((d) => d.id !== id);
    save();
  }

  // ---------- Искры и звания ----------
  function sparks(k) {
    k = k || kid();
    if (!k) return 0;
    const S = PO.SPARKS;
    let s = 0;
    k.waves.forEach((w) => {
      if (w.childSurvey) s += S.survey;
      if (w.dream) s += S.dream;
    });
    s += k.tasks.length * S.task;
    Object.values(k.cards).forEach((c) => { s += S.cardOpen + Object.keys(c.quests || {}).length * S.quest; });
    return s;
  }

  function rank(s) {
    let r = PO.RANKS[0];
    PO.RANKS.forEach((x) => { if (s >= x.min) r = x; });
    const next = PO.RANKS.find((x) => x.min > s) || null;
    return { ...r, next };
  }

  // ---------- PIN родителя ----------
  function setPin(pin) { state.pin = pin || null; save(); }
  function checkPin(pin) { return !state.pin || state.pin === pin; }
  function hasPin() { return !!state.pin; }

  // ---------- Резервная копия ----------
  function exportJSON() { return JSON.stringify(state, null, 2); }

  function importJSON(text) {
    const s = JSON.parse(text);
    if (!s || s.version !== 1 || !Array.isArray(s.profiles) || typeof s.kids !== 'object') {
      throw new Error('Это не резервная копия «Карты интересов»');
    }
    s.epoch = EPOCH;
    state = s;
    save();
  }

  function resetAll() { state = empty(); save(); }

  return {
    get state() { return state; },
    uid, now, save,
    addProfile, updateProfile, removeProfile, setActive, active, kid,
    newWave, currentWave, wave, removeWave, monthsSince, seasonLabel,
    saveSurvey, saveDraft, resetChildSurvey, expedition, requestRecheck, finishRecheck, expCurrent, rankSeen, setPinAsked, saveRatings, saveFacts, saveDream, addTask, addDrawing, removeDrawing,
    openCard, doneQuest, addDiary, removeDiary,
    sparks, rank, setPin, checkPin, hasPin,
    exportJSON, importJSON, resetAll,
  };
})();
