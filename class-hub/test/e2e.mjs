// 수업 한 번을 처음부터 끝까지 돌려 보는 통합 확인.
// `npm run e2e`: 빈 저장소로 로컬 서버를 따로 띄워 돌리고, 끝나면 끈다. 캡처는 test/shots/에 남는다.
// 이미 켜 둔 서버에 붙으려면 BASE=http://localhost:8787 KEY=<TEACHER_KEY> npm run e2e
// 화면 3개(리모컨·무대·학생 폰)는 실제 브라우저로, 나머지 학생 23명은 웹소켓 봇으로 들어온다.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const KEY = process.env.KEY || 'e2e-key';
let BASE = process.env.BASE;
let server;
if (!BASE) {
  const port = 8790;
  BASE = `http://localhost:${port}`;
  const dir = mkdtempSync(join(tmpdir(), 'hub-e2e-'));
  server = spawn('npx', ['wrangler', 'dev', '-c', 'wrangler.local.jsonc', '--port', String(port), '--persist-to', dir, '--var', `TEACHER_KEY:${KEY}`], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('로컬 서버가 60초 안에 뜨지 않았어요')), 60000);
    server.stdout.on('data', (d) => /Ready on/.test(d) && (clearTimeout(t), ok()));
  });
}
const SHOTS = process.env.SHOTS || 'test/shots';
const BOTS = 23;
// 명단은 실행 사이에도 남으므로 실행마다 이름 뒤에 번호를 붙인다
const RUN = process.env.BASE ? String(Date.now() % 1000).padStart(3, '0') : '';
mkdirSync(SHOTS, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = ['민준', '서연', '도윤', '하은', '시우', '지아', '하준', '수아', '은우', '지유', '선우', '서윤', '유준', '채원', '연우', '하린', '정우', '윤서', '건우', '다은', '현우', '예린', '지호'];

// ---------- 봇 학생 ----------
function bot(name, code, lang = 'ko') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
    const me = { name, ws, view: null, answered: new Set(), cap: null, token: '' };
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', role: 'student', token: '' }));
    ws.onerror = reject;
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'need_join') ws.send(JSON.stringify({ t: 'join', code, name, lang }));
      if (m.t === 'caption') me.cap = m.c;
      if (m.t === 'joined') { me.token = m.token; resolve(me); }
      if (m.t === 'join_error') reject(new Error(m.text));
      if (m.t === 'state') {
        me.view = m.view;
        const v = m.view;
        if (v.live && v.mode === 'answer' && !me.answered.has(v.step.id)) {
          me.answered.add(v.step.id);
          const s = v.step;
          const pickIdx = (n) => Math.floor(Math.random() * n);
          let value;
          if (s.kind === 'ask') value = s.options ? (Math.random() < 0.7 ? 0 : pickIdx(s.options.length)) : '자유 응답';
          if (s.kind === 'vote') value = pickIdx(2);
          if (s.kind === 'pick') value = { choice: pickIdx(s.options.length), reason: `${name}: 동선이 짧아서` };
          if (s.kind === 'reflect') value = [`${name}의 세 줄 정리`, Math.random() < 0.3 ? '공용·사적 영역 경계' : ''];
          // 사람처럼 조금씩 늦게 낸다
          setTimeout(() => ws.send(JSON.stringify({ t: 'answer', stepId: s.id, value })), 100 + Math.random() * 600);
        }
      }
    };
  });
}

const browser = await chromium.launch();
const errors = [];
const page = async (w, h, path, mobile, fakeSpeech) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: !!mobile, hasTouch: !!mobile, colorScheme: process.env.DARK ? 'dark' : 'light' });
  // 바깥 글꼴 CDN이 막힌 환경에서도 돌도록 글꼴 요청은 건너뛴다
  await ctx.route(/cdn\.jsdelivr\.net/, (r) => r.abort());
  // 테스트 브라우저에는 마이크가 없으니 음성 인식을 흉내 낸다: window.__say(글, 끝났는지)
  if (fakeSpeech) await ctx.addInitScript(() => {
    class FakeRec {
      start() { window.__rec = this; }
      stop() { window.__rec = null; this.onend && this.onend(); }
    }
    window.webkitSpeechRecognition = FakeRec;
    window.SpeechRecognition = FakeRec;
    window.__say = (text, isFinal) => {
      const r = [{ transcript: text }];
      r.isFinal = isFinal;
      window.__rec.onresult({ resultIndex: 0, results: [r] });
    };
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/ERR_FAILED/.test(m.text()) && errors.push(`${path}: ${m.text()}`));
  await p.goto(BASE + path);
  return p;
};
const step = (t) => console.log('·', t);
const shot = (p, name) => p.screenshot({ path: `${SHOTS}/${name}.png` });

try {
  // 1) 리모컨: 열쇠 넣고 7주차 시작
  const remote = await page(390, 844, '/remote', true);
  const stage = await page(1600, 900, '/stage');
  // 폰 세로로 연 무대(미리보기용)
  const tall = await page(412, 915, '/stage', true);
  for (const p of [remote, stage, tall]) {
    await p.fill('#k', KEY);
    await p.click('button.main');
  }
  await remote.waitForSelector('.lesson, .go');
  if (await remote.$('.go')) {
    // 지난 실행이 남긴 수업이 있으면 닫고 시작
    await remote.click('#end'); await remote.click('#end');
    await remote.waitForSelector('.lesson');
  }
  await shot(remote, '01-remote-pick');
  await remote.click('.lesson');
  await remote.waitForSelector('.go');
  const code = (await remote.textContent('.top span:last-child')).match(/코드 (\d{4})/)[1];
  await stage.waitForSelector('.code');
  assert.equal((await stage.textContent('.code')).trim(), code, '무대 코드 = 리모컨 코드');
  assert.ok(await stage.$('.join svg'), '무대에 QR');

  step('2 phone');
  // 2) 학생 폰(브라우저): QR 주소로 들어와 이름만 넣기
  const phone = await page(390, 844, `/?c=${code}`, true, true);
  await phone.waitForSelector('#name');
  assert.equal(await phone.inputValue('#code'), code, 'QR로 오면 코드가 미리 채워짐');
  await shot(phone, '02-phone-join');
  await phone.fill('#name', '지우' + RUN);
  await phone.selectOption('#lang', 'vi');
  await phone.click('button.main');
  await phone.waitForSelector('.help');

  step('3 bots');
  // 3) 봇 23명 동시 입장 → 총 24명
  const t0 = Date.now();
  const bots = await Promise.all(NAMES.slice(0, BOTS).map((n, k) => bot(n + RUN, code, k % 6 === 0 ? 'en' : 'ko')));
  console.log(`봇 ${bots.length}명 입장 ${Date.now() - t0}ms`);
  await sleep(400);
  await shot(stage, '03-stage-join');
  await shot(tall, '03t-stage-portrait');
  const online = await stage.textContent('.join');
  assert.match(online, /24/, '무대 접속 수 24');

  step('4 dup');
  // 4) 같은 이름으로 다른 기기 → 소장님 승인
  const dup = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
  const dupState = new Promise((res) => {
    dup.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'need_join') dup.send(JSON.stringify({ t: 'join', code, name: '서연' + RUN }));
      if (m.t === 'pending' || m.t === 'joined') res(m.t);
    };
  });
  dup.onopen = () => dup.send(JSON.stringify({ t: 'hello', role: 'student', token: '' }));
  assert.equal(await dupState, 'pending', '같은 이름은 승인 대기');
  await remote.waitForSelector('[data-ok]');
  await shot(remote, '04-remote-approve');
  const dupJoined = new Promise((res) => (dup.onmessage = (e) => JSON.parse(e.data).t === 'joined' && res(true)));
  await remote.click('[data-ok]');
  assert.ok(await dupJoined, '승인하면 바로 입장');
  dup.close();

  // 리모컨 큰 버튼 누르고 화면이 바뀔 때까지 기다리는 도우미
  const go = async () => {
    const before = await remote.textContent('.top span:last-child') + (await remote.textContent('.card span'));
    await remote.click('#go');
    await remote.waitForFunction((b) => {
      const t = document.querySelector('.top span:last-child');
      const c = document.querySelector('.card span');
      return !t || t.textContent + (c ? c.textContent : '') !== b;
    }, before);
    await sleep(150);
  };

  step('5 quiz');
  // 5) 오늘의 지도 → 복습 퀴즈 1 (학생 폰이 직접 답)
  await shot(phone, '05-phone-watch');

  step('5a gallery');
  // 5a) 좋아보이는 이유: 봇 8명이 사진을 올리고, 학생 폰은 화면에서 직접 올린다
  const jpegs = await phone.evaluate(() => {
    const out = [];
    const colors = ['#c8a27a', '#2b59c3', '#d9d4c7', '#3c5a44', '#b5523b', '#e9c46a', '#6d6875', '#264653', '#e5989b'];
    for (const [k, col] of colors.entries()) {
      const c = document.createElement('canvas');
      c.width = 800; c.height = 600;
      const g = c.getContext('2d');
      g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 800, 600);
      g.fillStyle = col; g.fillRect(80 + k * 10, 120, 640 - k * 20, 300);
      g.fillStyle = '#111418'; g.fillRect(80, 450, 640, 18);
      out.push(c.toDataURL('image/jpeg', 0.8).split(',')[1]);
    }
    return out;
  });
  const imgs = jpegs.map((b) => Buffer.from(b, 'base64'));
  const WHY = ['Light comes from the side and makes the wall soft', '파란 간판 하나만 강조색이라 눈에 잘 들어온다', '계단 난간의 간격이 일정해서 리듬이 있다', '나무와 흰 벽의 비율이 편안하다', '소파 높이가 낮아서 방이 넓어 보인다', '책 표지의 여백이 많아서 제목이 돋보인다', '조명이 천장에 숨어 있어 눈부시지 않다', '타일 줄눈 색을 벽과 맞춰서 깔끔하다'];
  await Promise.all(bots.slice(0, 8).map(async (b, k) => {
    const body = new FormData();
    body.append('token', b.token);
    body.append('what', ['Hotel lobby', '빵집 간판', '지하철 계단', '카페 벽', '친구 집 거실', '책 표지', '도서관 조명', '욕실 타일'][k]);
    body.append('why', WHY[k]);
    body.append('w', '800'); body.append('h', '600');
    body.append('full', new Blob([imgs[k]], { type: 'image/jpeg' }), 'f.jpg');
    body.append('thumb', new Blob([imgs[k]], { type: 'image/jpeg' }), 't.jpg');
    const r = await fetch(BASE + '/api/photo', { method: 'POST', body });
    assert.equal(r.status, 200, `봇 사진 올리기 ${k}: ${await r.text()}`);
  }));
  // 토큰 없이는 못 올린다
  const noTok = new FormData();
  noTok.append('why', 'x');
  assert.equal((await fetch(BASE + '/api/photo', { method: 'POST', body: noTok })).status, 401);
  await go(); // 갤러리 단계
  await phone.waitForSelector('#add');
  await phone.click('#add');
  await phone.setInputFiles('#file', { name: 'chair.jpg', mimeType: 'image/jpeg', buffer: imgs[8] });
  await phone.waitForSelector('.pick.has');
  await phone.fill('#what', '할머니 댁 의자');
  await phone.click('.clue[data-k="재료"]');
  await phone.fill('#why', '오래 쓴 나무 팔걸이가 손때로 반짝여서 따뜻해 보인다');
  await shot(phone, '05b-phone-upload');
  await phone.click('#send');
  await phone.waitForSelector('#add'); // 갤러리 화면으로 돌아옴
  await stage.waitForFunction(() => document.querySelectorAll('.wall figure').length === 9);
  await sleep(600);
  await shot(stage, '05c-stage-wall');
  await remote.waitForSelector('[data-spot]');
  await shot(remote, '05d-remote-gallery');
  // 영어로 쓴 사진(첫 번째, 영어 학생 봇)을 크게: 무대에는 한국어 번역
  await remote.click(`[data-spot]:nth-child(1)`);
  await stage.waitForSelector('.spot img');
  await stage.waitForFunction(() => /\[ko\]/.test(document.querySelector('.spot .why')?.textContent || ''));
  await phone.waitForSelector('img.spot');
  await sleep(500);
  await shot(stage, '05e-stage-spot');
  await shot(tall, '05t-stage-portrait');
  await shot(phone, '05f-phone-spot');
  const imgOk = await stage.evaluate(() => document.querySelector('.spot img').naturalWidth);
  assert.ok(imgOk > 0, '무대 큰 사진이 실제로 보임');

  await go(); // q1 ready
  await go(); // q1 open
  await phone.waitForSelector('.opt');
  await shot(phone, '06-phone-quiz');
  await phone.click('.opt[data-k="0"]');
  await phone.click('button.main');
  await phone.waitForSelector('#edit');
  await sleep(1000);
  await shot(stage, '07-stage-count');
  await shot(remote, '08-remote-count');
  const cnt = Number(await remote.textContent('.count b'));
  assert.ok(cnt >= 24, `응답 수 ${cnt} ≥ 24`);
  await go(); // closed
  await go(); // revealed
  await phone.waitForSelector('.body');
  await sleep(700);
  await shot(stage, '09-stage-reveal');
  await shot(tall, '09t-stage-portrait');
  await shot(phone, '10-phone-result');

  step('6 reload');
  // 6) 새로고침해도 이어진다
  await phone.reload();
  await phone.waitForSelector('.help');
  assert.ok(!(await phone.$('#name')), '새로고침 후 다시 이름을 묻지 않음');

  step('6b caption');
  // 6b) 발표 자막: 지우(베트남어)가 말하면 무대는 한국어, 영어 학생은 영어
  const listener = await page(390, 844, `/?c=${code}`, true);
  await listener.fill('#name', 'Linh' + RUN);
  await listener.selectOption('#lang', 'en');
  await listener.click('button.main');
  await listener.waitForSelector('.help');
  await remote.click('#cap');
  await remote.click(`[data-speaker]:has-text("지우${RUN}")`);
  await phone.waitForSelector('#mic');
  await phone.click('#mic');
  await phone.waitForFunction(() => !!window.__rec);
  await phone.evaluate(() => window.__say('Xin chào, hôm nay', false));
  await stage.waitForSelector('#subs');
  await phone.evaluate(() => window.__say('Xin chào, hôm nay em trình bày phương án mặt bằng', true));
  await stage.waitForFunction(() => /\[ko\] Xin chào/.test(document.getElementById('subs')?.textContent || ''));
  await listener.waitForFunction(() => /\[en\] Xin chào/.test(document.getElementById('cap')?.textContent || ''));
  await phone.evaluate(() => window.__say('Phòng khách nối với bếp', true));
  await phone.evaluate(() => window.__say('để ánh sáng', false));
  await sleep(400);
  await shot(phone, '10b-phone-speaker');
  await shot(listener, '10c-phone-listener-en');
  await shot(stage, '10d-stage-subtitles');
  await shot(remote, '10e-remote-caption');
  const enBot = bots.find((b, k) => k % 6 === 0);
  assert.match(enBot.cap.lines.map((l) => l.text).join(' '), /\[en\] Phòng khách/, '영어 학생 봇에게 영어 자막');
  const koBot = bots[1];
  assert.match(koBot.cap.lines[0].text, /^\[ko\]/, '한국어 학생에게 한국어 자막');
  await phone.click('#mic');
  await remote.click('#capoff');
  await stage.waitForFunction(() => !document.getElementById('subs'));
  await phone.waitForFunction(() => !document.getElementById('mic'));
  await listener.close();

  // 7) 나머지 단계는 리모컨으로 끝까지. 학생 폰은 드래프트·법정·출구 티켓에 직접 답
  for (let guard = 0; guard < 60; guard++) {
    const label = (await remote.textContent('#go')).trim();
    if (label === '수업 끝내기') break;
    await go();
    const phase = await remote.textContent('.card span');
    const title = await remote.textContent('.card strong');
    if (phase.startsWith('열림')) {
      await phone.waitForSelector('form#f');
      if (await phone.$('.grid2')) {
        await phone.click('.opt[data-k="2"]');
        await phone.fill('#r', '현관에서 거실까지 꺾임이 적어서');
        await shot(phone, '11-phone-draft');
      } else if (await phone.$('.opt')) {
        await phone.click('.opt[data-k="0"]');
      } else if (await phone.$('#x0')) {
        await phone.fill('#x0', '조닝은 묶기\n동선은 잇기\n벽은 나중');
        await phone.fill('#x1', '주방 삼각형 거리');
        await shot(phone, '13-phone-exit');
      } else {
        await phone.fill('#t', '거실 쪽이 붐빌 것 같다');
      }
      await phone.click('button.main');
      await sleep(900);
    }
    if (phase.startsWith('결과') && /배치안|드래프트/.test(title)) await shot(stage, '12-stage-draft');
    if (phase.startsWith('결과') && /법정/.test(title)) await shot(stage, '12b-stage-court');
  }
  await shot(remote, '14-remote-last');
  await remote.click('#go'); // 수업 끝내기
  await remote.waitForSelector('.lesson');
  await sleep(500);
  await shot(remote, '15-remote-summary');
  await shot(stage, '16-stage-end');
  await phone.waitForSelector('.rec');
  await phone.waitForSelector('.ph img');
  await sleep(400);
  await shot(phone, '17-phone-records');
  const sum = await remote.textContent('.sum');
  // 같은 사람이 기기만 바꿔 들어온 경우(서연)는 한 명으로 센다
  assert.match(sum, /참여 2[45]명/, '요약에 참여 인원');
  assert.match(sum, /헷갈린 것/, '요약에 헷갈린 것');
  const rec = await phone.textContent('#app');
  assert.match(rec, /오늘 기록됐어요/);

  step('8 course pages');
  // 8) 소장님 홈 → 과정 지도 → 주차 페이지(기록, 고치기, AI 초안), 학생이 보는 주차 페이지
  const home = await remote.context().newPage();
  home.on('pageerror', (e) => errors.push(`/t: ${e.message}`));
  await home.setViewportSize({ width: 820, height: 1100 });
  await home.goto(BASE + '/t');
  await home.waitForSelector('#people li .del');
  await shot(home, '18-teacher-home');
  assert.match(await home.textContent('.hero'), /다음 수업/);
  const before = await home.locator('#people li').count();
  await home.locator('#people li', { hasText: '서연' }).locator('.del').click();
  await home.locator('#people li', { hasText: '서연' }).locator('.del').click();
  await home.waitForFunction((n) => document.querySelectorAll('#people li').length === n - 1, before);
  await home.click('a[href="/c"]');
  await home.waitForSelector('.weeks a');
  assert.equal(await home.locator('.weeks a').count(), 30);
  assert.match(await home.textContent('a[href="/w/1-7"]'), /지남/);
  await shot(home, '19-course-map');
  await home.click('a[href="/w/1-7"]');
  await home.waitForSelector('.tabs');
  await home.click('[data-tab="all"]');
  await home.waitForSelector('.rec');
  await home.waitForSelector('#slides iframe');
  await shot(home, '20-week-teacher-all');
  await home.screenshot({ path: `${SHOTS}/20b-week-teacher-full.png`, fullPage: true });
  await home.click('#edit');
  await home.fill('#e-goals', '공용·개인·서비스 영역을 나눈다\n주요 동선을 짧게 그린다');
  await home.fill('#e-materials', '조닝 참고 영상 | https://example.com/zoning');
  await home.click('#draft');
  await home.waitForFunction(() => /초안/.test(document.querySelector('#e-recap').value));
  await home.click('#save');
  await home.waitForSelector('.recap li');
  assert.match(await home.textContent('.recap'), /조닝은 비슷한 성격/);
  await shot(home, '21-week-teacher-summary');
  // 학생 폰: 같은 주차 페이지, 이름 없는 기록, 언어 바꾸기
  await phone.goto(BASE + '/w/1-7');
  await phone.waitForSelector('.tabs');
  await phone.click('[data-tab="all"]');
  await phone.waitForSelector('.rec');
  const stText = await phone.textContent('#page');
  assert.doesNotMatch(stText, /소장님 홈/);
  assert.match(stText, /이름 없이/);
  assert.match(stText, /공용·개인·서비스/);
  await phone.screenshot({ path: `${SHOTS}/22-week-student.png`, fullPage: false });
  await phone.selectOption('#lang', 'vi');
  await phone.waitForFunction(() => /\[vi\]/.test(document.querySelector('h1').textContent));
  await shot(phone, '23-week-student-vi');
  // 무대에서 나가기
  await stage.mouse.move(200, 200);
  await stage.waitForSelector('.stage-home', { state: 'visible' });
  await shot(stage, '24-stage-home-button');

  bots.forEach((b) => b.ws.close());
  assert.deepEqual(errors, [], '브라우저 오류 없음');
  console.log('e2e 통과');
} catch (e) {
  console.error('e2e 실패:', e.stack, errors);
  let n = 0;
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) await p.screenshot({ path: `${SHOTS}/fail-${n++}.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  if (server) try { process.kill(-server.pid); } catch {}
  process.exit(process.exitCode || 0);
}
