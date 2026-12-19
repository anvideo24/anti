import { connect, esc, getKey, setKey, keyForm, toast } from '/common.js';

const root = document.getElementById('stage');
const SLIDE_CSS = `
  @import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css');
  html,body{margin:0;height:100%}
  body{font-family:'Pretendard Variable',Pretendard,'Apple SD Gothic Neo','Noto Sans KR',system-ui,sans-serif;color:#111418;word-break:keep-all;font-size:calc(var(--u)*1.9);line-height:1.55}
  .kicker{color:#2b59c3;font-weight:700;font-size:calc(var(--u)*1.25);margin:0 0 1vh}
  h1{font-size:calc(var(--u)*3.6);line-height:1.2;margin:0 0 3vh}
  ul,ol{margin:0;padding-left:1.4em}li{margin:0.6vh 0}p{margin:2vh 0 0}b{font-weight:800}`;

let lastKey = '';
// 무대 글자 단위(px): 가로 화면은 너비의 1%, 세로 화면은 2.3%
const unit = () => (innerWidth * (innerHeight > innerWidth ? 2.3 : 1)) / 100;
let lastView = null;
let qrFor = '';
let qrSvg = '';

function start(key) {
  connect(
    (m) => {
      if (m.t === 'denied') { setKey(''); return keyForm(root, () => location.reload()); }
      if (m.t === 'error' || m.t === 'toast') return toast(m.text);
      if (m.t === 'caption') return subtitles(m.c);
      if (m.t === 'state') {
        const k = JSON.stringify(m.view);
        if (k !== lastKey) { lastKey = k; lastView = m.view; render(m.view); }
      }
    },
    (api) => api.send({ t: 'hello', role: 'stage', key }),
  );
}

function qr(code) {
  const url = `${location.origin}/?c=${code}`;
  if (qrFor !== url && window.qrcode) {
    const q = window.qrcode(0, 'M');
    q.addData(url);
    q.make();
    qrSvg = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }).replace('<svg ', '<svg role="img" aria-label="입장 QR 코드" ');
    qrFor = url;
  }
  return qrSvg;
}

function render(v) {
  if (!v.live) {
    root.dataset.slide = '';
    root.innerHTML = v.last
      ? `<div class="end"><p class="note">${esc(v.last.week)}주차 · ${esc(v.last.title)}</p><h1>오늘 수업 끝</h1><p class="note">오늘 응답은 각자의 기록에 남았어요.</p></div>`
      : `<div class="end"><h1>수업 허브</h1><p class="note">리모컨에서 수업을 시작하면 이 화면이 바뀝니다.</p></div>`;
    return;
  }
  const slideKey = v.kind === 'slide' ? `${v.i}|${v.slide.html}` : '';
  if (slideKey && root.dataset.slide === slideKey) {
    const j = root.querySelector('.join b');
    if (j) j.textContent = v.online;
    return;
  }
  root.dataset.slide = slideKey;
  const top = `<div class="bar-top"><span>${esc(v.week)}주차 · ${esc(v.title)}</span><span>${v.first ? '' : `입장 코드 <b style="color:var(--ink)">${esc(v.code)}</b>`}</span></div>`;
  let content = '';
  if (v.kind === 'slide') {
    const join = v.first
      ? `<div class="join">${qr(v.code)}<span class="note">QR을 찍거나 코드를 넣으세요</span><span class="code">${esc(v.code)}</span><span style="font-size:calc(var(--u) * 1.8)">들어온 사람 <b>${v.online}</b> / ${v.classSize}</span></div>`
      : '';
    content = `<div class="content"><iframe class="slide" title="${esc(v.slide.title)}" sandbox></iframe>${join}</div>`;
  } else if (v.kind === 'gallery') {
    content = `<div class="content">${gallery(v.gallery)}</div>`;
  } else {
    content = `<div class="content"><div class="act">${activity(v)}</div></div>`;
  }
  root.innerHTML = top + content;
  const frame = root.querySelector('iframe.slide');
  if (frame) frame.srcdoc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>:root{--u:${unit()}px}${SLIDE_CSS}</style></head><body>${v.slide.html}</body></html>`;
  requestAnimationFrame(() => root.querySelectorAll('.fill[data-w]').forEach((el) => (el.style.width = el.dataset.w)));
}

function activity(v) {
  const s = v.step;
  const kicker = `<span class="kicker">${esc(s.title)}</span>`;
  const q = `<p class="q">${esc(s.question)}</p>`;
  const count = v.phase === 'open' || v.phase === 'closed' ? `<span class="count">응답 <b>${v.count}</b> / ${v.classSize}${v.phase === 'closed' ? ' · 마감' : ''}</span>` : '';
  const spacer = '<div style="flex:1"></div>';
  if (s.kind === 'reflect') return kicker + q + `<p class="note">적은 내용은 소장님만 봅니다.</p>` + spacer + count;
  if (s.kind === 'pick') {
    if (v.phase === 'revealed') {
      const rows = (v.picks || []).map((p) => `<div class="pick"><b>${esc(p.name)}</b><b>${esc(p.choice)}</b><span>${esc(p.reason)}</span></div>`).join('');
      return kicker + `<div class="picks">${rows || '<p class="note">아직 고른 사람이 없어요.</p>'}</div>`;
    }
    return kicker + q + `<p class="note">한 문장 근거를 붙여서 보내 주세요.</p>` + spacer + count;
  }
  if (s.kind === 'ask' && !s.options) {
    if (v.phase === 'revealed') return kicker + q + `<div class="texts">${(v.texts || []).map((t) => `<div>${esc(t)}</div>`).join('')}</div>`;
    return kicker + q + spacer + count;
  }
  const shown = v.phase === 'revealed';
  const rows = s.options
    .map((o, k) => {
      const pct = shown ? v.pcts[k] : 0;
      const win = shown && (v.correct === null ? pct === Math.max(...v.pcts) && pct > 0 : v.correct === k);
      return `<div class="opt-row${win ? ' win' : ''}"><div class="fill grow" data-w="${pct}%" style="width:0"></div><div class="txt"><span>${esc(o)}</span>${shown ? `<b>${pct}%</b>` : ''}</div></div>`;
    })
    .join('');
  const note = shown && v.explain ? `<p class="note">${esc(v.explain)}</p>` : '';
  return kicker + q + `<div class="rows${s.kind === 'vote' ? ' one' : ''}">${rows}</div>` + note + spacer + count;
}

const key = getKey();
if (key) start(key);
else keyForm(root, (k) => start(k));

// 창 크기가 바뀌면(프로젝터 연결·전체 화면) 슬라이드 글자 크기를 다시 잡는다
let rt;
addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => { if (lastView) { root.dataset.slide = ''; render(lastView); } }, 150);
});
// 화면을 두 번 누르면 전체 화면
addEventListener('dblclick', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()));

// 발표 자막: 어떤 화면 위에도 아래쪽에 한국어로 뜬다
function subtitles(c) {
  let el = document.getElementById('subs');
  if (!c) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'subs';
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  const lines = c.lines.slice(-2).map((l) => `<p class="${l.waiting ? 'wait' : ''}">${esc(l.text)}</p>`).join('');
  const partial = c.partial ? (c.speakerLang === 'ko' ? c.partial : '…') : '';
  el.innerHTML = `<span class="who">${esc(c.speaker)} · ${esc(c.speakerLabel)}${c.speakerLang === 'ko' ? '' : ' → 한국어'}</span>${lines}${partial ? `<p class="part">${esc(partial)}</p>` : ''}${!lines && !partial ? '<p class="part">발표가 시작되면 자막이 나와요</p>' : ''}`;
}

// 좋아보이는 이유: 모아 보기, 또는 한 장 크게
function gallery(g) {
  if (g.spot) {
    const p = g.spot;
    return `<div class="spot"><img src="/img/${esc(p.id)}/f" alt="${esc(p.what || '')}"><div class="spot-txt">
      <span class="kicker">${esc(g.title)} · ${esc(p.name)}</span>${p.what ? `<p class="what">${esc(p.what)}</p>` : ''}
      <p class="why">${esc(p.why)}</p>${p.orig ? `<p class="note">${esc(p.orig.why)}</p>` : ''}</div></div>`;
  }
  if (!g.items.length) return `<div class="end"><span class="kicker">${esc(g.title)}</span><h1 style="font-size:calc(var(--u) * 3.4)">아직 올라온 사진이 없어요</h1><p class="note">학생 폰 첫 화면의 "사진 올리기"로 모아요.</p></div>`;
  const items = g.items.slice(-30).map((p) => `<figure><img src="/img/${esc(p.id)}/t" alt=""><figcaption><b>${esc(p.name)}</b> ${esc(p.what || '')}</figcaption></figure>`).join('');
  return `<div class="act"><span class="kicker">${esc(g.title)} · ${g.items.length}장</span><div class="wall">${items}</div></div>`;
}
