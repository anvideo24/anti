// 수업 허브의 상태 로직. Cloudflare 없이도 돌아가는 순수 JS라서 node --test로 시험한다.
// 상태는 네 덩어리로 저장한다: roster(학생), live(진행 중 수업), meta, session:<id>(끝난 수업).

export const KINDS = ['slide', 'gallery', 'ask', 'vote', 'pick', 'reflect'];
// 학생이 답하지 않고 보기만 하는 단계
export const passive = (kind) => kind === 'slide' || kind === 'gallery';
const MAX_WHAT = 60;
const MAX_WHY = 400;
const MAX_PHOTOS_WEEK = 5; // 지난 수업 이후 한 사람이 올릴 수 있는 수(권장은 1~3)
const MAX_PHOTOS_ALL = 300;
const MAX_NAME = 20;
const MAX_TEXT = 500;
const MAX_ROSTER = 80;
const MAX_PENDING = 20;

import { isLang } from '../public/langs.js';

const rid = () => crypto.randomUUID();
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

export class Core {
  constructor({ roster = {}, live = null, meta = {}, archive = {}, photos = {}, lessons = [], classSize = 25, teamCount = 10, random = Math.random, now = () => Date.now() } = {}) {
    this.roster = roster;      // { sid: { name, tokens: [], lang } }
    this.live = live;          // 진행 중 수업 또는 null
    this.meta = meta;          // { lastEndedId }
    this.archive = archive;    // { id: 끝난 수업 }
    this.photos = photos;      // { id: 좋아보이는 이유 한 장(사진 자체는 따로 저장) }
    this.lessons = lessons;
    this.classSize = classSize;
    this.teamCount = teamCount;
    this.random = random;
    this.now = now;
    this.dirty = new Set();
  }

  // ---------- 학생 ----------
  sidByName(name) {
    return Object.keys(this.roster).find((sid) => this.roster[sid].name === name) || null;
  }
  auth(token) {
    if (!token) return null;
    return Object.keys(this.roster).find((sid) => this.roster[sid].tokens.includes(token)) || null;
  }
  // 자막을 볼 언어(기본 한국어)
  langOf(sid) {
    return (this.roster[sid] && this.roster[sid].lang) || 'ko';
  }
  setLang(sid, lang) {
    if (!this.roster[sid] || !isLang(lang)) return false;
    this.roster[sid].lang = lang;
    this.dirty.add('roster');
    return true;
  }
  join(codeIn, nameIn, langIn) {
    const name = clip(nameIn, MAX_NAME);
    const code = clip(codeIn, 8);
    if (!this.live) return { error: '지금 열린 수업이 없어요. 수업이 시작되면 다시 들어와 주세요.' };
    if (code !== this.live.code) return { error: '수업 코드가 맞지 않아요. 화면의 네 자리 숫자를 확인해 주세요.' };
    if (!name) return { error: '이름을 적어 주세요.' };
    const existing = this.sidByName(name);
    if (existing) {
      if (this.live.pending.length >= MAX_PENDING) return { error: '잠시 뒤에 다시 시도해 주세요.' };
      const reqId = rid();
      this.live.pending.push({ reqId, name });
      this.dirty.add('live');
      return { status: 'pending', reqId, name };
    }
    if (Object.keys(this.roster).length >= MAX_ROSTER) return { error: '반 인원이 가득 찼어요. 소장님께 알려 주세요.' };
    const sid = rid();
    const token = rid();
    this.roster[sid] = { name, tokens: [token], lang: isLang(langIn) ? langIn : 'ko' };
    this.dirty.add('roster');
    return { status: 'joined', sid, token, name };
  }
  approve(reqId) {
    if (!this.live) return null;
    const req = this.live.pending.find((p) => p.reqId === reqId);
    if (!req) return null;
    this.live.pending = this.live.pending.filter((p) => p.reqId !== reqId);
    this.dirty.add('live');
    const sid = this.sidByName(req.name);
    if (!sid) return null;
    const token = rid();
    this.roster[sid].tokens = [...this.roster[sid].tokens.slice(-4), token];
    this.dirty.add('roster');
    return { reqId, sid, token, name: req.name };
  }
  reject(reqId) {
    if (!this.live) return;
    this.live.pending = this.live.pending.filter((p) => p.reqId !== reqId);
    this.dirty.add('live');
  }

  // 명단에서 빼기(잘못 들어온 이름, 테스트 학생). 지난 수업 응답은 기록에 남고 이름만 '?'가 된다
  removeStudent(sid) {
    if (!this.roster[sid]) return false;
    delete this.roster[sid];
    for (const p of Object.values(this.photos)) if (p.sid === sid) this.removePhoto(sid, p.id);
    if (this.live) {
      this.live.help = this.live.help.filter((x) => x !== sid);
      this.dirty.add('live');
    }
    this.dirty.add('roster');
    return true;
  }
  rosterList() {
    const count = {};
    for (const p of Object.values(this.photos)) count[p.sid] = (count[p.sid] || 0) + 1;
    return Object.entries(this.roster)
      .map(([sid, r]) => ({ sid, name: r.name, lang: r.lang || 'ko', photos: count[sid] || 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }

  // ---------- 진행 (소장님) ----------
  start(lessonId) {
    const lesson = this.lessons.find((l) => l.id === lessonId);
    if (!lesson) return { error: '수업 자료를 찾지 못했어요.' };
    if (this.live) this.end();
    this.live = {
      id: rid(),
      lessonId: lesson.id,
      term: lesson.term || 1,
      week: lesson.week,
      title: lesson.title,
      steps: lesson.steps,
      code: String(1000 + Math.floor(this.random() * 9000)),
      i: 0,
      phase: 'ready',
      responses: {},
      help: [],
      pending: [],
      teams: null,
      visited: [0],
      startedAt: this.now(),
    };
    this.dirty.add('live');
    return { ok: true };
  }
  step() {
    return this.live ? this.live.steps[this.live.i] : null;
  }
  goto(i) {
    if (!this.live) return;
    const n = Math.max(0, Math.min(this.live.steps.length - 1, i | 0));
    this.live.i = n;
    if (!(this.live.visited ||= [0]).includes(n)) this.live.visited.push(n);
    this.live.phase = 'ready';
    this.live.teams = null;
    this.live.spot = null;
    this.dirty.add('live');
  }
  next() {
    if (!this.live) return;
    const s = this.step();
    const ph = this.live.phase;
    const advance = passive(s.kind) || ph === 'revealed' || (ph === 'closed' && s.kind === 'reflect');
    if (advance) {
      if (this.live.i >= this.live.steps.length - 1) return this.end();
      return this.goto(this.live.i + 1);
    }
    this.live.phase = ph === 'ready' ? 'open' : ph === 'open' ? 'closed' : 'revealed';
    this.dirty.add('live');
  }
  prev() {
    if (this.live && this.live.i > 0) this.goto(this.live.i - 1);
  }
  pickTeams() {
    if (!this.live) return;
    const all = Array.from({ length: this.teamCount }, (_, k) => k + 1);
    const picked = [];
    while (picked.length < Math.min(3, all.length)) {
      const k = Math.floor(this.random() * all.length);
      picked.push(all.splice(k, 1)[0]);
    }
    this.live.teams = picked.map((n) => `${n}조`).join(' → ');
    this.dirty.add('live');
  }
  end() {
    if (!this.live) return;
    const s = { ...this.live, endedAt: this.now(), pending: [], help: [] };
    this.archive[s.id] = s;
    this.meta.lastEndedId = s.id;
    this.live = null;
    this.dirty.add(`session:${s.id}`).add('live').add('meta');
  }

  // 갤러리에서 한 장 크게 보기(같은 장을 다시 누르면 내림)
  spotlight(id) {
    if (!this.live || this.step().kind !== 'gallery') return;
    this.live.spot = id && this.photos[id] && this.live.spot !== id ? id : null;
    this.dirty.add('live');
  }

  // ---------- 좋아보이는 이유 (학생, 수업 밖에서도) ----------
  // 지난 수업이 끝난 뒤부터가 "이번 주"
  since() {
    const last = this.meta.lastEndedId && this.archive[this.meta.lastEndedId];
    return last ? last.endedAt || last.startedAt : 0;
  }
  checkPhoto(sid, whatIn, whyIn) {
    if (!this.roster[sid]) return { error: '먼저 수업에 들어와 주세요.' };
    const why = clip(whyIn, MAX_WHY);
    if (!why) return { error: '왜 좋았는지 한 줄 적어 주세요.' };
    const mine = Object.values(this.photos).filter((p) => p.sid === sid);
    if (mine.length >= MAX_PHOTOS_ALL) return { error: '더 올릴 자리가 없어요. 소장님께 알려 주세요.' };
    if (mine.filter((p) => p.at > this.since()).length >= MAX_PHOTOS_WEEK) return { error: `이번 주에는 ${MAX_PHOTOS_WEEK}장까지 올릴 수 있어요.` };
    return { ok: true, what: clip(whatIn, MAX_WHAT), why };
  }
  addPhoto(sid, { id, what, why, w, h }) {
    const p = { id, sid, what, why, lang: this.langOf(sid), ko: null, w: w | 0, h: h | 0, at: this.now() };
    this.photos[id] = p;
    this.dirty.add(`photo:${id}`);
    return p;
  }
  setPhotoKo(id, ko) {
    if (!this.photos[id]) return;
    this.photos[id].ko = ko;
    this.dirty.add(`photo:${id}`);
  }
  removePhoto(sid, id) {
    const p = this.photos[id];
    if (!p || p.sid !== sid) return false;
    delete this.photos[id];
    if (this.live && this.live.spot === id) { this.live.spot = null; this.dirty.add('live'); }
    this.dirty.add(`photo:${id}`);
    return true;
  }
  recentPhotos() {
    const t = this.since();
    return Object.values(this.photos).filter((p) => p.at > t).sort((a, b) => a.at - b.at);
  }
  // 화면에 보낼 한 장. full이면 이유까지(무대·폰의 크게 보기)
  photoCard(id, full) {
    const p = id && this.photos[id];
    if (!p) return null;
    const card = { id: p.id, name: this.roster[p.sid]?.name || '?', what: (p.ko && p.ko.what) || p.what, w: p.w, h: p.h };
    if (full) Object.assign(card, { why: (p.ko && p.ko.why) || p.why, orig: p.ko ? { what: p.what, why: p.why } : null });
    return card;
  }
  // 내 취향 사전: 내가 올린 전부, 최근 것부터
  myPhotos(sid) {
    const t = this.since();
    return Object.values(this.photos)
      .filter((p) => p.sid === sid)
      .sort((a, b) => b.at - a.at)
      .map((p) => ({ id: p.id, what: p.what, why: p.why, at: p.at, thisWeek: p.at > t }));
  }

  // ---------- 응답 (학생) ----------
  answer(sid, stepId, value) {
    if (!this.live || !this.roster[sid]) return { error: 'no-session' };
    const s = this.step();
    if (!s || s.id !== stepId || this.live.phase !== 'open') return { error: '지금은 받지 않는 응답이에요.' };
    const v = normalize(s, value);
    if (v === undefined) return { error: '응답 형식이 맞지 않아요.' };
    (this.live.responses[s.id] ||= {})[sid] = v;
    this.dirty.add('live');
    return { ok: true };
  }
  setHelp(sid, on) {
    if (!this.live || !this.roster[sid]) return;
    const has = this.live.help.includes(sid);
    if (on && !has) this.live.help.push(sid);
    if (!on && has) this.live.help = this.live.help.filter((x) => x !== sid);
    this.dirty.add('live');
  }

  // ---------- 화면별로 보낼 내용 ----------
  count(stepId) {
    return Object.keys((this.live && this.live.responses[stepId]) || {}).length;
  }
  activities(steps) {
    return steps.map((s, i) => ({ s, i })).filter((x) => !passive(x.s.kind));
  }

  studentView(sid) {
    const me = this.roster[sid];
    const base = { name: me ? me.name : '', lang: this.langOf(sid) };
    if (!this.live) return { ...base, live: false };
    const L = this.live;
    const s = this.step();
    const acts = this.activities(L.steps);
    const mine = passive(s.kind) ? undefined : (L.responses[s.id] || {})[sid];
    let mode = 'watch';
    if (!passive(s.kind)) {
      if (L.phase === 'open') mode = mine === undefined ? 'answer' : 'sent';
      else if (L.phase === 'closed') mode = 'closed';
      else if (L.phase === 'revealed') mode = 'result';
    }
    const view = {
      ...base,
      live: true,
      week: L.week,
      title: L.title,
      mode,
      help: L.help.includes(sid),
      map: acts.map((a) => ({ title: a.s.title, state: a.i < L.i ? 'done' : a.i === L.i ? 'now' : 'next' })),
    };
    if (s.kind === 'gallery') view.gallery = { spot: this.photoCard(L.spot, true) };
    if (!passive(s.kind)) {
      view.step = publicStep(s);
      view.mine = mine;
      if (mode === 'result') view.result = this.studentResult(s, mine);
    }
    return view;
  }
  studentResult(s, mine) {
    const res = this.live.responses[s.id] || {};
    const vals = Object.values(res);
    if (s.kind === 'ask' && s.options && Number.isInteger(s.answer)) {
      const right = vals.filter((v) => v === s.answer).length;
      return { correctText: s.options[s.answer], isCorrect: mine === s.answer, answered: mine !== undefined, rate: vals.length ? Math.round((right / vals.length) * 100) : 0, explain: s.explain || '' };
    }
    if ((s.kind === 'ask' && s.options) || s.kind === 'vote') return { pcts: tally(s, vals) };
    if (s.kind === 'pick') return { choice: mine ? s.options[mine.choice] : null, reason: mine ? mine.reason : '' };
    return {};
  }

  stageView(onlineCount) {
    if (!this.live) {
      const last = this.meta.lastEndedId && this.archive[this.meta.lastEndedId];
      return { live: false, last: last ? { week: last.week, title: last.title, next: last.nextNote || '' } : null };
    }
    const L = this.live;
    const s = this.step();
    const v = { live: true, code: L.code, week: L.week, title: L.title, online: onlineCount, classSize: this.classSize, kind: s.kind, phase: L.phase, i: L.i, total: L.steps.length };
    if (s.kind === 'slide') {
      v.slide = { title: s.title, html: s.html || '' };
      v.first = L.i === 0;
      return v;
    }
    if (s.kind === 'gallery') {
      v.gallery = { title: s.title, items: this.recentPhotos().map((p) => this.photoCard(p.id, false)), spot: this.photoCard(L.spot, true) };
      return v;
    }
    v.step = publicStep(s);
    v.count = this.count(s.id);
    if (L.phase === 'revealed') {
      const res = L.responses[s.id] || {};
      if (s.kind === 'ask' && !s.options) v.texts = Object.values(res).slice(0, 40);
      else if (s.kind === 'ask' || s.kind === 'vote') {
        v.pcts = tally(s, Object.values(res));
        v.correct = Number.isInteger(s.answer) ? s.answer : null;
        v.explain = s.explain || '';
      }
      if (s.kind === 'pick') {
        v.picks = Object.entries(res).map(([sid, a]) => ({ name: this.roster[sid]?.name || '?', choice: s.options[a.choice], reason: a.reason }));
      }
    }
    return v;
  }

  remoteView(onlineSids) {
    const lessons = this.lessons.map((l) => ({ id: l.id, week: l.week, title: l.title }));
    const last = this.meta.lastEndedId && this.archive[this.meta.lastEndedId];
    const base = { lessons, summary: last ? this.summary(last) : null, rosterSize: Object.keys(this.roster).length };
    if (!this.live) return { ...base, live: false };
    const L = this.live;
    const s = this.step();
    const answered = passive(s.kind) ? {} : L.responses[s.id] || {};
    const present = new Set(onlineSids);
    return {
      ...base,
      live: true,
      code: L.code,
      week: L.week,
      title: L.title,
      i: L.i,
      steps: L.steps.map((x) => ({ title: x.title, kind: x.kind })),
      kind: s.kind,
      stepTitle: s.title,
      phase: L.phase,
      count: passive(s.kind) ? 0 : this.count(s.id),
      classSize: this.classSize,
      online: present.size,
      missing: passive(s.kind) ? [] : Object.keys(this.roster).filter((sid) => present.has(sid) && !(sid in answered)).map((sid) => this.roster[sid].name),
      help: L.help.map((sid) => ({ sid, name: this.roster[sid]?.name || '?' })),
      pending: L.pending.map((p) => ({ reqId: p.reqId, name: p.name })),
      teams: L.teams,
      liveSummary: this.summary(L),
      gallery: s.kind === 'gallery' ? { spot: L.spot || null, items: this.recentPhotos().map((p) => this.photoCard(p.id, false)) } : null,
    };
  }

  summary(S) {
    const out = { week: S.week, title: S.title, asks: [], confused: [], noReflect: [], attended: 0 };
    const seen = new Set();
    for (const s of S.steps) {
      const res = S.responses[s.id] || {};
      Object.keys(res).forEach((sid) => seen.add(sid));
      if (s.kind === 'ask' && s.options && Number.isInteger(s.answer)) {
        const vals = Object.values(res);
        const right = vals.filter((v) => v === s.answer).length;
        out.asks.push({ title: s.title, rate: vals.length ? Math.round((right / vals.length) * 100) : null, n: vals.length });
      }
      if (s.kind === 'reflect') {
        for (const [sid, arr] of Object.entries(res)) {
          const c = arr[arr.length - 1];
          if (c) out.confused.push({ name: this.roster[sid]?.name || '?', text: c });
        }
      }
    }
    out.attended = seen.size;
    const reflect = S.steps.find((s) => s.kind === 'reflect');
    if (reflect) {
      const res = S.responses[reflect.id] || {};
      out.noReflect = [...seen].filter((sid) => !(sid in res)).map((sid) => this.roster[sid]?.name || '?');
    }
    return out;
  }

  records(sid) {
    const sessions = Object.values(this.archive).concat(this.live ? [this.live] : []);
    sessions.sort((a, b) => b.startedAt - a.startedAt);
    return sessions
      .map((S) => ({
        id: S.id,
        week: S.week,
        title: S.title,
        live: S === this.live,
        latest: S.id === this.meta.lastEndedId,
        items: S.steps
          .filter((s) => !passive(s.kind) && S.responses[s.id] && sid in S.responses[s.id])
          .map((s) => ({ kind: s.kind, title: s.title, text: describe(s, S.responses[s.id][sid]) })),
      }))
      .filter((r) => r.items.length);
  }
}

// ---------- 도움 함수 ----------
export function publicStep(s) {
  const { answer, explain, ...rest } = s; // 정답과 해설은 공개 전까지 보내지 않는다
  return rest;
}
function normalize(s, value) {
  const n = s.options ? s.options.length : 0;
  const okIndex = (x) => Number.isInteger(x) && x >= 0 && x < n;
  if (s.kind === 'ask') {
    if (s.options) return okIndex(value) ? value : undefined;
    const t = clip(value, MAX_TEXT);
    return t ? t : undefined;
  }
  if (s.kind === 'vote') return okIndex(value) ? value : undefined;
  if (s.kind === 'pick') {
    if (!value || !okIndex(value.choice)) return undefined;
    return { choice: value.choice, reason: clip(value.reason, 300) };
  }
  if (s.kind === 'reflect') {
    if (!Array.isArray(value)) return undefined;
    const arr = (s.fields || []).map((_, k) => clip(value[k], MAX_TEXT));
    return arr.some(Boolean) ? arr : undefined;
  }
  return undefined;
}
function tally(s, vals) {
  const n = (s.options || []).length;
  const counts = Array(n).fill(0);
  vals.forEach((v) => { if (Number.isInteger(v) && v < n) counts[v]++; });
  const total = vals.length || 1;
  return counts.map((c) => Math.round((c / total) * 100));
}
function describe(s, v) {
  if (s.kind === 'ask') return s.options ? s.options[v] + (Number.isInteger(s.answer) ? (v === s.answer ? ' (맞음)' : ' (다시 보기)') : '') : v;
  if (s.kind === 'vote') return s.options[v];
  if (s.kind === 'pick') return `${s.options[v.choice]}${v.reason ? ' · ' + v.reason : ''}`;
  if (s.kind === 'reflect') return v.filter(Boolean).join(' / ');
  return '';
}
