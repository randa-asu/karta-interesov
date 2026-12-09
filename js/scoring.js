// Подсчёт: обычные правила, без ML. Всё прозрачно и пересчитывается из сохранённых ответов.
window.PO = window.PO || {};

PO.score = (function () {
  const THRESHOLD = 0.6; // источник «за» дорогу, если его значение не ниже 60%
  // Интерес ребёнка к дороге должен быть выше его же среднего по всей анкете. Иначе ребёнок,
  // который на всё отвечает «нравится», получил бы «Устойчиво» по всем дорогам сразу.
  const MARGIN = 0.05;
  const qNorm = (v) => (v + 1) / 3; // ответ -1..2 → 0..1

  // Сумма баллов по сфере: 5 вопросов, от -5 до 10.
  function sphereRaw(answers) {
    const out = {};
    PO.SPHERES.forEach((s) => { out[s.id] = 0; });
    if (!answers) return out;
    PO.QUESTIONS.forEach((q) => {
      const v = answers[q.n];
      if (typeof v === 'number') out[q.sphere] += v;
    });
    return out;
  }

  const norm = (raw) => Math.max(0, Math.min(1, (raw + 5) / 15));

  function sphereNorm(answers) {
    const raw = sphereRaw(answers);
    const out = {};
    Object.keys(raw).forEach((k) => { out[k] = norm(raw[k]); });
    return out;
  }

  const avg = (xs) => {
    const v = xs.filter((x) => typeof x === 'number' && !isNaN(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };

  // Интерес к дороге: взвешенное среднее по её вопросам (см. PO.ROADS[].questions).
  function roadFromSurvey(survey, road) {
    if (!survey || !survey.answers) return null;
    let sum = 0, wsum = 0;
    Object.entries(road.questions).forEach(([n, w]) => {
      const v = survey.answers[n];
      if (typeof v === 'number') { sum += qNorm(v) * w; wsum += w; }
    });
    return wsum ? sum / wsum : null;
  }

  // Среднее ребёнка по всей анкете - его личная «планка».
  function personalMean(survey) {
    if (!survey || !survey.answers) return null;
    return avg(Object.values(survey.answers).map(qNorm));
  }

  // Качество анкеты: всё одним ответом, слишком быстро, много непонятных вопросов.
  function surveyQuality(survey) {
    if (!survey || !survey.answers) return null;
    const vals = Object.values(survey.answers);
    const counts = {};
    vals.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
    const sameShare = vals.length ? Math.max(...Object.values(counts)) / vals.length : 0;
    const dontKnow = vals.length ? (counts[0] || 0) / vals.length : 0;
    const m = survey.meta || {};
    const flags = [];
    if (sameShare >= 0.75) flags.push(`${Math.round(sameShare * 100)}% ответов одинаковые - похоже, отвечал(а) не задумываясь или устал(а)`);
    if (dontKnow >= 0.4) flags.push(`«Не знаю» в ${Math.round(dontKnow * 100)}% вопросов - многое ребёнок ещё не пробовал, картина неполная`);
    if (m.medianMs && m.medianMs < 1500) flags.push(`в среднем ${(m.medianMs / 1000).toFixed(1)} с на вопрос - слишком быстро, чтобы прочитать`);
    if (m.unclear && m.unclear.length >= 3) flags.push(`непонятных вопросов: ${m.unclear.length} (№ ${m.unclear.join(', ')})`);
    return { sameShare, dontKnow, medianMs: m.medianMs || null, unclear: m.unclear || [], changed: m.changed || 0, flags, ok: !flags.length };
  }

  // Испытания: как часто ребёнок выбирает этот тип, когда его предлагают, и как ему понравилось.
  function taskPref(tasks, type) {
    const offered = tasks.filter((t) => (t.offered || []).includes(type)).length;
    const chosen = tasks.filter((t) => t.type === type && t.chosenFromDoors).length;
    const liked = tasks.filter((t) => t.type === type && typeof t.liked === 'number').map((t) => t.liked / 2);
    const share = offered ? chosen / offered : null;
    return avg([share, avg(liked)]);
  }

  function rating(wave, roadId, key) {
    const r = wave.ratings && wave.ratings[roadId];
    return r && typeof r[key] === 'number' ? (r[key] - 1) / 4 : null;
  }

  // Три источника по одной дороге в одном сезоне.
  function sources(wave, tasks, road) {
    const waveTasks = tasks.filter((t) => t.waveId === wave.id);
    const child = roadFromSurvey(wave.childSurvey, road);
    const tp = waveTasks.length ? taskPref(waveTasks, road.task) : null;
    let interest = null;
    if (child !== null && tp !== null) interest = 0.7 * child + 0.3 * tp;
    else interest = child !== null ? child : tp;

    const observation = avg([roadFromSurvey(wave.parentSurvey, road), rating(wave, road.id, 'like')]);
    const facts = rating(wave, road.id, 'can');
    const combined = avg([interest, observation, facts]);
    const pm = personalMean(wave.childSurvey);
    const standsOut = child === null || pm === null || child - pm >= MARGIN;
    const convergent = standsOut && [interest, observation, facts].every((x) => x !== null && x >= THRESHOLD);
    return { interest, childSurvey: child, personalMean: pm, standsOut, taskPref: tp, observation, facts, combined, convergent };
  }

  function waveSummary(wave, tasks) {
    const roads = {};
    PO.ROADS.forEach((r) => { roads[r.id] = sources(wave, tasks, r); });
    const ranked = PO.ROADS.map((r) => r.id).filter((id) => roads[id].combined !== null)
      .sort((a, b) => roads[b].combined - roads[a].combined);
    let leader = null;
    if (ranked.length) {
      const top = roads[ranked[0]];
      const second = ranked[1] ? roads[ranked[1]].combined : -1;
      if (top.combined - second >= 0.05 && top.standsOut) leader = ranked[0];
    }
    return { roads, leader };
  }

  // Сила сигнала по дороге за все сезоны.
  function signal(waves, tasks, roadId) {
    const measured = waves.filter((w) => w.childSurvey || w.parentSurvey);
    if (!measured.length) return { level: 'none', label: 'Нет данных' };
    if (measured.length === 1) {
      return { level: 'early', label: 'Пока рано' };
    }
    const road = PO.ROADS.find((r) => r.id === roadId);
    let streak = 0;
    for (let i = measured.length - 1; i >= 0; i--) {
      if (sources(measured[i], tasks, road).convergent) streak++;
      else break;
    }
    if (streak >= 3) return { level: 'strong', label: 'Устойчиво' };
    if (streak === 2) return { level: 'emerging', label: 'Намечается' };
    if (streak === 1) return { level: 'first', label: 'Первый сигнал' };
    return { level: 'weak', label: 'Пока не видно' };
  }

  function trend(waves, tasks, roadId) {
    const road = PO.ROADS.find((r) => r.id === roadId);
    return waves.map((w) => ({ label: w.label, value: sources(w, tasks, road).combined }));
  }

  // Где ребёнок и родитель видят сферу по-разному (разница 3+ балла из 15 возможных).
  function divergence(wave) {
    if (!wave.childSurvey || !wave.parentSurvey) return [];
    const c = sphereRaw(wave.childSurvey.answers);
    const p = sphereRaw(wave.parentSurvey.answers);
    return PO.SPHERES
      .map((s) => ({ sphere: s, child: c[s.id], parent: p[s.id], diff: c[s.id] - p[s.id] }))
      .filter((x) => Math.abs(x.diff) >= 3);
  }

  // Три карточки: две из любимых сфер, одна «загадочная» - из того, что пока меньше всего тянет.
  function recommend(kid) {
    const opened = kid.cards || {};
    const lastChild = [...kid.waves].reverse().find((w) => w.childSurvey);
    const sn = lastChild ? sphereNorm(lastChild.childSurvey.answers) : null;
    const order = PO.SPHERES.map((s) => s.id);
    const ranked = sn ? [...order].sort((a, b) => sn[b] - sn[a]) : order;

    const pick = (sphereId, used) =>
      PO.CARDS.find((c) => c.sphere === sphereId && !opened[c.id] && !used.includes(c.id)) ||
      PO.CARDS.find((c) => c.sphere === sphereId && !used.includes(c.id));

    const used = [];
    const out = [];
    for (const sid of ranked) {
      if (out.length >= 2) break;
      const c = pick(sid, used);
      if (c) { used.push(c.id); out.push({ card: c, why: sn ? 'liked' : 'new' }); }
    }
    const mysteryOrder = [...ranked].reverse();
    for (const sid of mysteryOrder) {
      const c = PO.CARDS.find((x) => x.sphere === sid && !opened[x.id] && !used.includes(x.id));
      if (c) { out.push({ card: c, why: 'mystery' }); break; }
    }
    if (out.length < 3) {
      const c = PO.CARDS.find((x) => !used.includes(x.id) && !out.some((o) => o.card.id === x.id));
      if (c) out.push({ card: c, why: 'mystery' });
    }
    return out;
  }

  // Для ребёнка: что сейчас нравится больше всего (выше личного среднего), что ещё мало пробовал(а).
  function kidInsight(answers) {
    const sn = sphereNorm(answers);
    const mean = avg(Object.values(sn));
    const top = PO.SPHERES.map((s) => s.id)
      .filter((id) => sn[id] >= 0.5 && sn[id] - mean >= MARGIN)
      .sort((a, b) => sn[b] - sn[a]).slice(0, 2);
    const zeros = {};
    PO.QUESTIONS.forEach((q) => { if (answers[q.n] === 0) zeros[q.sphere] = (zeros[q.sphere] || 0) + 1; });
    const untried = Object.keys(zeros).filter((id) => zeros[id] >= 3 && !top.includes(id)).sort((a, b) => zeros[b] - zeros[a])[0] || null;
    return { top, flat: !top.length, untried };
  }

  function taskStats(tasks, type, drawings) {
    const mine = tasks.filter((t) => t.type === type);
    const liked = avg(mine.filter((t) => typeof t.liked === 'number').map((t) => t.liked / 2));
    const answered = mine.filter((t) => typeof t.correct === 'boolean');
    const offered = tasks.filter((t) => (t.offered || []).includes(type)).length;
    const chosen = mine.filter((t) => t.chosenFromDoors).length;
    const ownDrawings = type === 'art' ? (drawings || []).filter((d) => d.prompt === 'Свой рисунок').length : 0;
    return { done: mine.length + ownDrawings, liked, answered: answered.length, correct: answered.filter((t) => t.correct).length, offered, chosen, ownDrawings };
  }

  return { taskStats, kidInsight, THRESHOLD, MARGIN, sphereRaw, sphereNorm, norm, sources, waveSummary, signal, trend, divergence, recommend, taskPref, roadFromSurvey, personalMean, surveyQuality };
})();
