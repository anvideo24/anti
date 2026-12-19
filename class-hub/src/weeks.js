// 과정 지도(30주)와 주차 페이지. 계획(course.json + 소장님이 고친 내용)과 기록(허브에 쌓인 수업)을 합쳐 보여 준다.
import { passive } from './core.js';

export const weekIdOf = (S) => `${S.term || 1}-${S.week}`;
const lines = (a) => (Array.isArray(a) ? a : String(a ?? '').split('\n')).map((x) => String(x).trim()).filter(Boolean).slice(0, 12);

// 소장님이 고칠 수 있는 칸. 빈칸이면 커리큘럼에서 가져온 기본값을 쓴다
export function plan(week, edit = {}) {
  return {
    goals: edit.goals ? lines(edit.goals) : [week.goal],
    prep: edit.prep ? lines(edit.prep) : [],
    materials: edit.materials ? parseMaterials(edit.materials) : [],
    homework: edit.homework ? lines(edit.homework) : week.output ? [week.output] : [],
    recap: edit.recap ? lines(edit.recap).slice(0, 5) : [],
  };
}
export function parseMaterials(m) {
  if (Array.isArray(m) && m.length && typeof m[0] === 'object') return m.slice(0, 20);
  return lines(m).map((l) => {
    const [title, url] = l.split('|').map((x) => x.trim());
    const u = url || (/^https?:\/\//.test(title) ? title : '');
    return { title: url ? title : u ? title.replace(/^https?:\/\//, '') : title, url: /^https?:\/\//.test(u) ? u : '' };
  });
}
// 소장님이 저장할 때 다듬는다
export function cleanEdit(body) {
  const out = {};
  for (const k of ['goals', 'prep', 'homework', 'recap']) if (k in body) out[k] = lines(body[k]).map((x) => x.slice(0, 300));
  if ('materials' in body) out.materials = parseMaterials(body.materials).map((x) => ({ title: String(x.title).slice(0, 120), url: String(x.url).slice(0, 500) }));
  return out;
}

// 표준 3시간 흐름에 이 주 내용을 끼운다
export function flowPlan(week) {
  if (week.integration) {
    return [
      { t: '0:00', name: '짧은 강의', what: week.goal },
      { t: '0:30', name: '개별 크리틱과 수정', what: week.make },
      { t: '2:30', name: '공유', what: week.output },
    ];
  }
  return [
    { t: '0:00', name: '열기', what: '복습 퀴즈 3문항, 오늘의 지도' },
    { t: '0:10', name: '블록 1 · 디자인 원리 + AI 시연', what: `${week.title} · 이때 배우는 AI: ${week.concept}` },
    { t: '1:00', name: '블록 2 · 많이 만들고 고르기', what: week.make },
    { t: '2:00', name: '칼럼 법정', what: '이번 주 칼럼 명제 투표 → 토론 → 재투표' },
    { t: '2:15', name: '블록 3 · 내 프로젝트에 적용', what: week.output },
    { t: '2:40', name: '발표와 닫기', what: '갤러리 워크, 라이트닝 3팀, 출구 티켓' },
  ];
}

function sessionsByWeek(core) {
  const map = {};
  const all = Object.values(core.archive).sort((a, b) => a.startedAt - b.startedAt);
  all.forEach((S, k) => (map[weekIdOf(S)] ||= []).push({ S, prevEnd: k ? all[k - 1].endedAt || all[k - 1].startedAt : 0 }));
  return map;
}

export function courseView(core, course, edits, teacher) {
  const done = sessionsByWeek(core);
  const liveId = core.live ? weekIdOf(core.live) : null;
  const lessonWeeks = new Set(core.lessons.map((l) => `${l.term || 1}-${l.week}`));
  const terms = course.terms.map((T) => ({
    term: T.term,
    title: T.title,
    project: T.project,
    phases: T.phases.map((P) => ({
      name: P.name,
      desc: P.desc,
      weeks: P.weeks.map((n) => {
        const w = course.weeks.find((x) => x.term === T.term && x.n === n);
        const status = w.id === liveId ? 'live' : done[w.id] ? 'done' : 'plan';
        const item = { id: w.id, n: w.n, num: w.num, title: w.title, integration: w.integration, status };
        if (teacher) item.ready = readiness(w, edits[w.id], lessonWeeks.has(w.id));
        return item;
      }),
    })),
  }));
  const flat = terms.flatMap((T) => T.phases.flatMap((P) => P.weeks));
  const lastDone = [...flat].reverse().find((w) => w.status === 'done');
  const next = liveId ? flat.find((w) => w.id === liveId) : flat.find((w) => w.status === 'plan' && (!lastDone || w.num > lastDone.num)) || null;
  return { promise: course.promise, terms, next: next ? next.id : null, lastDone: lastDone ? lastDone.id : null };
}

// 다음 수업 준비 상태: 목표·자료·과제·허브 수업 데이터
function readiness(w, edit = {}, hasLesson) {
  return { goals: !!(edit.goals && edit.goals.length), materials: !!(edit.materials && edit.materials.length), homework: !!(edit.homework && edit.homework.length), lesson: hasLesson };
}

export function weekView(core, course, edits, id, viewer) {
  const w = course.weeks.find((x) => x.id === id);
  if (!w) return null;
  const teacher = viewer.role === 'teacher';
  const idx = course.weeks.indexOf(w);
  const sessions = sessionsByWeek(core)[id] || [];
  const lesson = core.lessons.find((l) => `${l.term || 1}-${l.week}` === id);
  const isLive = core.live && weekIdOf(core.live) === id;
  const p = plan(w, edits[id]);
  const last = sessions[sessions.length - 1];
  const view = {
    id,
    term: w.term,
    n: w.n,
    num: w.num,
    total: course.weeks.length,
    termTotal: course.weeks.filter((x) => x.term === w.term).length,
    title: w.title,
    goal: w.goal,
    concept: w.concept,
    criteria: w.criteria,
    integration: w.integration,
    status: isLive ? 'live' : sessions.length ? 'done' : 'plan',
    ...p,
    recap: p.recap,
    flow: flowPlan(w),
    prev: idx > 0 ? { id: course.weeks[idx - 1].id, title: course.weeks[idx - 1].title } : null,
    next: idx < course.weeks.length - 1 ? { id: course.weeks[idx + 1].id, title: course.weeks[idx + 1].title } : null,
    hasLesson: !!lesson,
    lessonId: lesson ? lesson.id : null,
  };
  // 슬라이드: 소장님은 언제나, 학생은 수업이 끝난 뒤에
  const src = last ? last.S.steps : lesson ? lesson.steps : [];
  if (teacher || sessions.length) view.slides = src.filter((s) => s.kind === 'slide').map((s) => ({ title: s.title, html: s.html || '' }));
  if (last) view.record = record(core, last.S, last.prevEnd, teacher, viewer.sid);
  if (teacher && edits[id] && edits[id].draft) view.draft = edits[id].draft;
  return view;
}

// 수업 뒤 기록: 학생은 합계와 익명, 소장님은 이름까지
export function record(core, S, prevEnd, teacher, sid) {
  const name = (x) => core.roster[x]?.name || '?';
  const visited = new Set(S.visited || S.steps.map((_, k) => k).filter((k) => k <= S.i));
  const out = {
    date: S.startedAt,
    attended: new Set(Object.values(S.responses).flatMap((r) => Object.keys(r))).size,
    steps: S.steps.map((s, k) => ({ title: s.title, kind: s.kind, done: visited.has(k) })),
    items: [],
  };
  for (const s of S.steps) {
    const res = S.responses[s.id] || {};
    const vals = Object.values(res);
    if (passive(s.kind) || (!vals.length && s.kind !== 'gallery')) continue;
    const item = { title: s.title, kind: s.kind, n: vals.length, question: s.question || '' };
    if ((s.kind === 'ask' && s.options) || s.kind === 'vote' || s.kind === 'pick') {
      const counts = s.options.map(() => 0);
      vals.forEach((v) => {
        const c = typeof v === 'object' ? v.choice : v;
        if (Number.isInteger(c) && counts[c] !== undefined) counts[c]++;
      });
      item.options = s.options.map((o, k) => ({ text: o, pct: vals.length ? Math.round((counts[k] / vals.length) * 100) : 0, correct: s.answer === k }));
      if (s.kind === 'ask' && Number.isInteger(s.answer)) item.rate = item.options[s.answer].pct;
      if (s.kind === 'pick') item.reasons = Object.entries(res).filter(([, v]) => v.reason).map(([x, v]) => ({ name: teacher ? name(x) : null, choice: s.options[v.choice], text: v.reason }));
    } else if (s.kind === 'ask') {
      item.texts = Object.entries(res).map(([x, v]) => ({ name: teacher ? name(x) : null, text: v }));
    } else if (s.kind === 'reflect') {
      item.fields = s.fields.map((f) => f.label);
      const rows = Object.entries(res).map(([x, arr]) => ({ name: teacher ? name(x) : null, values: arr, mine: x === sid }));
      // 학생에게는 "헷갈린 것"만 익명으로 몇 개
      item.rows = teacher ? rows : rows.map((r) => ({ values: [r.values[r.values.length - 1]].filter(Boolean) })).filter((r) => r.values.length).slice(0, 8);
      item.lastOnly = !teacher;
    }
    out.items.push(item);
  }
  // 그 수업에 쓰인 좋아보이는 이유 사진
  const end = S.endedAt || Infinity;
  out.photos = Object.values(core.photos)
    .filter((ph) => ph.at > prevEnd && ph.at <= end)
    .sort((a, b) => a.at - b.at)
    .map((ph) => core.photoCard(ph.id, true));
  return out;
}
