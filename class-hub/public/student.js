import { connect, esc, toast } from '/common.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let token = localStorage.getItem('hub.token') || '';
let screen = 'loading'; // loading | join | pending | live | idle
let view = null;
let lastKey = '';
let lastMode = '';
let editing = false;
let records = null;
const drafts = {}; // stepId -> { choice, reason, text, fields }

const hub = connect(onMessage, (api) => api.send({ t: 'hello', role: 'student', token }));

function onMessage(m) {
  if (m.t === 'need_join') return show('join', { live: m.live });
  if (m.t === 'join_error') return toast(m.text);
  if (m.t === 'pending') return show('pending', { name: m.name });
  if (m.t === 'joined') {
    token = m.token;
    localStorage.setItem('hub.token', token);
    if (params.has('c')) history.replaceState(null, '', '/');
    return;
  }
  if (m.t === 'toast') return toast(m.text);
  if (m.t === 'records') {
    records = m.items;
    if (screen === 'idle') renderIdle();
    return;
  }
  if (m.t === 'state') {
    view = m.view;
    const key = JSON.stringify(view);
    if (key === lastKey) return;
    lastKey = key;
    if (!view.live) {
      screen = 'idle';
      hub.send({ t: 'records' });
      return renderIdle();
    }
    screen = 'live';
    if (view.mode !== 'sent') editing = false;
    if (view.mode === 'answer' && lastMode !== 'answer' && lastMode) navigator.vibrate?.(40);
    lastMode = view.mode;
    renderLive();
  }
}

function show(name, data) {
  screen = name;
  if (name === 'join') renderJoin(data);
  if (name === 'pending') {
    app.innerHTML = `<div class="body center enter"><p class="big">${esc(data.name)}님, 잠시만요</p><p class="muted">같은 이름으로 들어온 기록이 있어요. 소장님이 확인하면 바로 이어집니다.</p></div>`;
  }
}

function renderJoin({ live }) {
  const code = (params.get('c') || '').replace(/\D/g, '').slice(0, 4);
  app.innerHTML = `
    <form class="body enter" id="join">
      <p class="big">AI로 공간 디자인 잘하기에 오신 걸 환영해요</p>
      ${live ? '' : '<p class="muted">아직 열린 수업이 없어요. 수업이 시작되면 화면의 코드를 넣어 주세요.</p>'}
      <label for="code">수업 코드</label>
      <input id="code" class="field" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="one-time-code" value="${esc(code)}" placeholder="화면의 네 자리 숫자" required>
      <label for="name">반에서 불릴 이름</label>
      <input id="name" class="field" maxlength="20" autocomplete="nickname" placeholder="예: 지우" required>
      <div class="spacer"></div>
      <button class="main">들어가기</button>
    </form>`;
  const f = app.querySelector('#join');
  // f.name은 폼 자신의 name 속성이라 입력칸을 id로 직접 찾는다
  const codeIn = f.querySelector('#code');
  const nameIn = f.querySelector('#name');
  (code ? nameIn : codeIn).focus();
  f.onsubmit = (e) => {
    e.preventDefault();
    hub.send({ t: 'join', code: codeIn.value.trim(), name: nameIn.value.trim() });
  };
}

function header() {
  const dots = view.map.map((x) => `<i class="${x.state === 'next' ? '' : x.state}"></i>`).join('');
  return `<div class="top">
    <div class="where"><span>${esc(view.week)}주차 · ${esc(view.title)}</span><div class="dots" aria-hidden="true">${dots}</div></div>
    <button class="help" id="help" aria-pressed="${view.help}">${view.help ? '신호 보냄' : '막혔어요'}</button>
  </div>`;
}

function renderLive() {
  const v = view;
  let body = '';
  const mode = v.mode === 'sent' && editing ? 'answer' : v.mode;
  if (mode === 'watch') {
    body = `<div class="body enter"><p class="big">화면을 보세요</p><p class="muted">오늘의 지도</p>
      <ol class="map">${v.map.map((x) => `<li class="${x.state}">${esc(x.title)}</li>`).join('')}</ol></div>`;
  } else if (mode === 'answer') body = form(v.step, v.mine);
  else if (mode === 'sent') {
    body = `<div class="body center enter">
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true" style="align-self:center"><circle cx="28" cy="28" r="26" fill="#eef3fc"/><path d="M17 29l7 7 15-16" fill="none" stroke="#2b59c3" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <p class="big">보냈어요</p><p class="muted">소장님이 곧 결과를 보여 줄 거예요.</p>
      <button class="ghost" id="edit" style="align-self:center">고치기</button></div>`;
  } else if (mode === 'closed') {
    body = `<div class="body center enter"><p class="big">마감됐어요</p><p class="muted">화면을 보세요.</p></div>`;
  } else if (mode === 'result') body = result(v.step, v.result);
  app.innerHTML = header() + body;
  wire(v.step);
}

function form(s, mine) {
  const d = (drafts[s.id] ||= seed(s, mine));
  const q = `<p class="q">${esc(s.question)}</p>`;
  if (s.kind === 'ask' && !s.options) {
    return `<form class="body enter" id="f">${q}<label for="t">내 답</label><textarea id="t" class="field" rows="4" maxlength="500">${esc(d.text || '')}</textarea><div class="spacer"></div><button class="main">보내기</button></form>`;
  }
  if (s.kind === 'ask' || s.kind === 'vote') {
    const big = s.kind === 'vote' ? ' style="min-height:76px;justify-content:center;font-size:20px"' : '';
    return `<form class="body enter" id="f">${s.kind === 'vote' ? `<p class="muted">${esc(s.title)}</p>` : ''}${q}
      ${s.options.map((o, k) => `<button type="button" class="opt" data-k="${k}" aria-pressed="${d.choice === k}"${big}>${esc(o)}</button>`).join('')}
      <div class="spacer"></div><button class="main" ${d.choice === undefined ? 'disabled' : ''}>보내기</button></form>`;
  }
  if (s.kind === 'pick') {
    return `<form class="body enter" id="f">${q}
      <div class="grid2">${s.options.map((o, k) => `<button type="button" class="opt" data-k="${k}" aria-pressed="${d.choice === k}">${esc(o)}</button>`).join('')}</div>
      <label for="r">${esc(s.reasonLabel || '왜 이 안인가요?')}</label>
      <textarea id="r" class="field" rows="3" maxlength="300">${esc(d.reason || '')}</textarea>
      <div class="spacer"></div><button class="main" ${d.choice === undefined ? 'disabled' : ''}>보내기</button></form>`;
  }
  if (s.kind === 'reflect') {
    return `<form class="body enter" id="f"><p class="q">${esc(s.title)}</p>
      ${(s.fields || []).map((fd, k) => `<label for="x${k}">${esc(fd.label)}</label>${fd.multiline ? `<textarea id="x${k}" class="field" rows="4" maxlength="500">${esc(d.fields[k] || '')}</textarea>` : `<input id="x${k}" class="field" maxlength="500" value="${esc(d.fields[k] || '')}">`}`).join('')}
      <div class="spacer"></div><button class="main">보내기</button><p class="muted" style="text-align:center">적은 내용은 소장님만 봅니다.</p></form>`;
  }
  return '';
}

function seed(s, mine) {
  if (mine === undefined) return { fields: [] };
  if (s.kind === 'pick') return { choice: mine.choice, reason: mine.reason, fields: [] };
  if (s.kind === 'reflect') return { fields: [...mine] };
  if (s.kind === 'ask' && !s.options) return { text: mine, fields: [] };
  return { choice: mine, fields: [] };
}

function result(s, r) {
  let kicker = '결과 공개', title = '', body = '';
  if (s.kind === 'ask' && r.correctText !== undefined) {
    kicker = !r.answered ? '답하지 않았어요' : r.isCorrect ? '맞았어요' : '아쉬워요';
    title = `정답: ${r.correctText}`;
    body = `${r.explain ? r.explain + ' ' : ''}반 전체 정답률은 ${r.rate}%예요.`;
  } else if (r.pcts) {
    title = s.options.map((o, k) => `${o} ${r.pcts[k]}%`).join(' · ');
    body = s.kind === 'vote' ? '이제 근거를 하나씩 들어 볼게요.' : '화면에서 반 전체의 답을 보세요.';
  } else if (s.kind === 'pick') {
    kicker = '내가 고른 안';
    title = r.choice || '고르지 않았어요';
    body = `${r.reason ? esc(r.reason) + ' · ' : ''}이 선택과 이유는 내 기록에 남아요.`;
    return `<div class="body center enter"><p class="muted">${kicker}</p><p class="big">${esc(title)}</p><p class="muted">${body}</p></div>`;
  } else {
    title = '화면을 보세요';
  }
  return `<div class="body center enter"><p class="muted">${esc(kicker)}</p><p class="big">${esc(title)}</p><p class="muted">${esc(body)}</p></div>`;
}

function wire(s) {
  const help = app.querySelector('#help');
  if (help) help.onclick = () => hub.send({ t: 'help', on: !view.help });
  const edit = app.querySelector('#edit');
  if (edit) edit.onclick = () => { editing = true; renderLive(); };
  const f = app.querySelector('#f');
  if (!f || !s) return;
  const d = drafts[s.id];
  const submit = f.querySelector('.main');
  f.querySelectorAll('.opt').forEach((b) => {
    b.onclick = () => {
      d.choice = Number(b.dataset.k);
      f.querySelectorAll('.opt').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      submit.disabled = false;
    };
  });
  f.addEventListener('input', (e) => {
    if (e.target.id === 'r') d.reason = e.target.value;
    if (e.target.id === 't') d.text = e.target.value;
    if (/^x\d$/.test(e.target.id)) d.fields[Number(e.target.id.slice(1))] = e.target.value;
  });
  f.onsubmit = (e) => {
    e.preventDefault();
    let value;
    if (s.kind === 'pick') value = { choice: d.choice, reason: d.reason || '' };
    else if (s.kind === 'reflect') value = (s.fields || []).map((_, k) => d.fields[k] || '');
    else if (s.kind === 'ask' && !s.options) value = d.text || '';
    else value = d.choice;
    editing = false;
    hub.send({ t: 'answer', stepId: s.id, value });
  };
}

function renderIdle() {
  const latest = records && records.find((r) => r.latest);
  const label = { ask: '질문', vote: '투표', pick: '고른 안', reflect: '출구 티켓' };
  const list = (records || [])
    .map((r) => `<section class="rec"><h2>${esc(r.week)}주차 · ${esc(r.title)}</h2>${r.items.map((it) => `<div class="row"><span>${esc(it.title || label[it.kind])}</span><span>${esc(it.text)}</span></div>`).join('')}</section>`)
    .join('');
  app.innerHTML = `
    <div class="top"><div class="where"><span>${esc(view ? view.name : '')}</span></div></div>
    <div class="body enter">
      <p class="big">${latest ? '오늘 기록됐어요' : '수업이 열리면 여기에 할 일이 나타나요'}</p>
      ${records && records.length ? list : '<p class="muted">아직 쌓인 기록이 없어요.</p>'}
    </div>`;
}
