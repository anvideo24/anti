import { connect, esc, getKey, setKey, keyForm, toast } from '/common.js';
import { speechSupported, createSpeaker } from '/speech.js';

const root = document.getElementById('remote');
let hub;
let v = null;
const open = { missing: false, steps: false, cap: false };
let cap = null; // 자막(한국어로 본 것)
let me = null; // 소장님이 발표자일 때 이 폰의 음성 인식
let micOn = false;
let armEnd = 0;

const PHASE = { ready: '설명 중 · 학생 화면은 쉬는 중', open: '열림 · 학생이 답하는 중', closed: '마감 · 아직 공개 전', revealed: '결과 공개됨' };

function start(key) {
  hub = connect(
    (m) => {
      if (m.t === 'denied') { setKey(''); return keyForm(root, () => location.reload()); }
      if (m.t === 'error' || m.t === 'toast') return toast(m.text);
      if (m.t === 'caption') return onCaption(m);
      if (m.t === 'state') { v = m.view; render(); }
    },
    (api) => api.send({ t: 'hello', role: 'remote', key }),
  );
}
const cmd = (op, extra = {}) => hub.send({ t: 'cmd', op, ...extra });

function mainLabel() {
  const last = v.i === v.steps.length - 1;
  if (v.kind === 'slide' || v.kind === 'gallery') return last ? '수업 끝내기' : '다음';
  if (v.phase === 'ready') return '활동 열기';
  if (v.phase === 'open') return '마감하기';
  if (v.phase === 'closed' && v.kind !== 'reflect') return '결과 공개';
  return last ? '수업 끝내기' : '다음';
}

function summary(s, heading) {
  if (!s) return '';
  const asks = s.asks.map((a) => `<li>${esc(a.title)} · ${a.rate === null ? '응답 없음' : `정답률 ${a.rate}% (${a.n}명)`}</li>`).join('');
  const confused = s.confused.map((c) => `<li>${esc(c.text)} <span style="color:var(--sub)">· ${esc(c.name)}</span></li>`).join('');
  return `<section class="card sum"><small>${esc(heading)} · ${esc(s.week)}주차 ${esc(s.title)} (소장님만 보임)</small>
    <span>참여 ${s.attended}명</span>
    ${asks ? `<ul>${asks}</ul>` : ''}
    ${confused ? `<small>헷갈린 것 ${s.confused.length}건 · 다음 주 복습 퀴즈 후보</small><ul>${confused}</ul>` : ''}
    ${s.noReflect.length ? `<small>출구 티켓 안 낸 사람</small><span>${s.noReflect.map(esc).join(', ')}</span>` : ''}
  </section>`;
}

function onCaption(m) {
  cap = m.c;
  const mine = !!(m.c && m.me);
  if (mine && !me) {
    me = createSpeaker({
      lang: 'ko-KR',
      onText: (text, final) => hub.send({ t: 'say', text, final, lang: 'ko' }),
      onState: (st) => {
        micOn = st === 'on';
        if (st === 'denied') toast('마이크 권한을 허용해 주세요');
        if (v) render();
      },
    });
  }
  if (!mine && me) { me.stop(); me = null; micOn = false; }
  const box = root.querySelector('#rcap');
  if (box) box.textContent = cap && cap.lines.length ? cap.lines[cap.lines.length - 1].text : '아직 자막이 없어요';
}

function captionPanel() {
  if (!open.cap && !v.caption) return '';
  if (v.caption) {
    const teacher = v.caption.speaker === 'teacher';
    const last = cap && cap.lines.length ? cap.lines[cap.lines.length - 1].text : '아직 자막이 없어요';
    return `<section class="card"><small>발표 자막 켜짐</small><strong>${esc(v.caption.name)}</strong>
      <span id="rcap">${esc(last)}</span>
      ${teacher ? (speechSupported ? `<button class="mini" id="tmic" style="margin-top:8px;min-height:44px">${micOn ? '멈추기' : '말하기 시작(한국어)'}</button>` : '<span>이 브라우저는 음성 인식이 안 돼요. Chrome이나 Safari로 여세요.</span>') : ''}
      <button class="mini dim" id="capoff" style="margin-top:8px;min-height:44px">자막 끄기</button></section>`;
  }
  const people = (v.people || []).map((p) => `<button data-speaker="${esc(p.sid)}">${esc(p.name)} <span style="color:var(--sub)">· ${esc(p.lang)}</span></button>`).join('');
  return `<section class="card"><small>누가 말하나요? 말한 내용이 무대에는 한국어로, 학생 폰에는 각자 고른 언어로 나옵니다.</small>
    <div class="steps"><button data-speaker="teacher">소장님(이 폰)</button>${people || ''}</div>
    ${people ? '' : '<span>접속한 학생이 아직 없어요</span>'}</section>`;
}

// 좋아보이는 이유: 누르면 무대에 크게, 다시 누르면 내림
function galleryPicker(g) {
  if (!g.items.length) return '<section class="card"><small>좋아보이는 이유</small><span>지난 수업 이후 올라온 사진이 없어요</span></section>';
  return `<section class="card"><small>좋아보이는 이유 · ${g.items.length}장 · 누르면 무대에 크게</small><div class="thumbs">
    ${g.items.map((p) => `<button data-spot="${esc(p.id)}" aria-pressed="${g.spot === p.id}"><img src="/img/${esc(p.id)}/t" alt=""><span>${esc(p.name)}</span></button>`).join('')}
  </div></section>`;
}

function render() {
  if (!v.live) {
    root.innerHTML = `
      <div class="top"><a class="rhome" href="/t">← 홈</a><span>등록 학생 ${v.rosterSize}명</span></div>
      <p style="margin:8px 0 0;font-size:24px;font-weight:700">어떤 수업을 열까요?</p>
      ${v.lessons.map((l) => `<button class="lesson" data-id="${esc(l.id)}"><b>${esc(l.week)}주차 · ${esc(l.title)}</b><span>누르면 수업 코드가 생기고 무대에 입장 화면이 뜹니다</span></button>`).join('')}
      ${summary(v.summary, '지난 수업 요약')}`;
    root.querySelectorAll('.lesson').forEach((b) => (b.onclick = () => cmd('start', { lessonId: b.dataset.id })));
    return;
  }
  const isAct = v.kind !== 'slide' && v.kind !== 'gallery';
  const showCount = isAct && v.phase !== 'ready';
  root.innerHTML = `
    <div class="top"><span><a class="rhome" href="/t">← 홈</a> · ${esc(v.week)}주차 · ${esc(v.title)}</span><span>${v.i + 1} / ${v.steps.length} · 코드 ${esc(v.code)}</span></div>
    <div class="card"><small>지금</small><strong>${esc(v.stepTitle)}</strong><span>${isAct ? PHASE[v.phase] : `${v.kind === 'gallery' ? '갤러리' : '슬라이드'} · 접속 ${v.online}명`}</span></div>
    ${showCount ? `<div class="count"><b>${v.count}</b><span>/ ${v.classSize}명 응답${v.missing.length ? ` · 접속 중 미응답 ${v.missing.length}명` : ''}</span></div>
      ${v.missing.length ? `<details id="missing" ${open.missing ? 'open' : ''}><summary>아직 안 낸 사람 보기</summary>${v.missing.map(esc).join(', ')}</details>` : ''}` : ''}
    ${v.pending.map((p) => `<div class="alert req"><span>${esc(p.name)} · 새 기기로 들어오려 해요</span><div><button class="mini" data-ok="${esc(p.reqId)}">같은 사람</button><button class="mini dim" data-no="${esc(p.reqId)}">거절</button></div></div>`).join('')}
    ${v.help.map((h) => `<div class="alert help"><span>막힘 신호 · ${esc(h.name)}</span><button class="mini" data-ack="${esc(h.sid)}">확인</button></div>`).join('')}
    <details id="steps" ${open.steps ? 'open' : ''}><summary>단계 목록에서 바로 가기</summary><div class="steps">
      ${v.steps.map((s, k) => `<button data-goto="${k}" ${k === v.i ? 'aria-current="step"' : ''}>${k + 1}. ${esc(s.title)}</button>`).join('')}
    </div></details>
    <div class="spacer"></div>
    ${v.teams ? `<div style="text-align:center;font-size:17px;font-weight:700">발표 순서 · ${esc(v.teams)}</div>` : ''}
    ${v.gallery ? galleryPicker(v.gallery) : ''}
    ${captionPanel()}
    <div class="row2"><button class="sec" id="prev">이전</button><button class="sec" id="teams" style="flex:2">발표 팀 뽑기</button><button class="sec" id="cap" aria-pressed="${!!(open.cap || v.caption)}">자막</button></div>
    <button class="go" id="go">${mainLabel()}</button>
    <button class="endbtn" id="end">${Date.now() < armEnd ? '한 번 더 누르면 수업이 끝나요' : '수업 끝내기'}</button>`;

  root.querySelector('#go').onclick = () => (mainLabel() === '수업 끝내기' ? cmd('end') : cmd('next'));
  root.querySelector('#prev').onclick = () => cmd('prev');
  root.querySelector('#teams').onclick = () => cmd('teams');
  root.querySelector('#cap').onclick = () => {
    if (v.caption) return;
    open.cap = !open.cap;
    render();
  };
  root.querySelectorAll('[data-spot]').forEach((b) => (b.onclick = () => cmd('spot', { id: b.dataset.spot })));
  root.querySelectorAll('[data-speaker]').forEach((b) => (b.onclick = () => { open.cap = false; cmd('caption', { speaker: b.dataset.speaker }); }));
  const off = root.querySelector('#capoff');
  if (off) off.onclick = () => cmd('caption', { speaker: null });
  const tmic = root.querySelector('#tmic');
  if (tmic) tmic.onclick = () => (me && (me.on ? me.stop() : me.start()));
  root.querySelector('#end').onclick = () => {
    if (Date.now() < armEnd) { armEnd = 0; cmd('end'); return; }
    armEnd = Date.now() + 3000;
    render();
    setTimeout(render, 3100);
  };
  root.querySelectorAll('[data-goto]').forEach((b) => (b.onclick = () => cmd('goto', { i: Number(b.dataset.goto) })));
  root.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => cmd('approve', { reqId: b.dataset.ok })));
  root.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => cmd('reject', { reqId: b.dataset.no })));
  root.querySelectorAll('[data-ack]').forEach((b) => (b.onclick = () => cmd('ackHelp', { sid: b.dataset.ack })));
  for (const id of ['missing', 'steps']) {
    const d = root.querySelector('#' + id);
    if (d) d.ontoggle = () => (open[id] = d.open);
  }
}

const key = getKey();
if (key) start(key);
else keyForm(root, (k) => start(k));
