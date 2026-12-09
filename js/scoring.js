// Подсчёт: обычные правила, без ML. Всё прозрачно и пересчитывается из сохранённых ответов.
// Версия 2 (консилиум 9.12.2026):
// - «Не знаю» - пропуск, а не низкий интерес;
// - четыре источника: интерес ребёнка, делает сам, видят родители, получается (с фактами);
// - сигнал «2 из последних 3 сезонов», а не серия подряд;
// - для родителей - слова («заметен / средний / пока не заметен»), а не проценты.
window.PO = window.PO || {};

PO.score = (function () {
  const THRESHOLD = 0.6; // источник «за» дорогу, если не ниже 60%
  const MARGIN = 0.1;    // интерес к дороге должен быть выше личного среднего ребёнка на 10 п.п.
  const qNorm = (v) => (v + 1) / 3; // ответ -1..2 → 0..1
  const avg = (xs) => {
    const v = xs.filter((x) => typeof x === 'number' && !isNaN(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const wavg = (pairs) => {
    let s = 0, w = 0;
    pairs.forEach(([v, wt]) => { if (typeof v === 'number' && !isNaN(v)) { s += v * wt; w += wt; } });
    return w ? s / w : null;
  };
  const known = (v) => typeof v === 'number' && v !== 0; // 0 = «не знаю»

  // Слова вместо процентов.
  function level(v) {
    if (v == null) return { key: 'none', word: 'мало данных' };
    if (v >= THRESHOLD) return { key: 'high', word: 'заметен' };
    if (v >= 0.4) return { key: 'mid', word: 'средний' };
    return { key: 'low', word: 'пока не заметен' };
  }

  // Браслет: среднее по сфере (с «не знаю» как серединой - это картинка, а не вывод).
  function sphereNorm(answers) {
    const out = {};
    PO.SPHERES.forEach((s) => {
      const vals = PO.QUESTIONS.filter((q) => q.sphere === s.id).map((q) => answers && answers[q.n]).filter((v) => typeof v === 'number');
      out[s.id] = vals.length ? avg(vals.map(qNorm)) : 1 / 3;
    });
    return out;
  }

  // Интерес к дороге по её вопросам. «Не знаю» пропускаем; если пропущено больше половины веса - данных мало.
  function roadDetail(answers, road) {
    if (!answers) return { value: null, knownShare: 0 };
    let sum = 0, wsum = 0, total = 0;
    Object.entries(road.questions).forEach(([n, w]) => {
      total += w;
      const v = answers[n];
      if (known(v)) { sum += qNorm(v) * w; wsum += w; }
    });
    const knownShare = total ? wsum / total : 0;
    // Значение есть, если отвечен хотя бы один главный вопрос (вес 2) или два обычных.
    return { value: wsum >= 2 ? sum / wsum : null, knownShare };
  }
  const roadFromSurvey = (survey, road) => (survey ? roadDetail(survey.answers, road).value : null);

  // Все анкеты родителей сезона (мама и папа - отдельно).
  function parentSurveys(wave) {
    const list = Object.values(wave.parentSurveys || {});
    if (list.length) return list;
    return wave.parentSurvey ? [wave.parentSurvey] : [];
  }

  // Личная планка ребёнка: среднее по всей анкете («не знаю» здесь - середина шкалы).
  // Нужна против «нравится всё»: дорога должна выделяться на фоне остальных ответов.
  function personalMean(survey) {
    if (!survey || !survey.answers) return null;
    return avg(PO.QUESTIONS.map((q) => survey.answers[q.n]).filter((v) => typeof v === 'number').map(qNorm));
  }

  // Качество анкеты: всё одним ответом, слишком быстро, много непонятных вопросов.
  function surveyQuality(survey) {
    if (!survey || !survey.answers) return null;
    const vals = PO.QUESTIONS.map((q) => survey.answers[q.n]).filter((v) => typeof v === 'number');
    const counts = {};
    vals.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
    const sameShare = vals.length ? Math.max(...Object.values(counts)) / vals.length : 0;
    const dontKnow = vals.length ? (counts[0] || 0) / vals.length : 0;
    const m = survey.meta || {};
    const unclear = (m.unclear || []).filter((n) => !(m.rechecked || []).includes(n));
    const flags = [];
    if (sameShare >= 0.75) flags.push(`${Math.round(sameShare * 100)}% ответов одинаковые - похоже, отвечал(а) не задумываясь или устал(а)`);
    if (dontKnow >= 0.4) flags.push('«Не знаю» почти на половину вопросов - многое ребёнок ещё не пробовал, картина неполная');
    if (m.medianMs && m.medianMs < 1500) flags.push(`в среднем ${(m.medianMs / 1000).toFixed(1)} с на вопрос - слишком быстро, чтобы прочитать`);
    if (unclear.length >= 3) flags.push(`непонятных вопросов: ${unclear.length}`);
    return { sameShare, dontKnow, medianMs: m.medianMs || null, unclear, changed: m.changed || 0, flags, ok: !flags.length };
  }

  // Испытания: «нравилось» по всем заданиям этого типа + доля выбора в свободных дверях.
  function taskPref(tasks, type) {
    const offered = tasks.filter((t) => (t.offered || []).includes(type)).length;
    const chosen = tasks.filter((t) => t.type === type && t.chosenFromDoors).length;
    const liked = tasks.filter((t) => t.type === type && typeof t.liked === 'number').map((t) => t.liked / 2);
    return avg([offered ? chosen / offered : null, avg(liked)]);
  }

  function taskStats(tasks, type, drawings) {
    const mine = tasks.filter((t) => t.type === type);
    const answered = mine.filter((t) => typeof t.correct === 'boolean');
    const ownDrawings = type === 'art' ? (drawings || []).filter((d) => d.prompt === 'Свой рисунок').length : 0;
    return {
      done: mine.length + ownDrawings,
      liked: avg(mine.filter((t) => typeof t.liked === 'number').map((t) => t.liked / 2)),
      answered: answered.length, correct: answered.filter((t) => t.correct).length,
      offered: tasks.filter((t) => (t.offered || []).includes(type)).length,
      chosen: mine.filter((t) => t.chosenFromDoors).length,
      ownDrawings,
    };
  }

  const rating = (wave, roadId, key) => {
    const r = wave.ratings && wave.ratings[roadId];
    return r && typeof r[key] === 'number' ? (r[key] - 1) / 4 : null;
  };
  const FREQ_V = [0, 1 / 3, 2 / 3, 1];
  const freq = (val) => { const i = ['Почти никогда', 'Иногда', 'Часто', 'Почти каждый день'].indexOf(val); return i >= 0 ? FREQ_V[i] : null; };
  const GRADE_V = [1, 0.7, 0.4, 0.15];
  function grade(val) {
    if (!val) return null;
    const i = PO.GRADE_LEVELS.indexOf(val);
    if (i >= 0) return GRADE_V[i];
    const n = parseFloat(String(val).replace(',', '.')); // старые записи «5», «4»
    return n >= 4.5 ? 1 : n >= 3.5 ? 0.7 : n >= 2.5 ? 0.4 : n > 0 ? 0.15 : null;
  }
  const ENG_V = [null, 0.2, 0.45, 0.7, 0.9, 1];

  // «Получается»: оценка родителя (главное) + школьная оценка (малый вес) + внешние подтверждения.
  function factsFor(wave, road) {
    const f = wave.facts || {};
    const tip = PO.ROAD_TIPS[road.id] || {};
    const gradeV = { math: grade(f.gradeMath), lang: avg([grade(f.gradeLang), grade(f.gradeEng)]), art: grade(f.gradeArt), nature: grade(f.gradeWorld) }[road.id];
    const eng = road.id === 'lang' ? ENG_V[PO.ENGLISH_LEVELS.indexOf(f.engLevel)] : null;
    const contest = tip.clubRe && f.contests && tip.clubRe.test(f.contests) ? 0.9 : null;
    return wavg([[rating(wave, road.id, 'can'), 2], [gradeV, 0.5], [eng, 1], [contest, 1]]);
  }

  // «Делает сам»: частота занятий без напоминаний, выбор в свободных дверях, свои рисунки, записи дневника.
  function doesFor(wave, kid, road, waveTasks) {
    const f = wave.facts || {};
    const st = taskStats(waveTasks, road.task, []);
    const share = st.offered ? st.chosen / st.offered : null;
    const until = nextWaveStart(kid, wave);
    const inWave = (iso) => iso >= wave.startedAt && (!until || iso < until);
    const own = road.id === 'art' ? (kid.drawings || []).filter((d) => d.prompt === 'Свой рисунок' && inWave(d.at)).length : 0;
    const diary = (kid.diary || []).filter((d) => (d.roads || []).includes(road.id) && inWave(d.at)).length;
    const club = (PO.ROAD_TIPS[road.id] || {}).clubRe && f.clubs && PO.ROAD_TIPS[road.id].clubRe.test(f.clubs) ? 0.8 : null;
    return wavg([[freq(f[road.does]), 2], [share, 1], [own ? Math.min(1, 0.5 + own * 0.15) : null, 1], [diary ? Math.min(1, 0.5 + diary * 0.2) : null, 1], [club, 1]]);
  }

  function nextWaveStart(kid, wave) {
    const i = kid.waves.findIndex((w) => w.id === wave.id);
    return i >= 0 && kid.waves[i + 1] ? kid.waves[i + 1].startedAt : null;
  }

  // Источники по одной дороге в одном сезоне.
  function sources(wave, kid, road) {
    const waveTasks = (kid.tasks || []).filter((t) => t.waveId === wave.id);
    const det = wave.childSurvey ? roadDetail(wave.childSurvey.answers, road) : { value: null, knownShare: 0 };
    const child = det.value;
    const tp = waveTasks.length ? taskPref(waveTasks, road.task) : null;
    // Если анкета есть, но по дороге почти одни «не знаю» - интерес неизвестен (двух заданий мало для вывода).
    let interest = null;
    if (child !== null && tp !== null) interest = 0.7 * child + 0.3 * tp;
    else if (child !== null) interest = child;
    else if (!wave.childSurvey) interest = tp;
    const parentRoad = avg(parentSurveys(wave).map((s) => roadFromSurvey(s, road)));
    const observation = avg([parentRoad, rating(wave, road.id, 'like')]);
    const does = doesFor(wave, kid, road, waveTasks);
    const adults = avg([observation, does]);
    const facts = factsFor(wave, road);
    const combined = avg([interest, adults, facts]);
    const pm = personalMean(wave.childSurvey);
    const standsOut = child === null || pm === null || child - pm >= MARGIN;
    const convergent = standsOut && [interest, adults, facts].every((x) => x !== null && x >= THRESHOLD);
    return {
      interest, childSurvey: child, unknown: !!wave.childSurvey && child === null, personalMean: pm, standsOut, taskPref: tp,
      observation, does, adults, facts, combined, convergent,
    };
  }

  const measuredWaves = (kid) => kid.waves.filter((w) => w.childSurvey || w.parentSurvey || Object.keys(w.parentSurveys || {}).length);

  // Сила сигнала: сколько из последних трёх сезонов все источники совпали.
  function signal(kid, roadId) {
    const measured = measuredWaves(kid);
    if (!measured.length) return { level: 'none', label: 'Нет данных' };
    if (measured.length === 1) return { level: 'early', label: 'Пока рано' };
    const road = PO.ROADS.find((r) => r.id === roadId);
    const conv = measured.map((w) => sources(w, kid, road).convergent);
    const last3 = conv.slice(-3).filter(Boolean).length;
    const total = conv.filter(Boolean).length;
    if (measured.length >= 3 && last3 >= 2 && total >= 3) return { level: 'strong', label: 'Устойчиво' };
    if (last3 >= 2) return { level: 'emerging', label: 'Намечается' };
    if (conv[conv.length - 1]) return { level: 'first', label: 'Первый сигнал' };
    return { level: 'weak', label: 'Пока не видно' };
  }

  // Лидер - только среди дорог с сигналом «Намечается» или «Устойчиво» и с заметным отрывом.
  function waveSummary(wave, kid) {
    const roads = {};
    PO.ROADS.forEach((r) => { roads[r.id] = sources(wave, kid, r); });
    const strong = PO.ROADS.filter((r) => ['emerging', 'strong'].includes(signal(kid, r.id).level) && roads[r.id].combined != null)
      .sort((a, b) => roads[b.id].combined - roads[a.id].combined);
    let leader = null;
    if (strong.length === 1) leader = strong[0].id;
    else if (strong.length > 1 && roads[strong[0].id].combined - roads[strong[1].id].combined >= 0.1) leader = strong[0].id;
    return { roads, leader };
  }

  function trend(kid, roadId) {
    const road = PO.ROADS.find((r) => r.id === roadId);
    return kid.waves.map((w) => ({ label: w.label, value: sources(w, kid, road).combined }));
  }

  // Темы для разговора: конкретные вопросы, где ребёнок и родители ответили по-разному (на 2 шага и больше).
  function questionDiffs(wave) {
    const ps = parentSurveys(wave);
    if (!wave.childSurvey || !ps.length) return [];
    const out = [];
    PO.QUESTIONS.forEach((q) => {
      const c = wave.childSurvey.answers[q.n];
      const p = avg(ps.map((s) => s.answers[q.n]));
      if (typeof c !== 'number' || p == null) return;
      if (Math.abs(c - p) >= 2) out.push({ q, child: c, parent: Math.round(p), diff: c - p });
    });
    return out.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 5);
  }

  // Что ребёнок сам сказал: вопросы с «очень нравится» (или «нравится», если «очень» нет).
  function kidInsight(answers) {
    const pick = (v) => PO.QUESTIONS.filter((q) => answers[q.n] === v).map((q) => q.text);
    let loves = pick(2), strength = 'очень';
    if (!loves.length) { loves = pick(1); strength = ''; }
    const sn = sphereNorm(answers);
    const mean = avg(Object.values(sn));
    const top = PO.SPHERES.map((s) => s.id).filter((id) => sn[id] >= 0.5 && sn[id] - mean >= 0.05).sort((a, b) => sn[b] - sn[a]).slice(0, 2);
    const zeros = {};
    PO.QUESTIONS.forEach((q) => { if (answers[q.n] === 0) zeros[q.sphere] = (zeros[q.sphere] || 0) + 1; });
    const untried = Object.keys(zeros).filter((id) => zeros[id] >= 2 && !top.includes(id)).sort((a, b) => zeros[b] - zeros[a])[0] || null;
    return { loves: loves.slice(0, 3), strength, top, flat: !loves.length, untried };
  }

  // Три карточки: две из любимых сфер + «сюрприз» из того, что ребёнок ещё не пробовал (не из нелюбимого).
  function recommend(kid) {
    const opened = kid.cards || {};
    const lastChild = [...kid.waves].reverse().find((w) => w.childSurvey);
    const answers = lastChild ? lastChild.childSurvey.answers : null;
    const sn = answers ? sphereNorm(answers) : null;
    const order = PO.SPHERES.map((s) => s.id);
    const ranked = sn ? [...order].sort((a, b) => sn[b] - sn[a]) : order;
    const pick = (sid, used) =>
      PO.CARDS.find((c) => c.sphere === sid && !opened[c.id] && !used.includes(c.id)) ||
      PO.CARDS.find((c) => c.sphere === sid && !used.includes(c.id));
    const used = [];
    const out = [];
    for (const sid of ranked) {
      if (out.length >= 2) break;
      const c = pick(sid, used);
      if (c) { used.push(c.id); out.push({ card: c, why: sn ? 'liked' : 'new' }); }
    }
    const top2 = ranked.slice(0, 2);
    const ins = answers ? kidInsight(answers) : null;
    const surpriseOrder = [ins && ins.untried, ranked[3], ranked[2], ranked[4]].filter((x) => x && !top2.includes(x));
    for (const sid of surpriseOrder) {
      const c = PO.CARDS.find((x) => x.sphere === sid && !opened[x.id] && !used.includes(x.id));
      if (c) { out.push({ card: c, why: 'surprise' }); break; }
    }
    return out;
  }

  // «Нравилось» в заданиях - словами ребёнка.
  const likedWord = (v) => (v == null ? '-' : v >= 0.75 ? 'очень' : v >= 0.4 ? 'нормально' : 'скучно');

  return {
    likedWord, THRESHOLD, MARGIN, level, sphereNorm, roadFromSurvey, roadDetail, parentSurveys, personalMean, surveyQuality,
    taskPref, taskStats, sources, signal, waveSummary, trend, questionDiffs, kidInsight, recommend, measuredWaves,
  };
})();
