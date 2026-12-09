// Интерфейс: детский режим и родительский режим. Маршруты через #hash, без сервера.
(function () {
  const S = PO.store;
  const SC = PO.score;
  const root = document.getElementById('app');

  // ---------- Утилиты ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  const pct = (x) => (x == null ? '-' : Math.round(x * 100) + '%');
  const sphere = (id) => PO.SPHERES.find((s) => s.id === id);
  const card = (id) => PO.CARDS.find((c) => c.id === id);
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const $ = (sel, el = root) => el.querySelector(sel);
  const $$ = (sel, el = root) => [...el.querySelectorAll(sel)];
  const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

  PO.toast = function (text) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = text;
    t.className = 'toast show';
    clearTimeout(t._h);
    t._h = setTimeout(() => { t.className = 'toast'; }, 2600);
  };

  // Своё окно подтверждения вместо confirm(): не блокирует страницу.
  function ask(text, yesLabel, onYes) {
    const m = document.createElement('div');
    m.className = 'modal-wrap';
    m.innerHTML = `<div class="modal"><p>${esc(text)}</p>
      <div class="row gap"><button class="btn ghost" data-no>Отмена</button><button class="btn danger" data-yes>${esc(yesLabel)}</button></div></div>`;
    document.body.appendChild(m);
    m.querySelector('[data-no]').onclick = () => m.remove();
    m.querySelector('[data-yes]').onclick = () => { m.remove(); onYes(); };
  }

  function celebrate() {
    const box = document.createElement('div');
    box.className = 'confetti';
    const colors = PO.SPHERES.map((s) => s.color);
    for (let i = 0; i < 40; i++) {
      const p = document.createElement('i');
      p.style.left = Math.random() * 100 + 'vw';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = Math.random() * 0.4 + 's';
      p.style.transform = `rotate(${Math.random() * 360}deg)`;
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 2400);
  }

  // ---------- Графика ----------
  // Браслет сезона: 7 бусин по сферам, чем больше нравится - тем крупнее.
  function braceletSVG(norms, size = 240) {
    const c = size / 2, R = size * 0.34;
    const n = PO.SPHERES.length;
    let defs = '', beads = '';
    PO.SPHERES.forEach((s, i) => {
      defs += `<radialGradient id="g-${s.id}-${size}" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#fff" stop-opacity=".85"/><stop offset="35%" stop-color="${s.color}"/><stop offset="100%" stop-color="${s.color}" stop-opacity=".85"/></radialGradient>`;
    });
    for (let i = 0; i < n * 3; i++) {
      const a = (i / (n * 3)) * Math.PI * 2 - Math.PI / 2;
      if (i % 3 === 0) continue;
      beads += `<circle cx="${c + R * Math.cos(a)}" cy="${c + R * Math.sin(a)}" r="${size * 0.018}" fill="#d8cfc0"/>`;
    }
    PO.SPHERES.forEach((s, i) => {
      const a = ((i * 3) / (n * 3)) * Math.PI * 2 - Math.PI / 2;
      const v = norms ? norms[s.id] : 0.5;
      const r = size * (0.05 + 0.065 * v);
      const x = c + R * Math.cos(a), y = c + R * Math.sin(a);
      beads += `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#g-${s.id}-${size})" stroke="rgba(0,0,0,.08)"/>`;
      beads += `<text x="${x}" y="${y + r * 0.35}" font-size="${r * 0.95}" text-anchor="middle">${s.emoji}</text>`;
    });
    return `<svg class="bracelet" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Браслет интересов">
      <defs>${defs}</defs><circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke="#c9bda9" stroke-width="2"/>${beads}</svg>`;
  }

  function sparkline(points, color, w = 140, h = 40) {
    const vals = points.filter((p) => p.value != null);
    if (vals.length < 2) return `<span class="muted small">график появится со 2-го сезона</span>`;
    const step = w / (points.length - 1 || 1);
    const xy = points.map((p, i) => (p.value == null ? null : [i * step, h - 4 - p.value * (h - 8)])).filter(Boolean);
    return `<svg class="spark" viewBox="-4 0 ${w + 8} ${h}" width="${w}" height="${h}"><polyline fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${xy.map((p) => p.join(',')).join(' ')}"/>${xy.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${color}"/>`).join('')}</svg>`;
  }

  function trendChart(kid) {
    const waves = kid.waves;
    if (waves.length < 2) return '';
    const w = 640, h = 220, padL = 36, padB = 34, padT = 12;
    const step = (w - padL - 16) / (waves.length - 1);
    let lines = '', grid = '';
    [0, 0.25, 0.5, 0.75, 1].forEach((g) => {
      const y = padT + (1 - g) * (h - padT - padB);
      grid += `<line x1="${padL}" x2="${w - 8}" y1="${y}" y2="${y}" class="grid"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end" class="axis">${g * 100}</text>`;
    });
    const t = SC.THRESHOLD;
    const ty = padT + (1 - t) * (h - padT - padB);
    grid += `<line x1="${padL}" x2="${w - 8}" y1="${ty}" y2="${ty}" class="threshold"/>`;
    waves.forEach((wv, i) => {
      const anchor = i === 0 ? 'start' : i === waves.length - 1 ? 'end' : 'middle';
      grid += `<text x="${padL + i * step}" y="${h - 12}" text-anchor="${anchor}" class="axis">${esc(wv.label.replace(', ', ' · '))}</text>`;
    });
    PO.ROADS.forEach((r) => {
      const pts = SC.trend(waves, kid.tasks, r.id)
        .map((p, i) => (p.value == null ? null : [padL + i * step, padT + (1 - p.value) * (h - padT - padB)]))
        .filter(Boolean);
      if (!pts.length) return;
      lines += `<polyline fill="none" stroke="${r.color}" stroke-width="3" ${r.spare ? 'stroke-dasharray="6 5"' : ''} points="${pts.map((p) => p.join(',')).join(' ')}"/>`;
      lines += pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${r.color}"/>`).join('');
    });
    const legend = PO.ROADS.map((r) => `<span class="legend"><i style="background:${r.color}"></i>${esc(r.name)}</span>`).join('');
    return `<section class="panel"><h3>Как менялось по сезонам</h3>
      <p class="muted small">Среднее трёх источников по каждой дороге. Пунктир - порог 60%.</p>
      <div class="chart-wrap"><svg viewBox="0 0 ${w} ${h}" class="chart">${grid}${lines}</svg></div><div class="legends">${legend}</div></section>`;
  }

  // ---------- Рисовалка ----------
  function mountCanvas(container, onDone) {
    const colors = ['#1f1d1a', '#e63946', '#f4a261', '#ffd23f', '#2a9d8f', '#3b6fb6', '#9b59b6', '#8d5a3b', '#ff8fab', '#ffffff'];
    container.innerHTML = `
      <div class="draw-tools">
        ${colors.map((c, i) => `<button class="swatch${i === 0 ? ' on' : ''}" data-c="${c}" style="background:${c}" aria-label="цвет"></button>`).join('')}
        <span class="sep"></span>
        <button class="tool on" data-s="4">тонко</button><button class="tool" data-s="10">толсто</button><button class="tool" data-s="24">кисть</button>
        <span class="sep"></span>
        <button class="tool" data-undo>↩︎</button><button class="tool" data-clear>🗑️</button>
      </div>
      <canvas class="draw"></canvas>
      <div class="row gap center"><button class="btn primary" data-done>Готово! 🎉</button></div>`;
    const cv = container.querySelector('canvas');
    const ctx = cv.getContext('2d');
    const ratio = window.devicePixelRatio || 1;
    const W = Math.min(container.clientWidth, 720);
    const room = window.innerHeight - container.getBoundingClientRect().top - 150;
    const H = Math.max(240, Math.min(Math.round(W * 0.7), room));
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    cv.width = W * ratio; cv.height = H * ratio;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    let color = colors[0], width = 4, drawing = false, last = null, dirty = false;
    const history = [];
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', (e) => {
      drawing = true; last = pos(e); cv.setPointerCapture(e.pointerId);
      history.push(ctx.getImageData(0, 0, cv.width, cv.height)); if (history.length > 25) history.shift();
      ctx.beginPath(); ctx.fillStyle = color; ctx.arc(last[0], last[1], width / 2, 0, Math.PI * 2); ctx.fill(); dirty = true;
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
      last = p;
    });
    const stop = () => { drawing = false; };
    cv.addEventListener('pointerup', stop); cv.addEventListener('pointercancel', stop);
    container.querySelectorAll('.swatch').forEach((b) => b.onclick = () => {
      color = b.dataset.c; container.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on')); b.classList.add('on');
    });
    container.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => {
      width = +b.dataset.s; container.querySelectorAll('[data-s]').forEach((x) => x.classList.remove('on')); b.classList.add('on');
    });
    container.querySelector('[data-undo]').onclick = () => { const d = history.pop(); if (d) ctx.putImageData(d, 0, 0); };
    container.querySelector('[data-clear]').onclick = () => {
      history.push(ctx.getImageData(0, 0, cv.width, cv.height));
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    };
    container.querySelector('[data-done]').onclick = () => {
      if (!dirty) return onDone(null);
      const out = document.createElement('canvas');
      out.width = 480; out.height = Math.round(480 * H / W);
      const o = out.getContext('2d');
      o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
      o.drawImage(cv, 0, 0, out.width, out.height);
      onDone(out.toDataURL('image/jpeg', 0.72));
    };
  }

  // =====================================================================
  // ДЕТСКИЙ РЕЖИМ
  // =====================================================================
  const AVATARS = ['🦊', '🐼', '🦁', '🐸', '🐙', '🦉', '🐢', '🦄', '🐳', '🐝', '🐧', '🦖'];

  function childHeader(p, back) {
    const s = S.sparks();
    const r = S.rank(s);
    const prog = r.next ? Math.round(((s - r.min) / (r.next.min - r.min)) * 100) : 100;
    return `<header class="kid-head">
      ${back ? `<a class="back" href="#/">←</a>` : ''}
      <a class="avatar" href="#/profiles" title="Сменить игрока">${esc(p.avatar)}</a>
      <div class="who"><b>${esc(p.name)}</b><span>${r.emoji} ${r.title}</span>
        <div class="rankbar"><i style="width:${prog}%"></i></div>
        <small>✨ ${s} искр${r.next ? ` · до звания «${r.next.title}» ещё ${r.next.min - s}` : ' · высшее звание!'}</small></div>
    </header>`;
  }

  // Текст под пол активного ребёнка: «сам(а)» → «сама» / «сам». Если пол не указан - как есть.
  function gtext(html) {
    const p = S.active();
    if (!p || !p.gender) return html;
    return html.replace(/\(а\)/g, p.gender === 'f' ? 'а' : '');
  }
  const GENDERS = [['f', 'Девочка'], ['m', 'Мальчик']];

  const views = {};

  views.onboarding = {
    html: () => `
      <div class="screen narrow">
        <div class="hero"><div class="big-emoji">🧭</div><h1>Карта интересов</h1>
        <p class="lead">Игра-экспедиция: узнаём, что ребёнку нравится, знакомимся с профессиями и смотрим, как интересы меняются со временем.</p></div>
        <form class="panel" id="f">
          <h3>Кто будет исследователем?</h3>
          <label>Имя<input name="name" required maxlength="30" placeholder="Например, Алиса"></label>
          <div class="label">Выбери аватар</div>
          <div class="avatars">${AVATARS.map((a, i) => `<label class="av"><input type="radio" name="avatar" value="${a}" ${i === 0 ? 'checked' : ''}><span>${a}</span></label>`).join('')}</div>
          <div class="label">Кто ты?</div>
          <div class="chips">${GENDERS.map(([v, l]) => `<label class="chipbox"><input type="radio" name="gender" value="${v}" required><span>${l}</span></label>`).join('')}</div>
          <div class="row gap">
            <label>Класс<select name="grade">${[1, 2, 3, 4, 5, 6].map((g) => `<option ${g === 3 ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
            <label>Год рождения<input name="birthYear" type="number" min="2010" max="2022" placeholder="2017"></label>
          </div>
          <button class="btn primary big">Начать экспедицию →</button>
        </form>
        <p class="center muted small">Ответы хранятся в этом браузере${PO.sync.status().enabled ? ' и в закрытом репозитории семьи' : ''}.<br><a href="#/parent/settings">Восстановить из резервной копии</a></p>
      </div>`,
    mount: () => {
      $('#f').onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        S.addProfile({ name: f.get('name').trim(), avatar: f.get('avatar'), gender: f.get('gender'), grade: +f.get('grade'), birthYear: +f.get('birthYear') || null });
        S.currentWave();
        go('#/');
      };
    },
  };

  views.profiles = {
    html: () => `
      <div class="screen narrow"><h1 class="center">Кто играет?</h1>
        <div class="profiles">${S.state.profiles.map((p) => `<button class="profile" data-id="${p.id}"><span>${esc(p.avatar)}</span>${esc(p.name)}</button>`).join('')}</div>
        <p class="center muted small">Добавить ребёнка можно в разделе для родителей.</p></div>`,
    mount: () => $$('.profile').forEach((b) => b.onclick = () => { S.setActive(b.dataset.id); go('#/'); }),
  };

  views.home = {
    html: () => {
      const p = S.active();
      const k = S.kid();
      const w = S.currentWave();
      const waveTasks = k.tasks.filter((t) => t.waveId === w.id).length;
      const opened = Object.keys(k.cards).length;
      const stars = Object.values(k.cards).reduce((a, c) => a + Object.keys(c.quests || {}).length, 0);
      const bracelets = k.waves.filter((x) => x.childSurvey).length;
      const tile = (href, emoji, title, sub, extra = '') => `<a class="tile ${extra}" href="${href}"><span class="t-emoji">${emoji}</span><b>${title}</b><small>${sub}</small></a>`;
      return `<div class="screen">${childHeader(p)}
        ${p.gender ? '' : `<div class="panel soft center"><b>Кто ты?</b> <span class="muted small">Чтобы правильно к тебе обращаться</span>
          <div class="chips center">${GENDERS.map(([v, l]) => `<button class="chipbox btn-gender" data-gender="${v}"><span>${l}</span></button>`).join('')}</div></div>`}
        <p class="season">Сезон «${esc(w.label)}»</p>
        <div class="tiles">
          ${tile('#/survey', '🧭', 'Анкета-путешествие', w.childSurvey ? 'Пройдена в этом сезоне ✓' : '35 вопросов о том, что тебе нравится', w.childSurvey ? 'done' : 'hot')}
          ${(() => { const plan = S.expedition().plan; const n = k.tasks.filter((t) => t.waveId === w.id && t.mode === 'expedition').length; return n >= plan.length
            ? tile('#/tasks', '🚪', 'Испытания', `Экспедиция пройдена ✓ · свободные двери${waveTasks > n ? ` (${waveTasks - n})` : ''}`, 'done')
            : tile('#/tasks', '🗺️', 'Экспедиция сезона', n ? `Пройдено ${n} из ${plan.length} - продолжим?` : `${plan.length} заданий: загадки, слова, рисование, природа`, w.childSurvey ? 'hot' : ''); })()}
          ${tile('#/album', '🃏', 'Альбом профессий', `Открыто ${opened} из ${PO.CARDS.length} · ⭐ ${stars}`)}
          ${tile('#/dream', '💫', 'Кем я хочу быть', w.dream ? `Сейчас: ${esc(w.dream.job)}` : 'Расскажи о своей мечте')}
          ${tile('#/bracelets', '📿', 'Мои браслеты', bracelets ? `Собрано: ${bracelets}` : 'Появится после анкеты')}
          ${tile('#/gallery', '🖼️', 'Мои рисунки', `${k.drawings.length} шт.`)}
        </div>
        <footer class="kid-foot"><a href="#/parent">🔒 Для родителей</a></footer></div>`;
    },
  };

  views.home.mount = () => {
    $$('[data-gender]').forEach((b) => b.onclick = () => { S.updateProfile(S.active().id, { gender: b.dataset.gender }); PO.log('gender_set', { gender: b.dataset.gender }); render(); });
  };

  // Что ребёнок видит после анкеты: без цифр и без школ - что сейчас нравится и какие профессии с этим связаны.
  function kidResult(answers) {
    const ins = SC.kidInsight(answers);
    const ph = (id) => sphere(id).kid;
    const main = ins.flat
      ? 'Тебе нравится очень многое - это здорово! Пробуй разное, а через полгода посмотрим снова.'
      : ins.top.length === 1
        ? `Сейчас тебе больше всего нравится ${ph(ins.top[0])}.`
        : `Сейчас тебе больше всего нравится ${ph(ins.top[0])}, а ещё - ${ph(ins.top[1])}.`;
    const untried = ins.untried ? `<p class="small">А про «${sphere(ins.untried).name}» ты часто отвечал(а) «не знаю». Может, попробовать что-то новое оттуда?</p>` : '';
    const rec = SC.recommend(S.kid());
    return `<div class="kid-result"><p class="lead">${main}</p>${untried}
      <h3>Профессии, где это пригождается</h3>
      <div class="cards-grid">${rec.map((r) => cardTile(r.card, S.kid(), r.why === 'mystery' ? '✨ загадочная' : '')).join('')}</div>
      <p class="muted small">Открой карточку - там задания: поговорить со взрослым и попробовать самому.</p></div>`;
  }

  // ---------- Анкета ребёнка ----------
  let survey = null;
  views.survey = {
    enter: () => {
      const w = S.currentWave();
      const d = w.childDraft;
      survey = d && !w.childSurvey
        ? { i: d.i, answers: d.answers, times: d.times || {}, unclear: d.unclear || [], changed: d.changed || 0, startedAt: Date.now() - (d.ms || 0), resumed: true }
        : { i: 0, answers: {}, times: {}, unclear: [], changed: 0, startedAt: Date.now() };
      if (!w.childSurvey) PO.log(survey.resumed ? 'survey_resume' : 'survey_start', survey.resumed ? { atQ: PO.QUESTIONS[survey.i].n } : {});
    },
    leave: () => {
      if (survey && !survey.done && Object.keys(survey.answers).length) {
        PO.log('survey_abandon', { atQ: PO.QUESTIONS[survey.i].n, answered: Object.keys(survey.answers).length, ms: Date.now() - survey.startedAt });
      }
    },
    html: () => {
      const p = S.active();
      const w = S.currentWave();
      if (w.childSurvey && !survey.done) {
        return `<div class="screen narrow">${childHeader(p, true)}
          <div class="panel center"><h2>Анкета этого сезона уже пройдена 🎉</h2>
          ${braceletSVG(SC.sphereNorm(w.childSurvey.answers))}
          ${kidResult(w.childSurvey.answers)}
          <p>Новая анкета будет в следующем сезоне - примерно через полгода. Тогда сравним браслеты!</p>
          <a class="btn primary" href="#/bracelets">Мои браслеты</a></div></div>`;
      }
      if (survey.done) {
        const norms = SC.sphereNorm(w.childSurvey.answers);
        return `<div class="screen narrow">${childHeader(p, true)}
          <div class="panel center"><h2>Ура! Новый браслет сезона</h2>
          ${braceletSVG(norms, 280)}
          <p class="muted small">Бусины покрупнее - то, что тебе сейчас нравится больше всего.</p>
          <p class="plus">+${PO.SPARKS.survey} ✨</p>
          ${kidResult(w.childSurvey.answers)}
          <p>Через полгода соберём новый браслет и посмотрим, что изменилось.</p>
          <div class="row gap center"><a class="btn primary" href="#/album">Весь альбом профессий</a><a class="btn ghost" href="#/">На главную</a></div></div></div>`;
      }
      const q = PO.QUESTIONS[survey.i];
      const cur = survey.answers[q.n];
      return `<div class="screen narrow">${childHeader(p, true)}
        <div class="progress"><i style="width:${(survey.i / PO.QUESTIONS.length) * 100}%"></i></div>
        <p class="muted center small">Вопрос ${survey.i + 1} из ${PO.QUESTIONS.length}${survey.resumed && survey.i > 0 && !Object.keys(survey.times).some((n) => +n > PO.QUESTIONS[survey.i].n) ? ' · продолжаем, где остановились' : ''}</p>
        <div class="panel question">
          <div class="q-emoji">${q.emoji}</div>
          <p class="q-lead">Тебе нравится…</p>
          <h2 class="q-text">${esc(q.text)}?</h2>
        </div>
        <div class="answers">${PO.ANSWERS.map((a) => `<button class="answer ${cur === a.v ? 'on' : ''}" data-v="${a.v}"><span>${a.emoji}</span>${a.label}</button>`).join('')}</div>
        <div class="row between">${survey.i > 0 ? '<button class="btn ghost" data-prev>← Назад</button>' : '<span></span>'}<span class="muted small">Здесь нет правильных ответов</span></div>
        <p class="center"><button class="link unclear" data-unclear>🤔 Непонятный вопрос</button></p>
      </div>`;
    },
    mount: () => {
      if (survey.done || !$('.answer')) return;
      const q = PO.QUESTIONS[survey.i];
      const shownAt = Date.now();
      const prev = $('[data-prev]');
      if (prev) prev.onclick = () => { PO.log('survey_back', { fromQ: q.n }); survey.i--; render(); };
      const unclear = $('[data-unclear]');
      if (unclear) unclear.onclick = () => {
        PO.log('q_unclear', { q: q.n, sphere: q.sphere });
        if (!survey.unclear.includes(q.n)) survey.unclear.push(q.n);
        unclear.disabled = true;
        PO.toast('Спасибо! Запомнили, что вопрос непонятный. Выбери ответ, который ближе, или «Не знаю».');
      };
      let picked = false;
      $$('.answer').forEach((b) => b.onclick = () => {
        if (picked) return;
        picked = true;
        const prevV = survey.answers[q.n];
        survey.answers[q.n] = +b.dataset.v;
        PO.log('answer', { q: q.n, sphere: q.sphere, v: +b.dataset.v, ms: Date.now() - shownAt, ...(prevV !== undefined ? { changedFrom: prevV } : {}) });
        survey.times[q.n] = Date.now() - shownAt;
        if (prevV !== undefined && prevV !== +b.dataset.v) survey.changed++;
        b.classList.add('on');
        setTimeout(() => {
          if (survey.i < PO.QUESTIONS.length - 1) {
            survey.i++;
            S.saveDraft({ i: survey.i, answers: survey.answers, times: survey.times, unclear: survey.unclear, changed: survey.changed, ms: Date.now() - survey.startedAt });
            render();
          } else {
            const ts = Object.values(survey.times).sort((a, b) => a - b);
            S.saveSurvey('child', survey.answers, {
              ms: Date.now() - survey.startedAt, medianMs: ts[Math.floor(ts.length / 2)] || null,
              unclear: survey.unclear, changed: survey.changed,
            });
            PO.log('survey_done', { ms: Date.now() - survey.startedAt });
            survey.done = true; celebrate(); render();
          }
        }, 180);
      });
    },
  };

  // ---------- Испытания: экспедиция сезона + свободные двери ----------
  // Экспедиция: 8 заданий, по 2 каждого типа - одинаково для всех сфер, чтобы было с чем сравнивать.
  // Свободные двери: ребёнок выбирает сам - это мера интереса (что выбирает, когда можно любое).
  // «Понравилось?» спрашиваем ДО показа правильного ответа, чтобы оценка не зависела от успеха.
  let quest = null;
  const ROUNDS = 6;
  function pickTask(type) {
    const k = S.kid();
    const done = new Set(k.tasks.map((t) => t.taskId));
    const pool = PO.TASKS.filter((t) => t.type === type && !quest.used.includes(t.id));
    const fresh = pool.filter((t) => !done.has(t.id));
    const list = fresh.length ? fresh : pool.length ? pool : PO.TASKS.filter((t) => t.type === type);
    return list[Math.floor(Math.random() * list.length)];
  }
  function newDoors() { return shuffle(Object.keys(PO.TASK_TYPES)).slice(0, 3); }
  function expTasks() { const w = S.currentWave(); return S.kid().tasks.filter((t) => t.waveId === w.id && t.mode === 'expedition'); }
  function expState() { const plan = S.expedition().plan; const n = expTasks().length; return { plan, n, total: plan.length, done: n >= plan.length }; }

  function startTask(type) {
    quest.type = type;
    quest.task = pickTask(type);
    quest.used.push(quest.task.id);
    quest.correct = null; quest.drawingId = null; quest.choice = null;
    quest.order = quest.task.options ? shuffle(quest.task.options.map((_, i) => i)) : null;
    quest.phase = 'task';
    quest.taskAt = Date.now();
  }
  function startExpStep() {
    const e = expState();
    if (e.done) { quest.phase = 'expdone'; return; }
    startTask(e.plan[e.n]);
    PO.log('exp_task', { step: e.n + 1, type: quest.type, taskId: quest.task.id });
  }
  function advance() {
    quest.task = null;
    if (quest.mode === 'exp') {
      if (expState().done) { quest.phase = 'expdone'; PO.log('expedition_done', { ms: Date.now() - quest.startedAt }); celebrate(); }
      else startExpStep();
      return;
    }
    quest.round++;
    if (quest.round >= ROUNDS) { quest.phase = 'done'; PO.log('tasks_done', { ms: Date.now() - quest.startedAt }); celebrate(); }
    else { quest.phase = 'doors'; quest.offered = newDoors(); }
  }

  views.tasks = {
    enter: () => {
      const e = expState();
      quest = { mode: e.done ? 'free' : 'exp', round: 0, phase: 'doors', offered: newDoors(), used: [], earned: 0, startedAt: Date.now() };
      PO.log(e.done ? 'tasks_start' : 'expedition_resume', e.done ? {} : { step: e.n + 1 });
      if (!e.done) startExpStep();
    },
    leave: () => {
      if (quest && !['done', 'expdone'].includes(quest.phase)) PO.log('tasks_abandon', { mode: quest.mode, round: quest.round, phase: quest.phase, taskId: quest.task ? quest.task.id : null });
    },
    html: () => {
      const p = S.active();
      const head = childHeader(p, true);
      if (quest.phase === 'expdone') {
        return `<div class="screen narrow">${head}<div class="panel center"><div class="big-emoji">🗺️</div>
          <h2>Экспедиция сезона пройдена!</h2><p>Ты попробовал(а) все четыре двери: загадки, слова, рисование и природу.</p>
          <p>Теперь открыты <b>свободные двери</b> - выбирай любые, сколько хочешь.</p>
          <div class="row gap center"><button class="btn primary" data-free>Свободные двери</button><a class="btn ghost" href="#/">На главную</a></div></div></div>`;
      }
      if (quest.phase === 'done') {
        return `<div class="screen narrow">${head}<div class="panel center"><div class="big-emoji">🏆</div>
          <h2>Испытания пройдены!</h2><p>Ты открыл(а) ${quest.earned} ${quest.earned === 1 ? 'дверь' : quest.earned < 5 ? 'двери' : 'дверей'}.</p>
          <p class="plus">+${quest.earned * PO.SPARKS.task} ✨</p>
          <div class="row gap center"><button class="btn primary" data-again>Ещё раунд</button><a class="btn ghost" href="#/">На главную</a></div></div></div>`;
      }
      let roundInfo;
      if (quest.mode === 'exp') {
        const e = expState();
        roundInfo = `<div class="progress exp"><i style="width:${(e.n / e.total) * 100}%"></i></div>
          <p class="muted center small">🗺️ Экспедиция сезона: задание ${Math.min(e.n + 1, e.total)} из ${e.total}</p>`;
      } else {
        roundInfo = `<div class="progress"><i style="width:${(quest.round / ROUNDS) * 100}%"></i></div>
          <p class="muted center small">Свободные двери: ${Math.min(quest.round + 1, ROUNDS)} из ${ROUNDS}</p>`;
      }
      if (quest.phase === 'doors') {
        return `<div class="screen narrow">${head}${roundInfo}
          <h2 class="center">Какую дверь откроешь?</h2>
          <div class="doors">${quest.offered.map((t) => { const T = PO.TASK_TYPES[t]; return `<button class="door" data-type="${t}" style="--c:${T.color}"><span class="door-emoji">${T.emoji}</span><b>${T.door}</b><small>${T.name}</small></button>`; }).join('')}</div>
          <p class="center"><button class="link" data-stop>Хватит на сегодня</button></p></div>`;
      }
      const t = quest.task;
      const T = PO.TASK_TYPES[t.type];
      const later = quest.mode === 'exp' ? `<p class="center"><a class="link" href="#/">Продолжу потом</a></p>` : '';
      if (quest.phase === 'task') {
        let body = '';
        if (t.options) {
          body = `<div class="options">${quest.order.map((i) => `<button class="option" data-i="${i}">${esc(t.options[i])}</button>`).join('')}</div>`;
        } else if (t.draw) {
          body = `<div id="canvas-box"></div><p class="center"><button class="link" data-paper>Нарисую на бумаге</button></p>`;
        } else {
          body = `<div class="row center"><button class="btn primary big" data-open>Готово!</button></div>`;
        }
        return `<div class="screen ${t.draw ? '' : 'narrow'}">${head}${roundInfo}
          <div class="panel task" style="--c:${T.color}"><span class="chip" style="background:${T.color}">${T.emoji} ${quest.mode === 'exp' ? T.door : T.name}</span>
          <h2>${esc(t.q)}</h2></div>${body}
          <p class="center"><button class="link unclear" data-unclear>🤔 Непонятное задание</button></p>${later}</div>`;
      }
      if (quest.phase === 'paper') {
        return `<div class="screen narrow">${head}${roundInfo}<div class="panel center"><div class="big-emoji">✏️</div>
          <h2>${esc(t.q)}</h2><p>Рисуй на бумаге, сколько хочешь. Когда закончишь - нажми «Готово».</p>
          <button class="btn primary big" data-open>Готово!</button></div></div>`;
      }
      if (quest.phase === 'like') {
        return `<div class="screen narrow">${head}${roundInfo}<div class="panel center">
          <h2>Как тебе это задание?</h2>${t.options ? '<p class="muted small">Ответ покажем сразу после этого</p>' : ''}
          <div class="likes">
            <button class="like" data-l="2"><span>😍</span>Супер</button>
            <button class="like" data-l="1"><span>🙂</span>Нормально</button>
            <button class="like" data-l="0"><span>😐</span>Так себе</button>
          </div></div></div>`;
      }
      if (quest.phase === 'feedback') {
        const ok = quest.correct;
        return `<div class="screen narrow">${head}${roundInfo}<div class="panel center feedback ${ok ? 'ok' : 'nope'}">
          <div class="big-emoji">${ok ? '🎯' : '💡'}</div>
          <h2>${ok ? 'Верно!' : `Почти! Правильный ответ: ${esc(t.options[t.a])}`}</h2>
          ${t.why ? `<p>${esc(t.why)}</p>` : ''}
          <button class="btn primary" data-next>Дальше →</button></div></div>`;
      }
      return '';
    },
    mount: () => {
      const again = $('[data-again]');
      if (again) again.onclick = () => { views.tasks.enter(); render(); };
      const free = $('[data-free]');
      if (free) free.onclick = () => { quest = { mode: 'free', round: 0, phase: 'doors', offered: newDoors(), used: [], earned: 0, startedAt: Date.now() }; PO.log('tasks_start'); render(); };
      const stop = $('[data-stop]');
      if (stop) stop.onclick = () => { PO.log('tasks_stop', { round: quest.round }); quest.phase = 'done'; render(); };
      if (quest.phase === 'doors') quest.doorsAt = Date.now();
      $$('.door').forEach((b) => b.onclick = () => {
        startTask(b.dataset.type);
        PO.log('door', { door: quest.type, offered: quest.offered, taskId: quest.task.id, ms: Date.now() - quest.doorsAt });
        render();
      });
      const unclear = $('[data-unclear]');
      if (unclear) unclear.onclick = () => {
        PO.log('task_unclear', { taskId: quest.task.id });
        unclear.disabled = true;
        PO.toast('Спасибо! Запомнили. Попробуй ответить, как думаешь.');
      };
      $$('.option').forEach((b) => b.onclick = () => {
        quest.choice = +b.dataset.i;
        quest.correct = quest.choice === quest.task.a;
        quest.taskMs = Date.now() - quest.taskAt;
        PO.log('task_answer', { taskId: quest.task.id, choice: quest.choice, correct: quest.correct, ms: quest.taskMs });
        quest.phase = 'like';
        render();
      });
      const open = $('[data-open]');
      if (open) open.onclick = () => {
        quest.taskMs = Date.now() - quest.taskAt;
        PO.log('task_done', { taskId: quest.task.id, how: quest.phase === 'paper' ? 'paper' : 'open', ms: quest.taskMs });
        quest.phase = 'like'; render();
      };
      const paper = $('[data-paper]');
      if (paper) paper.onclick = () => { PO.log('draw_paper', { taskId: quest.task.id }); quest.phase = 'paper'; render(); };
      const box = $('#canvas-box');
      if (box) mountCanvas(box, (dataUrl) => {
        if (dataUrl) { const d = S.addDrawing(dataUrl, quest.task.q); if (d) quest.drawingId = d.id; }
        quest.taskMs = Date.now() - quest.taskAt;
        PO.log('task_done', { taskId: quest.task.id, how: dataUrl ? 'drawing' : 'empty_canvas', drawingId: quest.drawingId, ms: quest.taskMs });
        quest.phase = 'like';
        render();
      });
      const next = $('[data-next]');
      if (next) next.onclick = () => { advance(); render(); };
      $$('.like').forEach((b) => b.onclick = () => {
        const free = quest.mode === 'free';
        S.addTask({
          type: quest.type, taskId: quest.task.id, mode: free ? 'free' : 'expedition', offered: free ? quest.offered : null, chosenFromDoors: free,
          liked: +b.dataset.l, correct: quest.correct, choice: quest.choice, ms: quest.taskMs, drawingId: quest.drawingId,
        });
        PO.log('task_like', { taskId: quest.task.id, liked: +b.dataset.l, mode: quest.mode });
        quest.earned++;
        if (quest.task.options) { quest.phase = 'feedback'; render(); return; }
        advance();
        render();
      });
    },
  };

  // ---------- Свой рисунок (без задания) ----------
  views.draw = {
    html: () => `<div class="screen">${childHeader(S.active(), true)}<h1>Рисую что хочу</h1><div id="canvas-box"></div>
      <p class="center"><a class="link" href="#/gallery">← К рисункам</a></p></div>`,
    mount: () => {
      mountCanvas($('#canvas-box'), (dataUrl) => {
        if (dataUrl) { S.addDrawing(dataUrl, 'Свой рисунок'); PO.log('free_draw'); PO.toast('Рисунок сохранён'); }
        go('#/gallery');
      });
    },
  };

  // ---------- Альбом профессий ----------
  function cardTile(c, k, tag) {
    const st = k.cards[c.id];
    const stars = st ? Object.keys(st.quests || {}).length : 0;
    const sp = sphere(c.sphere);
    return `<a class="pcard ${st ? 'open' : 'closed'}" href="#/card/${c.id}" style="--c:${sp.color}">
      ${tag ? `<span class="tag">${tag}</span>` : ''}
      <span class="p-emoji">${c.emoji}</span><b>${esc(c.title)}</b>
      <small>${st ? '⭐'.repeat(stars) + '☆'.repeat(2 - stars) : 'не открыта'}</small></a>`;
  }

  views.album = {
    html: () => {
      const p = S.active();
      const k = S.kid();
      const rec = SC.recommend(k);
      const opened = Object.keys(k.cards).length;
      return `<div class="screen">${childHeader(p, true)}
        <h1>Альбом профессий</h1>
        <p class="muted">Открыто ${opened} из ${PO.CARDS.length}. Звёзды ⭐ - за задания: поговорить со взрослым и попробовать самому.</p>
        <section class="panel soft"><h3>Загляни сюда</h3>
          <div class="cards-grid">${rec.map((r) => cardTile(r.card, k, r.why === 'mystery' ? '✨ загадочная' : '')).join('')}</div></section>
        ${PO.SPHERES.map((s) => `<h3 class="sphere-title" style="--c:${s.color}">${s.emoji} ${s.name}</h3>
          <div class="cards-grid">${PO.CARDS.filter((c) => c.sphere === s.id).map((c) => cardTile(c, k)).join('')}</div>`).join('')}
      </div>`;
    },
  };

  views.card = {
    html: (id) => {
      const c = card(id);
      if (!c) return `<div class="screen narrow"><p>Карточка не найдена. <a href="#/album">В альбом</a></p></div>`;
      const firstTime = S.openCard(c.id);
      if (firstTime) PO.log('card_open', { card: c.id, sphere: c.sphere });
      const k = S.kid();
      const st = k.cards[c.id];
      const sp = sphere(c.sphere);
      const q = st.quests || {};
      const questBlock = (kind, icon, title, text, btn) => q[kind]
        ? `<div class="quest done"><span>${icon}</span><div><b>${title} ✓</b><p>${esc(text)}</p>${q[kind].note ? `<p class="muted small">«${esc(q[kind].note)}»</p>` : ''}</div></div>`
        : `<div class="quest"><span>${icon}</span><div><b>${title}</b><p>${esc(text)}</p>
            <input placeholder="${kind === 'talk' ? 'С кем поговорил(а)? (можно не писать)' : 'Как получилось? (можно не писать)'}" data-note="${kind}">
            <button class="btn primary small" data-quest="${kind}">${btn}</button></div></div>`;
      return `<div class="screen narrow">${childHeader(S.active(), true)}
        ${firstTime ? `<p class="plus center">Новая карточка! +${PO.SPARKS.cardOpen} ✨</p>` : ''}
        <article class="panel big-card" style="--c:${sp.color}">
          <span class="chip" style="background:${sp.color}">${sp.emoji} ${sp.name}</span>
          <div class="p-emoji xl">${c.emoji}</div><h1>${esc(c.title)}</h1>
          <p class="lead">${esc(c.text)}</p>
        </article>
        <h3>Задания (+${PO.SPARKS.quest} ✨ за каждое)</h3>
        ${questBlock('talk', '🗣️', 'Кого мы знаем с такой работой?', `Найди взрослого с такой или похожей работой («${c.title}») и спроси: что самое интересное в работе? А что самое трудное?`, 'Я поговорил(а)!')}
        ${questBlock('try', '🛠️', 'Попробуй сам(а)', c.try, 'Я попробовал(а)!')}
        <p class="center"><a href="#/album">← В альбом</a></p></div>`;
    },
    mount: (id) => {
      const c = card(id);
      if (!c) return;
      $$('[data-quest]').forEach((b) => b.onclick = () => {
        const kind = b.dataset.quest;
        const note = ($(`[data-note="${kind}"]`) || {}).value || '';
        S.doneQuest(c.id, kind, note.trim());
        PO.log('quest_done', { card: c.id, kind, note: note.trim() });
        celebrate();
        PO.toast(`+${PO.SPARKS.quest} ✨ Отличная работа!`);
        render();
      });
    },
  };

  // ---------- Мечта ----------
  views.dream = {
    html: () => {
      const p = S.active();
      const k = S.kid();
      const w = S.currentWave();
      const d = w.dream || { job: '', sources: [], knowSomeone: null };
      const past = k.waves.filter((x) => x.dream && x.id !== w.id).reverse();
      return `<div class="screen narrow">${childHeader(p, true)}
        <form class="panel" id="f"><div class="big-emoji center">💫</div>
          <h2>Кем ты хочешь стать, когда вырастешь?</h2>
          <p class="muted small">Можно нарисовать это на бумаге, а сюда записать словами. Можно несколько профессий.</p>
          <input name="job" required maxlength="80" value="${esc(d.job)}" placeholder="Например: ветеринар и путешественник">
          <h3>Откуда ты знаешь про эту работу?</h3>
          <div class="chips">${PO.DREAM_SOURCES.map((s) => `<label class="chipbox"><input type="checkbox" name="src" value="${esc(s)}" ${(d.sources || []).includes(s) ? 'checked' : ''}><span>${esc(s)}</span></label>`).join('')}</div>
          <h3>Ты знаешь кого-то, кто так работает?</h3>
          <div class="chips">
            <label class="chipbox"><input type="radio" name="know" value="yes" ${d.knowSomeone === true ? 'checked' : ''}><span>Да</span></label>
            <label class="chipbox"><input type="radio" name="know" value="no" ${d.knowSomeone === false ? 'checked' : ''}><span>Пока нет</span></label>
          </div>
          <button class="btn primary big">${w.dream ? 'Обновить' : 'Сохранить'}</button>
        </form>
        ${past.length ? `<section class="panel soft"><h3>Раньше ты мечтал(а)</h3>${past.map((x) => `<p><b>${esc(x.dream.job)}</b> <span class="muted small">- ${esc(x.label)}</span></p>`).join('')}</section>` : ''}
      </div>`;
    },
    mount: () => {
      $('#f').onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const first = !S.currentWave().dream;
        S.saveDream({ job: f.get('job').trim(), sources: f.getAll('src'), knowSomeone: f.get('know') ? f.get('know') === 'yes' : null });
        PO.log('dream_save', { job: f.get('job').trim(), first });
        if (first) { celebrate(); PO.toast(`+${PO.SPARKS.dream} ✨ Мечта записана!`); }
        else PO.toast('Сохранено');
        go('#/');
      };
    },
  };

  views.bracelets = {
    html: () => {
      const p = S.active();
      const k = S.kid();
      const list = k.waves.filter((w) => w.childSurvey);
      return `<div class="screen">${childHeader(p, true)}<h1>Мои браслеты</h1>
        <p class="muted">Каждые полгода - новый браслет. Бусины покрупнее - то, что нравилось больше всего в тот сезон.</p>
        ${list.length ? `<div class="bracelets">${list.map((w) => `<div class="panel center">${braceletSVG(SC.sphereNorm(w.childSurvey.answers), 200)}<b>${esc(w.label)}</b>${(() => { const t = SC.kidInsight(w.childSurvey.answers).top; return t.length ? `<small class="muted">больше всего: ${t.map((id) => sphere(id).emoji + ' ' + sphere(id).short).join(', ')}</small>` : '<small class="muted">нравилось многое</small>'; })()}</div>`).join('')}</div>`
          : `<div class="panel center"><p>Пока пусто. Пройди <a href="#/survey">анкету-путешествие</a> - и появится первый браслет!</p></div>`}
        <div class="legends center">${PO.SPHERES.map((s) => `<span class="legend"><i style="background:${s.color}"></i>${s.emoji} ${s.name}</span>`).join('')}</div>
      </div>`;
    },
  };

  views.gallery = {
    html: () => {
      const p = S.active();
      const k = S.kid();
      return `<div class="screen">${childHeader(p, true)}<div class="row between wrap"><h1>Мои рисунки</h1><a class="btn primary small" href="#/draw">🖌️ Нарисовать что хочу</a></div>
        ${k.drawings.length ? `<div class="gallery">${[...k.drawings].reverse().map((d) => `<figure class="panel"><img src="${d.dataUrl}" alt=""><figcaption>${esc(d.prompt)}<br><span class="muted small">${fmtDate(d.at)}</span></figcaption></figure>`).join('')}</div>`
          : `<div class="panel center"><p>Пока рисунков нет. Нарисуй что хочешь - или они появятся в экспедиции сезона за «Дверью художника» 🎨</p></div>`}</div>`;
    },
  };

  // =====================================================================
  // РОДИТЕЛЬСКИЙ РЕЖИМ
  // =====================================================================
  const unlocked = () => sessionStorage.getItem('po.parent') === '1';

  function syncBadge() {
    const st = PO.sync.status();
    if (!st.enabled) return `<a class="sync-badge off" href="#/parent/settings">☁️ облако не подключено</a>`;
    if (st.lastError && (!st.lastOk || st.lastError.at > st.lastOk)) return `<a class="sync-badge err" href="#/parent/settings">⚠️ не сохраняется в облако</a>`;
    if (!st.lastOk) return `<span class="sync-badge">☁️ подключаю…</span>`;
    return `<span class="sync-badge ok">☁️ сохранено ${new Date(st.lastOk).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span>`;
  }

  function parentNav(active) {
    const items = [['', 'Обзор'], ['summary', 'Сводка'], ['survey', 'Анкета'], ['ratings', 'Оценки и факты'], ['diary', 'Дневник'], ['history', 'История'], ['settings', 'Настройки']];
    const p = S.active();
    return `<header class="p-head">
      <div class="row between"><b>🔒 Родителям${p ? ` · ${esc(p.avatar)} ${esc(p.name)}` : ''}</b>${syncBadge()}
      <div class="row gap">${S.state.profiles.length > 1 ? `<select id="kid-switch">${S.state.profiles.map((x) => `<option value="${x.id}" ${p && x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
      <button class="btn ghost small" id="exit">Детский режим</button></div></div>
      <nav class="p-nav">${items.map(([k, l]) => `<a href="#/parent${k ? '/' + k : ''}" class="${active === k ? 'on' : ''}">${l}</a>`).join('')}</nav></header>`;
  }

  function mountParentNav() {
    const ex = $('#exit');
    if (ex) ex.onclick = () => { sessionStorage.removeItem('po.parent'); go('#/'); };
    const sw = $('#kid-switch');
    if (sw) sw.onchange = () => { S.setActive(sw.value); render(); };
  }

  views.gate = {
    html: () => `<div class="screen narrow"><div class="panel center"><div class="big-emoji">🔒</div><h2>Раздел для родителей</h2>
      <form id="f"><input name="pin" type="password" inputmode="numeric" maxlength="8" placeholder="PIN" autofocus>
      <button class="btn primary">Войти</button></form><p><a href="#/">← Назад</a></p></div></div>`,
    mount: () => {
      $('#f').onsubmit = (e) => {
        e.preventDefault();
        if (S.checkPin(new FormData(e.target).get('pin'))) { sessionStorage.setItem('po.parent', '1'); render(); }
        else PO.toast('Неверный PIN');
      };
    },
  };

  const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
  const pulls = (s) => s.childSurvey != null && s.standsOut && s.interest >= SC.THRESHOLD;

  function seasonSummary(k, w, sum) {
    if (!w.childSurvey) return `<section class="panel summary"><h3>📝 Итог сезона</h3><p class="muted">Появится, когда ребёнок пройдёт анкету.</p></section>`;
    const measured = k.waves.filter((x) => x.childSurvey || x.parentSurvey).length;
    const q = SC.surveyQuality(w.childSurvey);
    const standout = PO.ROADS.filter((r) => pulls(sum.roads[r.id])).sort((a, b) => sum.roads[b.id].interest - sum.roads[a.id].interest);
    const headline = standout.length
      ? `В этом сезоне выделяется: ${standout.map((r) => `<b>${r.emoji} ${r.name}</b> (интерес ${pct(sum.roads[r.id].interest)})`).join(', ')}.`
      : 'В этом сезоне ни одна дорога не выделяется: интересы ровные. Для 9 лет это нормально - продолжайте давать пробовать разное.';
    const missing = [];
    if (!w.parentSurvey) missing.push('ваша анкета');
    if (Object.keys(w.ratings || {}).length < 3) missing.push('оценки «нравится × получается»');
    if (k.tasks.filter((t) => t.waveId === w.id && t.mode === 'expedition').length < S.expedition().plan.length) missing.push('экспедиция сезона');
    const trust = [
      measured <= 1 ? 'Это первый замер: снимок настроения, а не вывод.' : `Замеров: ${measured}. Метки по дорогам учитывают все сезоны.`,
      q && !q.ok ? 'Анкета пройдена неровно (см. предупреждение выше) - к цифрам относитесь осторожно.' : '',
      missing.length ? `Не хватает: ${missing.join(', ')}. Без них видна только сторона ребёнка.` : 'Все источники на месте.',
    ].filter(Boolean).join(' ');
    const roads = PO.ROADS.filter((r) => !r.spare || pulls(sum.roads[r.id]));
    const rows = roads.map((r) => {
      const s = sum.roads[r.id];
      const tip = PO.ROAD_TIPS[r.id];
      const state = pulls(s) ? 'тянет' : s.interest == null ? 'нет данных' : s.interest >= 0.4 ? 'ровно, без особого интереса' : 'пока не тянет';
      let view = '';
      if (s.observation != null && s.interest != null) {
        const d = s.observation - s.interest;
        view = Math.abs(d) < 0.15 ? ' Вы видите так же.' : d > 0 ? ' Вам кажется, что интерес сильнее, чем отвечает ребёнок.' : ' Ребёнок отвечает с большим интересом, чем видите вы.';
      }
      const sig = SC.signal(k.waves, k.tasks, r.id);
      const ts = SC.taskStats(k.tasks.filter((t) => t.waveId === w.id), r.task, k.drawings.filter((d) => d.at >= w.startedAt));
      const inTasks = ts.done ? `<p class="small muted"><b>В испытаниях:</b> ${[ts.liked != null ? `нравилось ${pct(ts.liked)}` : '', ts.offered ? `в свободных дверях выбирал(а) ${ts.chosen} из ${ts.offered} раз` : '', ts.answered ? `верно ${ts.correct} из ${ts.answered}` : '', ts.ownDrawings ? `рисунков по своему желанию: ${ts.ownDrawings}` : ''].filter(Boolean).join(', ')}.</p>` : '';
      return `<div class="sum-road" style="--c:${r.color}"><b>${r.emoji} ${r.name}</b> - ${state}.${view} <span class="sig sig-${sig.level}">${sig.label}</span>${inTasks}
        <p class="small"><b>Попробовать до следующего сезона:</b> ${tip[pulls(s) ? 'deepen' : 'explore'].slice(0, 2).join('; ')}.</p>
        <p class="small muted"><b>Наблюдать:</b> ${tip.watch}.</p></div>`;
    }).join('');
    const div = SC.divergence(w);
    const next = new Date(w.startedAt); next.setMonth(next.getMonth() + 6);
    return `<section class="panel summary"><h3>📝 Итог сезона</h3>
      <p class="lead">${headline}</p>
      <p class="small muted">${trust}</p>
      ${rows}
      ${div.length ? `<p class="small">Есть ${div.length} ${div.length === 1 ? 'тема' : div.length < 5 ? 'темы' : 'тем'} для разговора с ребёнком - см. ниже.</p>` : ''}
      <p class="small">Следующий замер - примерно в ${MONTHS_IN[next.getMonth()]} ${next.getFullYear()}. <a href="#/parent/summary">Сводка для выбора школы →</a></p></section>`;
  }

  function bar(label, v, color, note) {
    return `<div class="bar"><span>${label}</span><div class="track"><i style="width:${v == null ? 0 : Math.round(v * 100)}%;background:${color}"></i><em class="thr" style="left:${SC.THRESHOLD * 100}%"></em></div><b>${pct(v)}</b>${note ? `<small class="muted">${note}</small>` : ''}</div>`;
  }

  views.parent = {
    html: () => {
      const p = S.active();
      if (!p) return `${parentNav('')}<div class="screen narrow"><div class="panel"><p>Сначала добавьте ребёнка.</p><a class="btn primary" href="#/">Создать профиль</a></div></div>`;
      const k = S.kid();
      const w = S.currentWave();
      const sum = SC.waveSummary(w, k.tasks);
      const waveTasks = k.tasks.filter((t) => t.waveId === w.id);
      const months = S.monthsSince(w.startedAt);
      const todo = [
        [!!w.childSurvey, 'Анкета ребёнка', '#/survey', 'в детском режиме'],
        [waveTasks.filter((t) => t.mode === 'expedition').length >= S.expedition().plan.length, `Экспедиция сезона (${waveTasks.filter((t) => t.mode === 'expedition').length} из ${S.expedition().plan.length})`, '#/tasks', 'в детском режиме, можно частями'],
        [!!w.dream, '«Кем я хочу быть»', '#/dream', 'в детском режиме'],
        [!!w.parentSurvey, 'Ваша анкета о ребёнке', '#/parent/survey', ''],
        [Object.keys(w.ratings || {}).length >= 3, 'Оценки «нравится × получается» и факты', '#/parent/ratings', ''],
      ];
      const div = SC.divergence(w);
      const dreams = k.waves.filter((x) => x.dream);
      return `${parentNav('')}<div class="screen">
        <div class="row between wrap"><h1>Три дороги</h1><span class="muted">Сезон «${esc(w.label)}» · начат ${fmtDate(w.startedAt)}</span></div>
        ${months >= 5.5 ? `<div class="banner">Прошло ${Math.floor(months)} мес. - пора начать новый сезон. <button class="btn primary small" data-newwave>Начать новый сезон</button></div>` : ''}
        ${(() => {
          const q = SC.surveyQuality(w.childSurvey);
          if (!q) return '';
          const parts = [q.ok && q.medianMs ? `В среднем ${(q.medianMs / 1000).toFixed(1)} с на вопрос` : '', q.changed ? `менял(а) ответ: ${q.changed}` : '', q.unclear.length && (q.ok || q.unclear.length < 3) ? `непонятные вопросы: № ${q.unclear.join(', ')}` : ''].filter(Boolean);
          const info = parts.length ? `<p class="muted small">${parts.join(' · ')}</p>` : '';
          return q.ok ? `<section class="panel soft"><h3>Анкета ребёнка: всё в порядке</h3>${info}</section>`
            : `<div class="banner warn"><b>Анкету ребёнка стоит перепроверить</b><ul>${q.flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>${info}<p class="small">Можно поговорить по непонятным вопросам и дать пройти анкету ещё раз.</p><button class="btn ghost small" data-resurvey>Пройти анкету заново</button></div>`;
        })()}
        ${seasonSummary(k, w, sum)}
        <section class="panel"><h3>Что сделать в этом сезоне</h3><ul class="todo">${todo.map(([ok, t, href, note]) => `<li class="${ok ? 'ok' : ''}"><span>${ok ? '✅' : '⬜'}</span><a href="${href}">${t}</a>${note && !ok ? ` <small class="muted">${note}</small>` : ''}</li>`).join('')}</ul></section>
        <div class="roads">${PO.ROADS.map((r) => {
          const s = sum.roads[r.id];
          const sig = SC.signal(k.waves, k.tasks, r.id);
          const tr = SC.trend(k.waves, k.tasks, r.id);
          return `<section class="panel road ${r.spare ? 'spare' : ''}" style="--c:${r.color}">
            <div class="row between"><h3>${r.emoji} ${r.name}${r.spare ? ' <small class="muted">запасная</small>' : ''}</h3><span class="sig sig-${sig.level}">${sig.label}</span></div>
            <p class="muted small">${r.hint}</p>
            ${bar('Интерес ребёнка', s.interest, r.color, [s.taskPref != null ? `анкета ${pct(s.childSurvey)}, испытания ${pct(s.taskPref)}` : '', !s.standsOut ? `не выше среднего по анкете (${pct(s.personalMean)})` : ''].filter(Boolean).join(' · '))}
            ${bar('Видят родители', s.observation, r.color)}
            ${bar('Получается', s.facts, r.color)}
            <div class="row between"><span class="muted small">По сезонам</span>${sparkline(tr, r.color)}</div>
            ${sum.leader === r.id && s.combined != null ? '<p class="leader">Лидер этого сезона</p>' : ''}
          </section>`;
        }).join('')}</div>
        <section class="panel"><h3>Темы для разговора</h3>
          ${!w.childSurvey || !w.parentSurvey ? '<p class="muted">Появятся, когда в сезоне будут обе анкеты: ребёнка и ваша.</p>'
            : div.length ? `<p class="muted small">Здесь вы с ребёнком видите сферу по-разному (разница 3+ балла). Это не ошибка, а повод спросить.</p><ul>${div.map((d) => `<li>${d.sphere.emoji} <b>${d.sphere.name}</b>: ${d.diff > 0 ? 'ребёнку нравится больше, чем кажется вам' : 'вам кажется, что ребёнку это нравится больше, чем он(а) отвечает'} <span class="muted small">(${d.child} против ${d.parent})</span></li>`).join('')}</ul>`
            : '<p>Расхождений нет: вы видите интересы ребёнка похоже.</p>'}
        </section>
        ${trendChart(k)}
        <section class="panel"><h3>Мечты по сезонам</h3>${dreams.length ? dreams.map((x) => `<p><b>${esc(x.dream.job)}</b> <span class="muted small">- ${esc(x.label)}${x.dream.sources && x.dream.sources.length ? ' · откуда знает: ' + esc(x.dream.sources.join(', ')) : ''}${x.dream.knowSomeone === false ? ' · лично таких людей не знает' : ''}</span></p>`).join('') : '<p class="muted">Пока нет.</p>'}</section>
        <section class="panel soft"><h3>Как читать</h3>
          <p class="small">Каждая дорога складывается из трёх источников: <b>интерес</b> (анкета ребёнка 70% + выбор и оценка испытаний 30%), <b>что видите вы</b> (ваша анкета + оценка «нравится»), <b>получается</b> (ваша оценка с опорой на факты). Метка «Намечается» - два сезона подряд все три источника выше 60%, «Устойчиво» - три и больше. Интерес ещё должен быть выше среднего ребёнка по всей анкете: если ребёнку «нравится всё», ни одна дорога не выделяется. Испытания показывают интерес (что нравится в экспедиции и что выбирает в свободных дверях); верные ответы в коротких заданиях - только для информации: по 2-3 задачам о способностях судить нельзя. «Получается» - это ваша оценка по реальным результатам: оценки, кружки, олимпиады, рисунки. Сервис показывает картину, решаете вы. Ребёнку цифры не показываются.</p></section>
        ${months < 5.5 ? `<p class="center small"><button class="link" data-newwave>Начать новый сезон досрочно</button></p>` : ''}
      </div>`;
    },
    mount: () => {
      mountParentNav();
      const rs = $('[data-resurvey]');
      if (rs) rs.onclick = () => ask('Убрать анкету ребёнка этого сезона, чтобы пройти её заново? Ответы останутся в журнале.', 'Убрать', () => { S.resetChildSurvey(); PO.log('survey_reset_by_parent'); PO.toast('Анкету можно пройти заново'); render(); });
      $$('[data-newwave]').forEach((b) => b.onclick = () => ask('Начать новый сезон? Текущий сохранится в истории.', 'Начать', () => { S.newWave(); PO.toast('Новый сезон начат'); render(); }));
    },
  };

  views.parentSurvey = {
    html: () => {
      const w = S.currentWave();
      const ans = (w.parentSurvey && w.parentSurvey.answers) || {};
      return `${parentNav('survey')}<div class="screen narrow">
        <h1>Ваша анкета о ребёнке</h1>
        <p class="muted">Сезон «${esc(w.label)}». Отвечайте, как видите сами: «Нравится ли ребёнку…». Старайтесь не завышать и не занижать, сравнивайте со сверстниками. ${w.parentSurvey ? `Заполнено ${fmtDate(w.parentSurvey.completedAt)} - можно поправить.` : ''}</p>
        <form id="f">${PO.QUESTIONS.map((q) => `<div class="pq"><div class="pq-text"><span>${q.n}.</span> ${q.emoji} ${esc(q.text)}</div>
          <div class="seg">${PO.ANSWERS.map((a) => `<label><input type="radio" name="q${q.n}" value="${a.v}" ${ans[q.n] === a.v ? 'checked' : ''}><span title="${a.label}">${a.emoji}<small>${a.label}</small></span></label>`).join('')}</div></div>`).join('')}
          <div class="sticky-save"><span id="cnt"></span><button class="btn primary">Сохранить</button></div></form></div>`;
    },
    mount: () => {
      mountParentNav();
      const f = $('#f');
      const count = () => { $('#cnt').textContent = `Отвечено ${$$('input[type=radio]:checked', f).length} из 35`; };
      f.onchange = count; count();
      f.onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        const answers = {};
        PO.QUESTIONS.forEach((q) => { const v = fd.get('q' + q.n); if (v !== null) answers[q.n] = +v; });
        const missing = 35 - Object.keys(answers).length;
        if (missing) return PO.toast(`Осталось ответить на ${missing}`);
        S.saveSurvey('parent', answers);
        PO.toast('Анкета сохранена');
        go('#/parent');
      };
    },
  };

  const FREQ = ['Почти никогда', 'Иногда', 'Часто', 'Почти каждый день'];
  views.ratings = {
    html: () => {
      const w = S.currentWave();
      const r = w.ratings || {};
      const f = w.facts || {};
      const seg = (name, val) => `<div class="seg five">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${name}" value="${n}" ${val === n ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>`;
      const sel = (name, opts, val) => `<select name="${name}"><option value="">-</option>${opts.map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      return `${parentNav('ratings')}<div class="screen narrow">
        <h1>Оценки и факты</h1><p class="muted">Сезон «${esc(w.label)}». Шкала 1-5: 1 - совсем нет, 5 - очень.</p>
        <form id="f">
        ${PO.ROADS.map((x) => `<section class="panel road" style="--c:${x.color}"><h3>${x.emoji} ${x.name}</h3>
          <div class="rate"><span>Нравится (по вашим наблюдениям)</span>${seg(x.id + '_like', r[x.id] && r[x.id].like)}</div>
          <div class="rate"><span>Получается (оценки, результаты, скорость роста)</span>${seg(x.id + '_can', r[x.id] && r[x.id].can)}</div></section>`).join('')}
        <section class="panel"><h3>Факты</h3>
          <div class="grid2">
            <label>Оценка по математике<input name="gradeMath" value="${esc(f.gradeMath)}"></label>
            <label>Оценка по родному языку / чтению<input name="gradeLang" value="${esc(f.gradeLang)}"></label>
            <label>Оценка по английскому<input name="gradeEng" value="${esc(f.gradeEng)}"></label>
            <label>Уровень английского${sel('engLevel', PO.ENGLISH_LEVELS, f.engLevel)}</label>
            <label>Рисует сам(а), без просьбы${sel('drawsAlone', FREQ, f.drawsAlone)}</label>
            <label>Читает для себя${sel('readsAlone', FREQ, f.readsAlone)}</label>
            <label>Решает задачи / головоломки для себя${sel('puzzlesAlone', FREQ, f.puzzlesAlone)}</label>
          </div>
          <label>Олимпиады, конкурсы, результаты<textarea name="contests" rows="2">${esc(f.contests)}</textarea></label>
          <label>Кружки и секции (что ходит, что бросил(а) и почему)<textarea name="clubs" rows="2">${esc(f.clubs)}</textarea></label>
        </section>
        <div class="sticky-save"><span></span><button class="btn primary">Сохранить</button></div></form></div>`;
    },
    mount: () => {
      mountParentNav();
      $('#f').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const ratings = {};
        PO.ROADS.forEach((x) => {
          const like = fd.get(x.id + '_like'), can = fd.get(x.id + '_can');
          if (like || can) ratings[x.id] = { like: like ? +like : null, can: can ? +can : null };
        });
        const facts = {};
        ['gradeMath', 'gradeLang', 'gradeEng', 'engLevel', 'drawsAlone', 'readsAlone', 'puzzlesAlone', 'contests', 'clubs'].forEach((k) => { facts[k] = (fd.get(k) || '').trim(); });
        S.saveRatings(ratings);
        S.saveFacts(facts);
        PO.toast('Сохранено');
        go('#/parent');
      };
    },
  };

  views.diary = {
    html: () => {
      const k = S.kid();
      return `${parentNav('diary')}<div class="screen narrow"><h1>Дневник наблюдений</h1>
        <p class="muted">Раз в месяц, одна минута: чем ребёнок занимался сам, без напоминаний? К чему возвращался?</p>
        <form class="panel" id="f"><textarea name="text" rows="3" required placeholder="Например: две недели подряд сам собирает модели из Лего Техник, попросил книгу про самолёты"></textarea>
          <div class="chips">${PO.ROADS.map((r) => `<label class="chipbox"><input type="checkbox" name="road" value="${r.id}"><span>${r.emoji} ${r.name}</span></label>`).join('')}</div>
          <button class="btn primary">Добавить запись</button></form>
        ${k.diary.map((d) => `<div class="panel diary"><div class="row between"><span class="muted small">${fmtDate(d.at)}</span><button class="link danger" data-del="${d.id}">удалить</button></div>
          <p>${esc(d.text)}</p>${d.roads.length ? `<p class="small">${d.roads.map((id) => { const r = PO.ROADS.find((x) => x.id === id); return r ? `${r.emoji} ${r.name}` : ''; }).join(' · ')}</p>` : ''}</div>`).join('')}
      </div>`;
    },
    mount: () => {
      mountParentNav();
      $('#f').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        S.addDiary(fd.get('text').trim(), fd.getAll('road'));
        render();
      };
      $$('[data-del]').forEach((b) => b.onclick = () => ask('Удалить запись?', 'Удалить', () => { S.removeDiary(b.dataset.del); render(); }));
    },
  };

  views.history = {
    html: () => {
      const k = S.kid();
      return `${parentNav('history')}<div class="screen narrow"><h1>История сезонов</h1>
        ${[...k.waves].reverse().map((w) => {
          const tasks = k.tasks.filter((t) => t.waveId === w.id).length;
          return `<a class="panel wave-row" href="#/parent/wave/${w.id}"><b>${esc(w.label)}</b><span class="muted small">с ${fmtDate(w.startedAt)}</span>
            <span class="small">${w.childSurvey ? '🧭 анкета ребёнка' : ''} ${w.parentSurvey ? '· 👪 ваша анкета' : ''} ${tasks ? `· 🚪 испытаний: ${tasks}` : ''} ${w.dream ? '· 💫 мечта' : ''}</span></a>`;
        }).join('') || '<p class="muted">Пока нет сезонов.</p>'}
      </div>`;
    },
    mount: mountParentNav,
  };

  views.wave = {
    html: (id) => {
      const k = S.kid();
      const w = k.waves.find((x) => x.id === id);
      if (!w) return `${parentNav('history')}<div class="screen narrow"><p>Сезон не найден.</p></div>`;
      const c = w.childSurvey ? SC.sphereRaw(w.childSurvey.answers) : null;
      const p = w.parentSurvey ? SC.sphereRaw(w.parentSurvey.answers) : null;
      const tasks = k.tasks.filter((t) => t.waveId === id);
      const byType = Object.keys(PO.TASK_TYPES).map((t) => {
        const offered = tasks.filter((x) => (x.offered || []).includes(t)).length;
        const chosen = tasks.filter((x) => x.type === t).length;
        const liked = tasks.filter((x) => x.type === t);
        const avgLike = liked.length ? (liked.reduce((a, x) => a + x.liked, 0) / liked.length).toFixed(1) : '-';
        return `<tr><td>${PO.TASK_TYPES[t].emoji} ${PO.TASK_TYPES[t].name}</td><td>${chosen} из ${offered}</td><td>${avgLike}</td></tr>`;
      }).join('');
      const f = w.facts || {};
      const factRows = [['Математика', f.gradeMath], ['Родной язык / чтение', f.gradeLang], ['Английский', f.gradeEng], ['Уровень английского', f.engLevel], ['Рисует сам(а)', f.drawsAlone], ['Читает для себя', f.readsAlone], ['Головоломки для себя', f.puzzlesAlone], ['Конкурсы', f.contests], ['Кружки', f.clubs]].filter((x) => x[1]);
      return `${parentNav('history')}<div class="screen narrow"><h1>${esc(w.label)}</h1><p class="muted">Начат ${fmtDate(w.startedAt)}</p>
        ${c ? `<div class="panel center">${braceletSVG(SC.sphereNorm(w.childSurvey.answers), 200)}</div>` : ''}
        <section class="panel"><h3>Сферы: баллы от -5 до 10</h3><table><tr><th>Сфера</th><th>Ребёнок</th><th>Вы</th></tr>
          ${PO.SPHERES.map((s) => `<tr><td>${s.emoji} ${s.name}</td><td>${c ? c[s.id] : '-'}</td><td>${p ? p[s.id] : '-'}</td></tr>`).join('')}</table></section>
        <section class="panel"><h3>Испытания</h3>${tasks.length ? `<table><tr><th>Тип</th><th>Выбирал(а) / предлагалось</th><th>Нравилось (0-2)</th></tr>${byType}</table>` : '<p class="muted">Не было.</p>'}</section>
        <section class="panel"><h3>Оценки</h3><table><tr><th>Дорога</th><th>Нравится</th><th>Получается</th></tr>
          ${PO.ROADS.map((r) => { const x = (w.ratings || {})[r.id] || {}; return `<tr><td>${r.emoji} ${r.name}</td><td>${x.like || '-'}</td><td>${x.can || '-'}</td></tr>`; }).join('')}</table></section>
        ${factRows.length ? `<section class="panel"><h3>Факты</h3>${factRows.map(([a, b]) => `<p><span class="muted">${a}:</span> ${esc(b)}</p>`).join('')}</section>` : ''}
        ${w.dream ? `<section class="panel"><h3>Мечта</h3><p><b>${esc(w.dream.job)}</b></p><p class="small muted">${esc((w.dream.sources || []).join(', '))}</p></section>` : ''}
        <p class="center"><button class="link danger" data-del>Удалить этот сезон</button></p></div>`;
    },
    mount: (id) => {
      mountParentNav();
      const d = $('[data-del]');
      if (d) d.onclick = () => ask('Удалить сезон со всеми ответами и испытаниями? Это нельзя отменить.', 'Удалить', () => { S.removeWave(id); go('#/parent/history'); });
    },
  };

  function cloudSection() {
    const st = PO.sync.status();
    const when = (iso) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const state = !st.enabled ? '<p class="muted small">Не подключено. Ответы хранятся только в этом браузере.</p>'
      : `<p class="small">Подключено: <b>${esc(st.repo)}</b>, устройство <b>${esc(st.device)}</b>.<br>
        ${st.lastOk ? `Последнее сохранение: ${when(st.lastOk)}.` : 'Ещё не сохранялось.'}
        ${st.lastError && (!st.lastOk || st.lastError.at > st.lastOk) ? `<br><span class="danger-text">Ошибка ${when(st.lastError.at)}: ${esc(st.lastError.message)}</span>` : ''}</p>`;
    return `<section class="panel" id="cloud"><h3>☁️ Сохранение в закрытый репозиторий</h3>
      <p class="muted small">Каждое действие ребёнка и журнал (сколько думал(а) над вопросом, что было непонятно) автоматически копируются в ваш закрытый репозиторий на GitHub. Ключ хранится только в этом браузере.</p>
      ${state}
      <form id="cloud-f" class="stack">
        <label>Репозиторий<input name="repo" required value="${esc(st.repo || PO.sync.suggestRepo())}" placeholder="аккаунт/karta-interesov-data" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <label>Ключ доступа${st.enabled ? ' (пусто - оставить прежний)' : ''}<input name="token" type="password" ${st.enabled ? '' : 'required'} placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <label>Имя устройства<input name="device" required value="${esc(st.device || 'tablet')}" pattern="[a-z0-9-]{1,30}" autocapitalize="off" spellcheck="false"></label>
        <div class="row gap wrap"><button class="btn primary small">${st.enabled ? 'Сохранить и проверить' : 'Подключить'}</button>
        ${st.enabled ? '<button type="button" class="btn ghost small" id="cloud-now">Отправить сейчас</button><button type="button" class="btn ghost small" id="cloud-restore">Загрузить из репозитория</button><button type="button" class="link danger" id="cloud-off">отключить</button>' : ''}</div>
      </form>
      <p class="muted small">Записей в журнале: ${PO.logEntries().length}.</p></section>`;
  }

  function mountCloud() {
    const f = $('#cloud-f');
    if (!f) return;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const btn = f.querySelector('button');
      btn.disabled = true; btn.textContent = 'Проверяю…';
      try {
        const st = await PO.sync.configure({ repo: fd.get('repo'), token: fd.get('token'), device: fd.get('device') });
        if (st.restored) { sessionStorage.setItem('po.parent', '1'); PO.toast('Подключено, данные загружены из репозитория'); go('#/parent'); return; }
        PO.toast(st.lastError ? 'Ключ подходит, но отправить не получилось: ' + st.lastError.message : 'Готово: ответы сохраняются в репозиторий');
      } catch (err) { PO.toast(err.message); }
      render();
    };
    const now = $('#cloud-now');
    if (now) now.onclick = async () => { now.disabled = true; now.textContent = 'Отправляю…'; await PO.sync.flush(); render(); PO.toast(PO.sync.status().lastError ? 'Не получилось, см. ошибку' : 'Отправлено'); };
    const off = $('#cloud-off');
    if (off) off.onclick = () => ask('Отключить сохранение в репозиторий на этом устройстве? Уже отправленное останется в репозитории.', 'Отключить', () => { PO.sync.disable(); render(); });
    const rs = $('#cloud-restore');
    if (rs) rs.onclick = () => ask('Заменить данные в этом браузере данными устройства из репозитория?', 'Заменить', async () => {
      try { await PO.sync.restore(); sessionStorage.setItem('po.parent', '1'); PO.toast('Данные загружены из репозитория'); go('#/parent'); }
      catch (err) { PO.toast(err.message); }
    });
  }

  // Класс сейчас: класс при создании профиля + сколько 1 сентября прошло с тех пор.
  function gradeNow(p) {
    if (!p.grade) return null;
    const created = new Date(p.createdAt || Date.now());
    const today = new Date();
    let g = p.grade;
    for (let y = created.getFullYear(); y <= today.getFullYear(); y++) {
      const sep = new Date(y, 8, 1);
      if (sep > created && sep <= today) g++;
    }
    return g;
  }

  views.summary = {
    html: () => {
      const p = S.active();
      if (!p) return `${parentNav('summary')}<div class="screen narrow"><p>Сначала добавьте ребёнка.</p></div>`;
      const k = S.kid();
      const waves = k.waves.filter((w) => w.childSurvey || w.parentSurvey);
      const g = gradeNow(p);
      const today = new Date();
      let horizon = '';
      if (g && g < 7) {
        const schoolStart = today.getMonth() >= 8 ? today.getFullYear() : today.getFullYear() - 1;
        const decision = new Date(schoolStart + (6 - g) + 1, 2, 1);
        const months = Math.max(0, Math.round((decision - today) / (1000 * 60 * 60 * 24 * 30.4)));
        horizon = `Сейчас ${g} класс. Решение о школе - примерно весной 6 класса (${decision.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '')}): осталось около ${months} мес., это ещё ${Math.floor(months / 6)} замеров. Сроки приёма уточните в самих школах.`;
      }
      const sigs = PO.ROADS.map((r) => ({ r, sig: SC.signal(k.waves, k.tasks, r.id), tr: SC.trend(waves, k.tasks, r.id) }));
      const order = { strong: 0, emerging: 1, first: 2, weak: 3, early: 4, none: 5 };
      sigs.sort((a, b) => order[a.sig.level] - order[b.sig.level] || (a.r.spare ? 1 : 0) - (b.r.spare ? 1 : 0));
      const focus = sigs.filter((x) => ['strong', 'emerging', 'first'].includes(x.sig.level) && !x.r.spare);
      const dreams = k.waves.filter((x) => x.dream);
      const cell = (w, r) => { const s = SC.sources(w, k.tasks, r); return s.combined == null ? '-' : `${pct(s.combined)}${s.convergent ? ' ✓' : ''}`; };
      return `${parentNav('summary')}<div class="screen summary-page">
        <div class="row between wrap"><h1>Сводка для выбора школы</h1><button class="btn ghost small no-print" id="print">Распечатать / PDF</button></div>
        <p class="muted">${esc(p.avatar)} ${esc(p.name)} · ${today.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        ${horizon ? `<p>${horizon}</p>` : ''}
        ${waves.length < 3 ? `<div class="banner warn">Пока ${waves.length} ${waves.length === 1 ? 'сезон' : 'сезона'} данных - сводка предварительная. Надёжная картина появляется после трёх сезонов.</div>` : ''}
        <section class="panel"><h3>Дороги по сезонам</h3>
          ${waves.length ? `<div class="table-wrap"><table class="sum-table"><tr><th>Дорога</th>${waves.map((w) => `<th>${esc(w.label)}</th>`).join('')}<th>Сейчас</th></tr>
          ${sigs.map(({ r, sig }) => `<tr><td>${r.emoji} ${r.name}${r.spare ? ' <small class="muted">запасная</small>' : ''}</td>${waves.map((w) => `<td>${cell(w, r)}</td>`).join('')}<td><span class="sig sig-${sig.level}">${sig.label}</span></td></tr>`).join('')}</table></div>
          <p class="muted small">Процент - среднее трёх источников (интерес ребёнка, что видите вы, что получается). ✓ - в этом сезоне все три выше 60% и интерес выделяется на фоне остальных ответов.</p>` : '<p class="muted">Появится после первой анкеты.</p>'}
        </section>
        <section class="panel"><h3>Что это значит</h3>
          ${sigs.filter((x) => !x.r.spare || ['strong', 'emerging', 'first'].includes(x.sig.level)).map(({ r, sig }) => `<div class="sum-road" style="--c:${r.color}"><b>${r.emoji} ${r.name}</b> <span class="muted small">${r.hint}</span><p class="small">${PO.SIGNAL_MEANING[sig.level]}</p></div>`).join('')}
        </section>
        <section class="panel"><h3>Мечты</h3>${dreams.length ? dreams.map((x) => `<p><b>${esc(x.dream.job)}</b> <span class="muted small">- ${esc(x.label)}</span></p>`).join('') : '<p class="muted">Пока нет.</p>'}
          <p class="small">Голос ребёнка важнее цифр: спросите, в какую школу хочется и почему, и запишите ответ в дневник.</p></section>
        <section class="panel"><h3>Вопросы на день открытых дверей</h3>
          <ul>${PO.SCHOOL_QUESTIONS.common.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          ${(focus.length ? focus : sigs.filter((x) => !x.r.spare)).map(({ r }) => PO.SCHOOL_QUESTIONS[r.id] ? `<p><b>${r.emoji} ${r.name}</b></p><ul>${PO.SCHOOL_QUESTIONS[r.id].map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '').join('')}
        </section>
        <p class="muted small">Сервис показывает картину, решает семья. Сводка не диагноз и не тест способностей.</p>
      </div>`;
    },
    mount: () => {
      mountParentNav();
      const pr = $('#print');
      if (pr) pr.onclick = () => window.print();
    },
  };

  views.settings = {
    html: () => {
      const st = S.state;
      return `${unlocked() || !st.profiles.length ? parentNav('settings') : ''}<div class="screen narrow"><h1>Настройки</h1>
        ${st.profiles.length ? `<section class="panel"><h3>Дети</h3>${st.profiles.map((p) => `<form class="prof-row" data-id="${p.id}">
          <span class="avatar sm">${esc(p.avatar)}</span><input name="name" value="${esc(p.name)}" maxlength="30">
          <select name="grade">${[1, 2, 3, 4, 5, 6, 7].map((g) => `<option ${g === p.grade ? 'selected' : ''}>${g}</option>`).join('')}</select>
          <select name="gender"><option value="">пол?</option>${GENDERS.map(([v, l]) => `<option value="${v}" ${p.gender === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button class="btn ghost small">Сохранить</button><button type="button" class="link danger" data-delp="${p.id}">удалить</button></form>`).join('')}
          <form id="add" class="row gap wrap"><input name="name" required placeholder="Имя ещё одного ребёнка" maxlength="30"><select name="avatar">${AVATARS.map((a) => `<option>${a}</option>`).join('')}</select><button class="btn primary small">Добавить</button></form></section>` : ''}
        <section class="panel"><h3>PIN для родительского раздела</h3>
          <p class="muted small">${S.hasPin() ? 'PIN установлен.' : 'Сейчас раздел открывается без PIN.'} Это защита от случайного входа, а не от взлома.</p>
          <form id="pin" class="row gap"><input name="pin" inputmode="numeric" maxlength="8" placeholder="Новый PIN (пусто - убрать)"><button class="btn ghost small">Сохранить PIN</button></form></section>
        ${cloudSection()}
        <section class="panel"><h3>Резервная копия</h3>
          <p class="muted small">Данные живут в этом браузере${PO.sync.status().enabled ? ' и копируются в закрытый репозиторий' : ''}. Если очистить историю браузера с данными сайтов, здесь они пропадут. Раз в сезон можно дополнительно сохранить файл.</p>
          <div class="row gap wrap"><button class="btn primary small" id="export">Сохранить в файл</button>
          <label class="btn ghost small file">Загрузить из файла<input type="file" id="import" accept="application/json,.json" hidden></label></div></section>
        <section class="panel"><h3>Посмотреть на примере</h3><p class="muted small">Создаёт профиль «Демо» с тремя сезонами выдуманных данных, чтобы увидеть, как выглядят графики и сигналы.</p>
          <button class="btn ghost small" id="demo">Добавить демо-профиль</button></section>
        <section class="panel"><h3>Сбросить всё</h3><button class="link danger" id="reset">Удалить все данные в этом браузере</button></section>
      </div>`;
    },
    mount: () => {
      mountParentNav();
      mountCloud();
      $$('.prof-row').forEach((f) => f.onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        S.updateProfile(f.dataset.id, { name: fd.get('name').trim(), grade: +fd.get('grade'), gender: fd.get('gender') || null });
        PO.toast('Сохранено');
      });
      $$('[data-delp]').forEach((b) => b.onclick = () => ask('Удалить профиль ребёнка со всей историей? Это нельзя отменить.', 'Удалить', () => { S.removeProfile(b.dataset.delp); render(); }));
      const add = $('#add');
      if (add) add.onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(add);
        S.addProfile({ name: fd.get('name').trim(), avatar: fd.get('avatar'), grade: 3 });
        S.currentWave();
        PO.toast('Профиль добавлен');
        render();
      };
      $('#pin').onsubmit = (e) => {
        e.preventDefault();
        S.setPin(new FormData(e.target).get('pin').trim());
        PO.toast(S.hasPin() ? 'PIN сохранён' : 'PIN убран');
        render();
      };
      $('#export').onclick = () => {
        const blob = new Blob([S.exportJSON()], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `karta-interesov-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      $('#import').onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        file.text().then((t) => ask('Заменить все текущие данные данными из файла?', 'Заменить', () => {
          try { S.importJSON(t); sessionStorage.setItem('po.parent', '1'); PO.toast('Данные восстановлены'); go('#/parent'); }
          catch (err) { PO.toast(err.message); }
        }));
      };
      $('#demo').onclick = () => { makeDemo(); PO.toast('Демо-профиль добавлен и выбран'); go('#/parent'); };
      $('#reset').onclick = () => ask('Удалить ВСЕ данные всех детей в этом браузере? Сначала сохраните резервную копию.', 'Удалить всё', () => { S.resetAll(); sessionStorage.removeItem('po.parent'); go('#/'); });
    },
  };

  // Демо: три сезона с правдоподобными данными. Математика растёт, искусство угасает.
  function makeDemo() {
    S.addProfile({ name: 'Демо', avatar: '🦉', grade: 3, birthYear: 2017 });
    const k = S.kid();
    const bias = [
      { math: 0.55, hum: 0.5, art: 0.75, sport: 0.4, comm: 0.5, nature: 0.6, home: 0.3 },
      { math: 0.7, hum: 0.55, art: 0.6, sport: 0.4, comm: 0.55, nature: 0.5, home: 0.3 },
      { math: 0.85, hum: 0.6, art: 0.45, sport: 0.35, comm: 0.6, nature: 0.5, home: 0.3 },
    ];
    const toAns = (b) => { const a = {}; PO.QUESTIONS.forEach((q) => { const x = b[q.sphere] + (Math.random() - 0.5) * 0.5; a[q.n] = x > 0.8 ? 2 : x > 0.5 ? 1 : x > 0.3 ? 0 : -1; }); return a; };
    const rat = [
      { math: { like: 3, can: 4 }, lang: { like: 3, can: 3 }, art: { like: 4, can: 3 }, nature: { like: 3, can: 3 } },
      { math: { like: 4, can: 4 }, lang: { like: 3, can: 4 }, art: { like: 3, can: 3 }, nature: { like: 3, can: 3 } },
      { math: { like: 5, can: 5 }, lang: { like: 4, can: 4 }, art: { like: 3, can: 3 }, nature: { like: 2, can: 3 } },
    ];
    const dreams = ['художник', 'архитектор', 'программист и космонавт'];
    [12, 6, 0].forEach((m, i) => {
      const d = new Date(); d.setMonth(d.getMonth() - m);
      const at = d.toISOString();
      const w = { id: S.uid(), startedAt: at, label: S.seasonLabel(at),
        childSurvey: { answers: toAns(bias[i]), completedAt: at },
        parentSurvey: { answers: toAns(bias[i]), completedAt: at },
        ratings: rat[i], facts: { engLevel: PO.ENGLISH_LEVELS[2 + Math.min(i, 2)] },
        dream: { job: dreams[i], sources: ['Книги', 'Мама или папа'], knowSomeone: i === 2, at } };
      k.waves.push(w);
      for (let t = 0; t < 6; t++) {
        const offered = shuffle(Object.keys(PO.TASK_TYPES)).slice(0, 3);
        const type = offered.includes('logic') && Math.random() < 0.45 + i * 0.15 ? 'logic' : offered[Math.floor(Math.random() * 3)];
        const task = PO.TASKS.find((x) => x.type === type);
        k.tasks.push({ id: S.uid(), at, waveId: w.id, type, taskId: task.id, offered, chosenFromDoors: true, liked: type === 'logic' ? 2 : Math.floor(Math.random() * 3), correct: true });
      }
    });
    ['prog', 'robot', 'architect', 'vet'].forEach((id) => { k.cards[id] = { openedAt: S.now(), quests: id === 'prog' ? { talk: { at: S.now(), note: 'с дядей' } } : {} }; });
    S.save();
  }

  // ---------- Роутер ----------
  let lastRoute = null;
  let lastView = null;
  function render() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    const hasKids = S.state.profiles.length > 0;
    if (hasKids && !S.active()) S.setActive(S.state.profiles[0].id);
    let view, arg;

    if (parts[0] === 'parent') {
      if (!S.hasPin()) sessionStorage.setItem('po.parent', '1');
      if (parts[1] === 'settings' && !hasKids) view = views.settings;
      else if (!unlocked()) view = views.gate;
      else {
        const map = { '': views.parent, summary: views.summary, survey: views.parentSurvey, ratings: views.ratings, diary: views.diary, history: views.history, wave: views.wave, settings: views.settings };
        view = map[parts[1] || ''] || views.parent;
        arg = parts[2];
      }
    } else if (!hasKids) {
      view = views.onboarding;
    } else {
      const map = { '': views.home, profiles: views.profiles, survey: views.survey, tasks: views.tasks, album: views.album, card: views.card, dream: views.dream, bracelets: views.bracelets, gallery: views.gallery, draw: views.draw };
      view = map[parts[0] || ''] || views.home;
      arg = parts[1];
    }

    const routeKey = location.hash;
    const changed = routeKey !== lastRoute;
    if (changed && lastView && lastView.leave) lastView.leave();
    if (changed) PO.log('nav', { to: routeKey || '#/', from: lastRoute });
    if (changed && view.enter) view.enter(arg);
    lastRoute = routeKey;
    lastView = view;
    document.body.classList.toggle('parent-mode', parts[0] === 'parent');
    root.innerHTML = gtext(view.html(arg));
    if (view.mount) view.mount(arg);
    if (changed) window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', render);
  PO.sync.onChange(() => { const b = document.querySelector('.sync-badge'); if (b) b.outerHTML = syncBadge(); });
  PO.log('session_start', { screen: `${screen.width}x${screen.height}`, viewport: `${innerWidth}x${innerHeight}`, ua: navigator.userAgent, standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true });
  render();
  PO.sync.schedule(1500);
})();
