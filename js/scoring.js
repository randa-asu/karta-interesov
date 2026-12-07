// Подсчёт: обычные правила, без ML. Всё прозрачно и пересчитывается из сохранённых ответов.
window.PO = window.PO || {};

PO.score = (function () {
  const THRESHOLD = 0.6; // источник «за» дорогу, если его значение не ниже 60%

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

  function roadFromSurvey(survey, road) {
    if (!survey) return null;
    const sn = sphereNorm(survey.answers);
    return avg(road.spheres.map((s) => sn[s]));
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
    const convergent = [interest, observation, facts].every((x) => x !== null && x >= THRESHOLD);
    return { interest, childSurvey: child, taskPref: tp, observation, facts, combined, convergent };
  }

  function waveSummary(wave, tasks) {
    const roads = {};
    PO.ROADS.forEach((r) => { roads[r.id] = sources(wave, tasks, r); });
    let leader = null;
    PO.ROADS.forEach((r) => {
      const c = roads[r.id].combined;
      if (c !== null && (!leader || c > roads[leader].combined)) leader = r.id;
    });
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

  return { THRESHOLD, sphereRaw, sphereNorm, norm, sources, waveSummary, signal, trend, divergence, recommend, taskPref };
})();
