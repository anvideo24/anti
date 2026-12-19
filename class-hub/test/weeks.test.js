import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Core } from '../src/core.js';
import { courseView, weekView, cleanEdit, plan, parseMaterials } from '../src/weeks.js';
import { recapInput } from '../src/recap.js';

const w07 = JSON.parse(readFileSync(new URL('../src/lessons/w07.json', import.meta.url)));
const COURSE = JSON.parse(readFileSync(new URL('../src/course.json', import.meta.url)));

function classDone() {
  let t = 1000;
  const c = new Core({ lessons: [w07], random: () => 0.5, now: () => t });
  c.start('w07');
  const a = c.join(c.live.code, '민');
  const b = c.join(c.live.code, '지우');
  const at = (id) => c.goto(c.live.steps.findIndex((s) => s.id === id));
  at('q1'); c.next(); c.answer(a.sid, 'q1', 0); c.answer(b.sid, 'q1', 1);
  at('draft'); c.next(); c.answer(a.sid, 'draft', { choice: 2, reason: '꺾임이 적다' });
  at('exit'); c.next(); c.answer(a.sid, 'exit', ['조닝은 묶기', '주방 삼각형']); c.answer(b.sid, 'exit', ['동선', '']);
  t = 2000;
  c.end();
  return { c, a, b };
}

test('과정 지도: 30주, 디자인 단계 묶음, 지남·지금·예정', () => {
  const c = new Core({ lessons: [w07], random: () => 0.5 });
  let v = courseView(c, COURSE, {}, true);
  assert.equal(v.terms.length, 2);
  const all = v.terms.flatMap((T) => T.phases.flatMap((P) => P.weeks));
  assert.equal(all.length, 30);
  assert.equal(v.next, '1-1');
  assert.ok(all.find((w) => w.id === '1-8').integration);
  assert.deepEqual(all.find((w) => w.id === '1-7').ready, { goals: false, materials: false, homework: false, lesson: true });
  assert.equal(courseView(c, COURSE, {}, false).terms[0].phases[0].weeks[0].ready, undefined);
  c.start('w07');
  v = courseView(c, COURSE, {}, true);
  assert.equal(v.next, '1-7');
  assert.equal(v.terms[0].phases[2].weeks[0].status, 'live');
  c.end();
  v = courseView(c, COURSE, {}, true);
  assert.equal(v.terms[0].phases[2].weeks[0].status, 'done');
  assert.equal(v.lastDone, '1-7');
  assert.equal(v.next, '1-8');
});

test('주차 페이지: 수업 전에는 계획만, 학생에게 슬라이드는 수업 뒤에', () => {
  const c = new Core({ lessons: [w07] });
  const st = weekView(c, COURSE, {}, '1-7', { role: 'student' });
  assert.equal(st.status, 'plan');
  assert.deepEqual(st.goals, ['영역을 나누고 동선을 그린다']);
  assert.equal(st.slides, undefined);
  assert.equal(st.record, undefined);
  assert.ok(weekView(c, COURSE, {}, '1-7', { role: 'teacher' }).slides.length > 0);
  assert.equal(st.prev.id, '1-6');
  assert.equal(weekView(c, COURSE, {}, '1-15', { role: 'student' }).next.id, '2-1');
  assert.equal(weekView(c, COURSE, {}, '9-9', { role: 'student' }), null);
});

test('주차 기록: 소장님은 이름까지, 학생은 합계와 익명', () => {
  const { c, a } = classDone();
  const T = weekView(c, COURSE, {}, '1-7', { role: 'teacher' }).record;
  const S = weekView(c, COURSE, {}, '1-7', { role: 'student', sid: a.sid });
  assert.equal(S.status, 'done');
  assert.ok(S.slides.length > 0);
  assert.equal(T.attended, 2);
  const q1 = T.items.find((i) => i.title === '복습 퀴즈 1/3');
  assert.equal(q1.rate, 50);
  const tExit = T.items.find((i) => i.kind === 'reflect');
  assert.equal(tExit.rows[0].name, '민');
  const sExit = S.record.items.find((i) => i.kind === 'reflect');
  assert.deepEqual(sExit.rows, [{ values: ['주방 삼각형'] }]);
  assert.equal(S.record.items.find((i) => i.kind === 'pick').reasons[0].name, null);
  // 건너뛴 단계 표시
  assert.equal(T.steps[0].done, true);
  assert.equal(T.steps[1].done, false); // 갤러리는 건너뜀
  assert.equal(T.steps[2].done, true);
  assert.match(recapInput(weekView(c, COURSE, {}, '1-7', { role: 'teacher' }), T), /주방 삼각형/);
});

test('소장님이 고친 칸이 기본값을 대신한다', () => {
  const e = cleanEdit({ goals: '조닝을 설명한다\n\n동선을 그린다', materials: '조닝 영상 | https://youtu.be/x\nhttps://example.com/a.pdf', recap: ['한 줄'], junk: 1 });
  assert.deepEqual(e.goals, ['조닝을 설명한다', '동선을 그린다']);
  assert.deepEqual(e.materials, [{ title: '조닝 영상', url: 'https://youtu.be/x' }, { title: 'example.com/a.pdf', url: 'https://example.com/a.pdf' }]);
  assert.equal(e.junk, undefined);
  const p = plan(COURSE.weeks[6], e);
  assert.deepEqual(p.recap, ['한 줄']);
  assert.deepEqual(p.homework, ['조닝 다이어그램. 틀린 그림 찾기']);
  assert.deepEqual(parseMaterials('javascript:alert(1)'), [{ title: 'javascript:alert(1)', url: '' }]);
});

test('명단에서 빼면 사진도 지운다', () => {
  const { c, a, b } = classDone();
  c.addPhoto(a.sid, { id: 'p1', what: '', why: 'w' });
  assert.equal(c.rosterList().length, 2);
  assert.equal(c.rosterList().find((r) => r.sid === a.sid).photos, 1);
  assert.ok(c.removeStudent(a.sid));
  assert.equal(c.photos.p1, undefined);
  assert.equal(c.auth(c.roster[b.sid].tokens[0]), b.sid);
  assert.equal(c.removeStudent(a.sid), false);
});
