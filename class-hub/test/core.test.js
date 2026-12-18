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
