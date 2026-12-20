// 소장님 홈(/t), 과정 지도(/c), 주차 페이지(/w/1-7). 주소를 보고 한 화면을 그린다.
import { esc, getKey, setKey, keyForm, toast, SLIDE_CSS } from '/common.js';
import { LANGS } from '/langs.js';

const root = document.getElementById('page');
const path = location.pathname;
const token = localStorage.getItem('hub.token') || '';
let key = getKey();
let me = { teacher: false, student: null, lang: 'ko' };

async function api(p, opts = {}) {
  const r = await fetch('/api/' + p, { ...opts, headers: { 'x-key': key, 'x-token': token, ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '불러오지 못했어요');
  return j;
}

const STATUS = { done: ['지남', 'done'], live: ['오늘', 'live'], plan: ['예정', 'plan'] };
const chip = (w, nextId) => {
  if (w.status === 'plan' && w.id === nextId) return '<span class="chip next">다음</span>';
  if (w.status === 'plan') return ''; // 예정은 표시하지 않음: 지남·오늘·다음만 보여 줘서 눈이 갈 곳을 줄인다
  const [t, c] = STATUS[w.status];
  return `<span class="chip ${c}">${t}</span>`;
};
const termWeek = (w) => `${w.term}학기 ${w.n}주`;

function bar(current) {
  const home = me.teacher ? '/t' : '/';
  const links = me.teacher
    ? [['/t', '홈'], ['/c', '과정 지도'], ['/stage', '무대'], ['/remote', '리모컨']]
    : [['/', '지금'], ['/c', '과정 지도']];
  return `<div class="bar"><a class="home" href="${home}">수업 허브</a><nav>${links.map(([h, t]) => `<a href="${h}" ${current === h ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav></div>`;
}

// ---------- 소장님 홈 ----------
async function homePage() {
  const [c, r] = await Promise.all([api('course'), api('roster')]);
  const flat = c.terms.flatMap((T) => T.phases.flatMap((P) => P.weeks.map((w) => ({ ...w, term: T.term }))));
  const next = flat.find((w) => w.id === c.next);
  const done = flat.filter((w) => w.status === 'done').slice(-3).reverse();
  const hero = c.live
    ? `<section class="card hero"><span class="kick">지금 수업 중 · 입장 코드 ${esc(c.live.code)}</span><h1>${esc(next ? termWeek(next) : c.live.week + '주')} · ${esc(c.live.title)}</h1>
        <div class="btns"><a class="btn" href="/stage">무대 열기</a><a class="btn light" href="/remote">리모컨 열기</a>${next ? `<a class="btn light" href="/w/${next.id}">주차 페이지</a>` : ''}</div></section>`
    : next
      ? `<section class="card hero"><span class="kick">다음 수업</span><h1>${esc(termWeek(next))} · ${esc(next.title)}</h1>
        <ul class="checks">${[['goals', '목표'], ['materials', '자료'], ['homework', '과제'], ['lesson', '허브 수업 데이터']].map(([k, t]) => `<li class="${next.ready[k] ? 'ok' : ''}">${t}${k === 'lesson' ? '' : ' 채움'}</li>`).join('')}</ul>
        <p class="muted">${next.ready.lesson ? '리모컨에서 이 수업을 열면 무대에 입장 코드가 뜹니다.' : '이 주차는 아직 허브 수업 데이터가 없어요. 슬라이드·퀴즈를 만들면 리모컨에 나타납니다.'}</p>
        <div class="btns"><a class="btn" href="/w/${next.id}">주차 페이지 열기</a><a class="btn light" href="/stage">무대</a><a class="btn light" href="/remote">리모컨</a></div></section>`
      : '';
  root.innerHTML = `${bar('/t')}
    <div><span class="kick">${esc(c.promise)}</span><h1 style="margin-top:4px">소장님 홈</h1></div>
    ${hero}
    <section class="sec"><header><h2>지난 수업</h2><a href="/c" class="muted">과정 지도 전체 →</a></header>
      ${done.length ? `<ul class="weeks">${done.map((w) => `<li><a href="/w/${w.id}"><span class="num">${w.num}주</span><span>${esc(termWeek(w))} · ${esc(w.title)}</span>${chip(w)}</a></li>`).join('')}</ul>` : '<p class="muted">아직 끝난 수업이 없어요.</p>'}
    </section>
    <section class="sec"><header><h2>학생 명단 <span class="muted" id="rc">${r.items.length}명</span></h2></header>
      <p class="muted">잘못 들어온 이름이나 테스트 학생은 빼세요. 두 번 누르면 빠지고, 그 학생이 올린 사진도 지워집니다. 지난 수업 응답은 기록에 남습니다.</p>
      <ul class="people" id="people"></ul></section>`;
  people(r.items);
}
function people(items) {
  const ul = root.querySelector('#people');
  root.querySelector('#rc').textContent = `${items.length}명`;
  const label = Object.fromEntries(LANGS.map((l) => [l.code, l.label]));
  ul.innerHTML = items.length ? items.map((p) => `<li><span>${esc(p.name)} <small>· ${esc(label[p.lang] || p.lang)}${p.photos ? ` · 사진 ${p.photos}` : ''}</small></span><button class="del" data-sid="${esc(p.sid)}">빼기</button></li>`).join('') : '<li class="muted">아직 들어온 학생이 없어요.</li>';
  ul.querySelectorAll('.del').forEach((b) => (b.onclick = async () => {
    if (!b.classList.contains('armed')) {
      b.classList.add('armed');
      b.textContent = '한 번 더 누르면 빠져요';
      setTimeout(() => { b.classList.remove('armed'); b.textContent = '빼기'; }, 3000);
      return;
    }
    try {
      const j = await api('roster', { method: 'POST', body: JSON.stringify({ remove: b.dataset.sid }) });
      people(j.items);
      toast('명단에서 뺐어요');
    } catch (e) {
      toast(e.message);
    }
  }));
}

// ---------- 과정 지도 ----------
async function mapPage() {
  const c = await api('course');
  root.innerHTML = `${bar('/c')}
    <div><span class="kick">두 학기 30주</span><h1 style="margin-top:4px">${esc(c.promise)}</h1></div>
    ${c.terms.map((T) => `<section class="term"><div><h2>${esc(T.title)}</h2><p class="muted">프로젝트: ${esc(T.project)}</p></div>
      ${T.phases.map((P) => `<div class="phase"><header><b>${esc(P.name)}</b><span class="muted">${esc(P.desc)}</span></header>
        <ul class="weeks">${P.weeks.map((w) => `<li><a href="/w/${w.id}" class="${w.integration ? 'integ' : ''}"><span class="num">${w.n}주</span><span>${esc(w.title)}</span>${chip(w, c.next)}</a></li>`).join('')}</ul></div>`).join('')}
    </section>`).join('')}
    <p class="muted">회색 바탕 주는 크리틱·통합 주간이에요.</p>`;
}

// ---------- 주차 페이지 ----------
let tab = 'sum';
let editing = false;
let lang = '';
async function weekPage(id) {
  if (!lang) lang = me.teacher ? 'ko' : localStorage.getItem('hub.pagelang') || me.lang || 'ko';
  const v = await api(`week/${id}${!me.teacher && lang !== 'ko' ? `?lang=${lang}` : ''}`);
  const statusLine = { done: '수업 뒤 · 기록이 채워졌어요', live: '지금 수업 중', plan: '수업 전 · 계획' }[v.status];
  const langSel = me.teacher ? '' : `<select class="langsel" id="lang" aria-label="Language">${LANGS.map((l) => `<option value="${l.code}" ${l.code === lang ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select>`;
  const sec = (title, inner, extra = '') => `<section class="sec"><header><h2>${title}</h2>${extra}</header>${inner}</section>`;
  const list = (arr, empty) => (arr && arr.length ? `<ul class="list">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="muted">${empty}</p>`);
  const goals = sec('오늘 끝나면 할 수 있는 것', list(v.goals, '아직 비어 있어요.'));
  const prep = sec('준비물', list(v.prep, '따로 준비할 것은 없어요.'));
  const mats = sec('자료', `${v.materials.length ? `<ul class="mats">${v.materials.map((m) => (m.url ? `<li><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.title || m.url)} ↗</a></li>` : `<li class="muted">${esc(m.title)}</li>`)).join('')}</ul>` : ''}
    ${v.slides && v.slides.length ? `<details ${tab === 'all' ? 'open' : ''}><summary class="muted" style="min-height:40px;display:flex;align-items:center;cursor:pointer">수업 슬라이드 ${v.slides.length}장 보기</summary><div class="slides" id="slides"></div></details>` : v.hasLesson ? '<p class="muted">수업 슬라이드는 수업이 끝나면 여기에 열려요.</p>' : ''}
    ${!v.materials.length && !(v.slides && v.slides.length) && !v.hasLesson ? '<p class="muted">아직 올린 자료가 없어요.</p>' : ''}`);
  const recap = sec('중요했던 것', v.recap.length ? `<ol class="recap">${v.recap.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : `<p class="muted">${v.status === 'done' ? '소장님이 곧 세 줄로 정리해 둘 거예요.' : '수업이 끝나면 세 줄로 정리돼요.'}</p>`);
  const hw = sec('해 보기 · 과제', list(v.homework, '이번 주 과제는 없어요.'));
  const flow = sec('흐름', `<ol class="flow">${v.flow.map((f) => `<li><span>${esc(f.t)}</span><div>${esc(f.name)}<small>${esc(f.what)}</small></div></li>`).join('')}</ol>
    ${v.record ? `<h3>실제로 한 단계</h3><ul class="steps">${v.record.steps.map((s) => `<li class="${s.done ? '' : 'skip'}">${esc(s.title)}</li>`).join('')}</ul>` : ''}`);
  const rec = v.record ? sec('기록', recordHtml(v.record), `<span class="muted">${new Date(v.record.date).toLocaleDateString('ko-KR')} · 참여 ${v.record.attended}명</span>`) : '';
  const teacherTools = me.teacher ? `<div class="btns"><button class="btn light" id="edit">${editing ? '고치기 닫기' : '이 주차 고치기'}</button>${v.hasLesson ? '<a class="btn light" href="/remote">리모컨에서 이 수업 열기</a>' : ''}</div>` : '';
  const body = editing ? editHtml(v) : tab === 'sum' ? goals + mats + recap + hw : goals + prep + flow + mats + rec + recap + hw;
  root.innerHTML = `${bar('/c')}
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><div><span class="kick">${esc(termWeek(v))} · 전체 ${v.num} / ${v.total}주${v.integration ? ' · 크리틱·통합 주간' : ''}</span>
      <h1 style="margin-top:4px">${esc(v.title)}</h1><p class="muted">${esc(statusLine)}${v.criteria ? ` · 고를 때 쓰는 기준: ${esc(v.criteria)}` : ''}</p></div>${langSel}</div>
    ${teacherTools}
    ${editing ? '' : `<div class="tabs" role="tablist"><button role="tab" data-tab="sum" aria-selected="${tab === 'sum'}">요약</button><button role="tab" data-tab="all" aria-selected="${tab === 'all'}">전체 기록</button></div>`}
    ${body}
    <nav class="pager">${v.prev ? `<a href="/w/${v.prev.id}"><small>← 이전 주</small>${esc(v.prev.title)}</a>` : '<span></span>'}${v.next ? `<a class="next" href="/w/${v.next.id}"><small>다음 주 →</small>${esc(v.next.title)}</a>` : ''}</nav>`;
  root.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; weekPage(id); }));
  const sel = root.querySelector('#lang');
  if (sel) sel.onchange = () => { lang = sel.value; localStorage.setItem('hub.pagelang', lang); weekPage(id); };
  const ed = root.querySelector('#edit');
  if (ed) ed.onclick = () => { editing = !editing; weekPage(id); };
  // 슬라이드는 펼칠 때 그린다
  const det = root.querySelector('details');
  const paint = () => {
    const box = root.querySelector('#slides');
    if (!box || box.childElementCount) return;
    const u = box.clientWidth / 100;
    v.slides.forEach((s) => {
      const f = document.createElement('iframe');
      f.title = s.title;
      f.setAttribute('sandbox', '');
      f.srcdoc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>:root{--u:${u}px}${SLIDE_CSS}body{padding:${u * 4}px ${u * 5}px;box-sizing:border-box}</style></head><body>${s.html}</body></html>`;
      box.append(f);
    });
  };
  if (det) { det.ontoggle = paint; if (det.open) paint(); }
  if (editing) wireEdit(id, v);
}

function recordHtml(r) {
  const parts = r.items.map((i) => {
    let inner = '';
    if (i.options) {
      const max = Math.max(...i.options.map((o) => o.pct));
      inner = `<div class="bars">${i.options.map((o) => `<div class="barrow ${o.correct || (i.rate === undefined && o.pct === max && max > 0) ? 'win' : ''}"><i style="width:${o.pct}%"></i><div><span>${esc(o.text)}${o.correct ? ' · 정답' : ''}</span><b>${o.pct}%</b></div></div>`).join('')}</div>`;
      if (i.reasons && i.reasons.length) inner += `<ul class="quotes">${i.reasons.map((x) => `<li>${esc(x.text)} <small>· ${esc(x.choice)}${x.name ? ` · ${esc(x.name)}` : ''}</small></li>`).join('')}</ul>`;
    } else if (i.texts) {
      inner = `<ul class="quotes">${i.texts.map((x) => `<li>${esc(x.text)}${x.name ? ` <small>· ${esc(x.name)}</small>` : ''}</li>`).join('')}</ul>`;
    } else if (i.rows) {
      inner = i.lastOnly
        ? `<p class="muted">반 친구들이 헷갈렸던 것 (이름 없이)</p><ul class="quotes">${i.rows.map((x) => `<li>${esc(x.values[0])}</li>`).join('')}</ul>`
        : `<ul class="quotes">${i.rows.map((x) => `<li>${x.values.map((val, k) => (val ? `<div><small>${esc(i.fields[k])}</small><br>${esc(val).replace(/\n/g, '<br>')}</div>` : '')).join('')}<small>${esc(x.name)}</small></li>`).join('')}</ul>`;
    }
    return `<div class="rec"><b>${esc(i.title)}</b>${i.question ? `<span class="muted">${esc(i.question)}</span>` : ''}<span class="muted">응답 ${i.n}명${i.rate !== undefined ? ` · 정답률 ${i.rate}%` : ''}</span>${inner}</div>`;
  });
  if (r.photos && r.photos.length) {
    parts.unshift(`<div class="rec"><b>좋아보이는 이유 · ${r.photos.length}장</b><div class="photos">${r.photos.map((p) => `<figure><img src="/img/${esc(p.id)}/t" alt="${esc(p.what || '')}" loading="lazy"><figcaption><b>${esc(p.name)}</b> ${esc(p.why)}</figcaption></figure>`).join('')}</div></div>`);
  }
  return parts.join('') || '<p class="muted">남은 응답이 없어요.</p>';
}

function editHtml(v) {
  const ta = (k, label, val, hint) => `<div class="edit" style="display:flex;flex-direction:column;gap:6px"><label for="e-${k}">${label}</label><textarea class="field" id="e-${k}" rows="${Math.max(3, val.length + 1)}">${esc(val.join('\n'))}</textarea>${hint ? `<span class="muted">${hint}</span>` : ''}</div>`;
  return `<section class="sec"><p class="muted">한 줄에 하나씩 적어요. 비워 두면 커리큘럼 기본값이 보여요.</p>
    ${ta('goals', '오늘 끝나면 할 수 있는 것 (3개 이하)', v.goals)}
    ${ta('prep', '준비물', v.prep)}
    ${ta('materials', '자료', v.materials.map((m) => (m.url ? `${m.title} | ${m.url}` : m.title)), '예: 조닝 참고 영상 | https://youtu.be/...')}
    ${ta('homework', '해 보기 · 과제', v.homework)}
    ${ta('recap', '중요했던 것 (세 줄)', v.recap.length ? v.recap : v.draft || [], v.record ? '' : '수업이 끝나면 AI 초안을 만들 수 있어요.')}
    <div class="btns"><button class="btn" id="save">저장</button>${v.record ? '<button class="btn light" id="draft">AI 초안 만들기</button>' : ''}</div></section>`;
}
function wireEdit(id, v) {
  const val = (k) => root.querySelector('#e-' + k).value;
  root.querySelector('#save').onclick = async () => {
    try {
      await api(`week/${id}`, { method: 'POST', body: JSON.stringify({ goals: val('goals'), prep: val('prep'), materials: val('materials'), homework: val('homework'), recap: val('recap') }) });
      editing = false;
      toast('저장했어요');
      weekPage(id);
    } catch (e) {
      toast(e.message);
    }
  };
  const d = root.querySelector('#draft');
  if (d) d.onclick = async () => {
    d.disabled = true;
    d.textContent = '쓰는 중…';
    try {
      const j = await api(`week/${id}/draft`, { method: 'POST' });
      root.querySelector('#e-recap').value = j.draft.join('\n');
      toast('초안을 넣었어요. 고친 뒤 저장하세요');
    } catch (e) {
      toast(e.message);
    }
    d.disabled = false;
    d.textContent = 'AI 초안 만들기';
  };
}

// ---------- 시작 ----------
async function main() {
  try {
    me = await api('whoami');
    if (key && !me.teacher) { setKey(''); key = ''; } // 틀린 열쇠는 잊는다
  } catch {
    /* 연결 문제는 아래에서 다시 드러난다 */
  }
  try {
    if (path === '/t') {
      if (!me.teacher) return keyForm(root, () => location.reload());
      return await homePage();
    }
    if (path === '/c') return await mapPage();
    const m = path.match(/^\/w\/([12]-\d{1,2})$/);
    if (m) return await weekPage(m[1]);
    location.replace('/c');
  } catch (e) {
    root.innerHTML = `${bar('')}<p class="muted">${esc(e.message)}</p>`;
  }
}
main();
