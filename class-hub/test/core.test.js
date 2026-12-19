import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Core } from '../src/core.js';

const w07 = JSON.parse(readFileSync(new URL('../src/lessons/w07.json', import.meta.url)));
const make = () => new Core({ lessons: [w07], random: () => 0.5, now: () => 1000 });
const goToStep = (c, id) => c.goto(c.live.steps.findIndex((s) => s.id === id));

test('수업이 없으면 입장할 수 없다', () => {
  const c = make();
  assert.match(c.join('1234', '지우').error, /열린 수업/);
});

test('코드와 이름으로 입장하고, 같은 이름은 승인을 기다린다', () => {
  const c = make();
  c.start('w07');
  assert.equal(c.live.code, '5500');
  assert.match(c.join('0000', '지우').error, /코드/);
  const a = c.join('5500', '  지우 ');
  assert.equal(a.status, 'joined');
  assert.equal(c.auth(a.token), a.sid);
  const b = c.join('5500', '지우');
  assert.equal(b.status, 'pending');
  const ok = c.approve(b.reqId);
  assert.equal(ok.sid, a.sid);
  assert.equal(c.auth(ok.token), a.sid);
  assert.equal(c.auth(a.token), a.sid, '예전 기기도 계속 쓸 수 있다');
  assert.equal(c.live.pending.length, 0);
});

test('슬라이드는 바로 넘어가고, 활동은 열기 → 마감 → 공개 → 다음', () => {
  const c = make();
  c.start('w07');
  assert.equal(c.step().kind, 'slide');
  c.next();
  assert.equal(c.step().kind, 'gallery');
  c.next();
  assert.equal(c.step().id, 'q1');
  assert.equal(c.live.phase, 'ready');
  c.next(); assert.equal(c.live.phase, 'open');
  c.next(); assert.equal(c.live.phase, 'closed');
  c.next(); assert.equal(c.live.phase, 'revealed');
  c.next(); assert.equal(c.step().id, 'q2');
});

test('출구 티켓은 공개 없이 마감 다음에 넘어가고, 마지막 뒤에는 수업이 끝난다', () => {
  const c = make();
  c.start('w07');
  goToStep(c, 'exit');
  c.next(); c.next();
  assert.equal(c.live.phase, 'closed');
  c.next();
  assert.equal(c.live, null);
  assert.ok(c.meta.lastEndedId);
});

test('열린 활동에만 응답할 수 있고 정답은 공개 전까지 숨겨진다', () => {
  const c = make();
  c.start('w07');
  const { sid } = c.join('5500', '지우');
  goToStep(c, 'q1');
  assert.ok(c.answer(sid, 'q1', 0).error, '열기 전에는 받지 않는다');
  c.next();
  let v = c.studentView(sid);
  assert.equal(v.mode, 'answer');
  assert.equal(v.step.answer, undefined);
  assert.equal(c.stageView(1).step.answer, undefined);
  assert.ok(c.answer(sid, 'q1', 9).error, '없는 보기는 거절');
  assert.ok(c.answer(sid, 'q2', 0).error, '다른 단계는 거절');
  assert.ok(c.answer(sid, 'q1', 0).ok);
  assert.equal(c.studentView(sid).mode, 'sent');
  assert.ok(c.answer(sid, 'q1', 1).ok, '열려 있는 동안은 고칠 수 있다');
  c.next(); c.next();
  v = c.studentView(sid);
  assert.equal(v.mode, 'result');
  assert.equal(v.result.isCorrect, false);
  assert.equal(c.stageView(1).correct, 0);
});

test('공개하면 무대에 분포와 고른 이유가 나온다', () => {
  const c = make();
  c.start('w07');
  const a = c.join('5500', '지우');
  const b = c.join('5500', '서연');
  goToStep(c, 'court1');
  c.next();
  c.answer(a.sid, 'court1', 1);
  c.answer(b.sid, 'court1', 1);
  assert.equal(c.stageView(2).count, 2);
  assert.equal(c.stageView(2).pcts, undefined, '공개 전에는 결과를 보내지 않는다');
  c.next(); c.next();
  assert.deepEqual(c.stageView(2).pcts, [0, 100]);

  goToStep(c, 'draft');
  c.next();
  c.answer(a.sid, 'draft', { choice: 1, reason: '현관에서 주방까지 짧다' });
  c.next(); c.next();
  const st = c.stageView(2);
  assert.deepEqual(st.picks, [{ name: '지우', choice: '배치안 2', reason: '현관에서 주방까지 짧다' }]);
  assert.equal(c.studentView(a.sid).result.choice, '배치안 2');
});

test('리모컨은 아직 안 낸 사람, 막힘 신호, 요약을 본다', () => {
  const c = make();
  c.start('w07');
  const a = c.join('5500', '지우');
  const b = c.join('5500', '서연');
  goToStep(c, 'q1');
  c.next();
  c.answer(a.sid, 'q1', 0);
  c.setHelp(b.sid, true);
  const r = c.remoteView([a.sid, b.sid]);
  assert.deepEqual(r.missing, ['서연']);
  assert.deepEqual(r.help.map((h) => h.name), ['서연']);
  c.setHelp(b.sid, false);
  assert.equal(c.remoteView([]).help.length, 0);

  goToStep(c, 'exit');
  c.next();
  c.answer(a.sid, 'exit', ['조닝은 영역 나누기', '동선과 조닝의 차이']);
  c.end();
  const s = c.remoteView([]).summary;
  assert.equal(s.asks[0].rate, 100);
  assert.deepEqual(s.confused, [{ name: '지우', text: '동선과 조닝의 차이' }]);
  assert.deepEqual(s.noReflect, []);
});

test('학생 기록에는 자기 응답만 주차별로 남는다', () => {
  const c = make();
  c.start('w07');
  const a = c.join('5500', '지우');
  const b = c.join('5500', '서연');
  goToStep(c, 'q1');
  c.next();
  c.answer(a.sid, 'q1', 0);
  c.answer(b.sid, 'q1', 2);
  c.end();
  const rec = c.records(a.sid);
  assert.equal(rec.length, 1);
  assert.equal(rec[0].latest, true);
  assert.deepEqual(rec[0].items, [{ kind: 'ask', title: '복습 퀴즈 1/3', text: '컨텍스트 창이 가득 차서 (맞음)' }]);
  assert.equal(c.studentView(a.sid).live, false);
});

test('발표 팀 뽑기는 서로 다른 세 팀', () => {
  let k = 0;
  const seq = [0.1, 0.1, 0.1];
  const c = new Core({ lessons: [w07], random: () => seq[k++ % 3], teamCount: 10 });
  c.start('w07');
  c.pickTeams();
  const teams = c.live.teams.split(' → ');
  assert.equal(new Set(teams).size, 3);
});

test('저장할 곳을 표시한다', () => {
  const c = make();
  c.start('w07');
  assert.ok(c.dirty.has('live'));
  c.dirty.clear();
  c.join(c.live.code, '지우');
  assert.ok(c.dirty.has('roster'));
  c.end();
  assert.ok([...c.dirty].some((k) => k.startsWith('session:')));
});

test('좋아보이는 이유: 올리기, 이번 주 갤러리, 크게 보기, 지우기', () => {
  let t = 1000;
  const c = new Core({ lessons: [w07], random: () => 0.5, now: () => t });
  c.start('w07');
  const a = c.join(c.live.code, '민', 'vi');
  const b = c.join(c.live.code, '지우');
  c.end(); // 지난 수업 끝 = 1000
  t = 2000;
  assert.equal(c.checkPhoto('nobody', '', 'x').error, '먼저 수업에 들어와 주세요.');
  assert.match(c.checkPhoto(a.sid, '간판', '  ').error, /왜 좋았는지/);
  const ok = c.checkPhoto(a.sid, ' 카페 간판 ', '글자와 여백의 비율이 좋다');
  assert.deepEqual(ok, { ok: true, what: '카페 간판', why: '글자와 여백의 비율이 좋다' });
  c.addPhoto(a.sid, { id: 'p1', what: ok.what, why: ok.why, w: 1280, h: 960 });
  assert.equal(c.photos.p1.lang, 'vi');
  assert.ok(c.dirty.has('photo:p1'));
  c.setPhotoKo('p1', { what: '카페 간판(ko)', why: '비율(ko)' });
  for (let k = 2; k <= 5; k++) c.addPhoto(a.sid, { id: 'p' + k, what: '', why: 'w' });
  assert.match(c.checkPhoto(a.sid, '', 'more').error, /5장까지/);
  assert.ok(c.checkPhoto(b.sid, '', 'mine').ok);
  // 다음 수업의 갤러리 단계
  t = 3000;
  c.start('w07');
  c.next();
  assert.equal(c.step().kind, 'gallery');
  let st = c.stageView(2);
  assert.equal(st.gallery.items.length, 5);
  assert.deepEqual(st.gallery.items[0], { id: 'p1', name: '민', what: '카페 간판(ko)', w: 1280, h: 960 });
  assert.equal(st.gallery.spot, null);
  c.spotlight('p1');
  st = c.stageView(2);
  assert.equal(st.gallery.spot.why, '비율(ko)');
  assert.deepEqual(st.gallery.spot.orig, { what: '카페 간판', why: '글자와 여백의 비율이 좋다' });
  assert.equal(c.studentView(b.sid).gallery.spot.id, 'p1');
  assert.equal(c.studentView(b.sid).mode, 'watch');
  assert.equal(c.remoteView([]).gallery.spot, 'p1');
  c.spotlight('p1'); // 다시 누르면 내림
  assert.equal(c.live.spot, null);
  c.spotlight('p2');
  // 남의 사진은 못 지운다, 내 것은 지우면 크게 보기도 내려간다
  assert.equal(c.removePhoto(b.sid, 'p2'), false);
  assert.equal(c.removePhoto(a.sid, 'p2'), true);
  assert.equal(c.live.spot, null);
  assert.ok(c.dirty.has('photo:p2'));
  assert.equal(c.myPhotos(a.sid).length, 4);
  assert.equal(c.myPhotos(a.sid)[0].thisWeek, true);
  // 갤러리는 답하는 단계가 아니라 다음으로 바로 넘어간다
  c.next();
  assert.equal(c.step().id, 'q1');
});
