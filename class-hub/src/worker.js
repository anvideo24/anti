import { DurableObject } from 'cloudflare:workers';
import { Core } from './core.js';
import { LESSONS } from './lessons/index.js';
import { Captions, translate } from './caption.js';
import { LANG, isLang } from '../public/langs.js';

// 반 하나 = Durable Object 하나. 모든 화면이 /ws 로 이 방에 붙는다.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const room = () => env.CLASSROOM.get(env.CLASSROOM.idFromName('main'));
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
      return room().fetch(request);
    }
    if (url.pathname === '/api/photo' || url.pathname.startsWith('/img/')) return room().fetch(request);
    return env.ASSETS.fetch(request);
  },
};

const sameKey = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let k = 0; k < a.length; k++) d |= a.charCodeAt(k) ^ b.charCodeAt(k);
  return d === 0;
};

export class ClassRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      const [roster, live, meta, sessions, photoList] = await Promise.all([
        ctx.storage.get('roster'),
        ctx.storage.get('live'),
        ctx.storage.get('meta'),
        ctx.storage.list({ prefix: 'session:' }),
        ctx.storage.list({ prefix: 'photo:' }),
      ]);
      const photos = {};
      for (const [, p] of photoList) photos[p.id] = p;
      const archive = {};
      for (const [, s] of sessions) archive[s.id] = s;
      this.captions = new Captions();
      this.core = new Core({
        roster: roster || {},
        live: live || null,
        meta: meta || {},
        archive,
        photos,
        lessons: LESSONS,
        classSize: Number(env.CLASS_SIZE || 25),
        teamCount: Number(env.TEAM_COUNT || 10),
      });
    });
  }

  // 번역: Workers AI. 로컬 확인용으로 FAKE_TRANSLATE가 있으면 "[언어] 원문"을 돌려준다
  async translateLine(line, targets) {
    if (this.env.FAKE_TRANSLATE) {
      await new Promise((r) => setTimeout(r, 50));
      return Object.fromEntries(targets.filter((c) => c !== line.lang).map((c) => [c, `[${c}] ${line.text}`]));
    }
    return translate(this.env.AI, this.env.TRANSLATE_MODEL || '@cf/google/gemma-4-26b-a4b-it', line.text, line.lang, targets);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/api/photo') return this.upload(request);
    if (url.pathname.startsWith('/img/')) return this.image(url.pathname);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    if (text.length > 8000) return;
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (!m || typeof m.t !== 'string') return;
    const att = ws.deserializeAttachment() || {};
    const core = this.core;
    const send = (o) => ws.send(JSON.stringify(o));
    const isTeacher = att.role === 'remote' || att.role === 'stage';

    switch (m.t) {
      case 'hello': {
        if (m.role === 'remote' || m.role === 'stage') {
          if (!this.env.TEACHER_KEY) return send({ t: 'error', text: 'TEACHER_KEY가 아직 설정되지 않았어요.' });
          if (!sameKey(m.key, this.env.TEACHER_KEY)) return send({ t: 'denied' });
          ws.serializeAttachment({ role: m.role });
          break;
        }
        const sid = core.auth(m.token);
        if (!sid) return send({ t: 'need_join', live: !!core.live });
        ws.serializeAttachment({ role: 'student', sid });
        send({ t: 'hello_ok', name: core.roster[sid].name });
        break;
      }
      case 'join': {
        const r = core.join(m.code, m.name, m.lang);
        if (r.error) {
          send({ t: 'join_error', text: r.error });
          break;
        }
        if (r.status === 'pending') {
          ws.serializeAttachment({ role: 'pending', reqId: r.reqId });
          send({ t: 'pending', name: r.name });
        } else {
          ws.serializeAttachment({ role: 'student', sid: r.sid });
          send({ t: 'joined', token: r.token, name: r.name });
        }
        break;
      }
      case 'answer':
        if (att.role !== 'student') return;
        {
          const r = core.answer(att.sid, m.stepId, m.value);
          if (r.error && r.error !== 'no-session') send({ t: 'toast', text: r.error });
        }
        break;
      case 'help':
        if (att.role !== 'student') return;
        core.setHelp(att.sid, !!m.on);
        break;
      case 'lang':
        if (att.role !== 'student') return;
        core.setLang(att.sid, m.lang);
        break;
      case 'say': {
        // 발표자 폰(또는 소장님 리모컨)에서 들어온 음성 인식 결과
        const who = att.role === 'student' ? att.sid : att.role === 'remote' ? 'teacher' : null;
        if (!who || !this.captions.isSpeaker(who)) return;
        if (isLang(m.lang)) this.captions.setLang(m.lang);
        if (!m.final) {
          if (this.captions.interim(m.text)) this.sendCaptions();
          return;
        }
        const line = this.captions.final(m.text);
        if (!line) return;
        this.sendCaptions();
        const tr = await this.translateLine(line, this.captionTargets());
        if (this.captions.fill(line.id, tr)) this.sendCaptions();
        return;
      }
      case 'mine':
        if (att.role !== 'student') return;
        return send({ t: 'mine', items: core.myPhotos(att.sid), since: core.since() });
      case 'delphoto':
        if (att.role !== 'student') return;
        if (!core.removePhoto(att.sid, m.id)) return;
        await this.persist();
        send({ t: 'mine', items: core.myPhotos(att.sid), since: core.since() });
        this.broadcast();
        return;
      case 'records':
        if (att.role !== 'student') return;
        return send({ t: 'records', items: core.records(att.sid) });
      case 'cmd': {
        if (!isTeacher) return send({ t: 'denied' });
        const op = m.op;
        if (op === 'start') {
          const r = core.start(m.lessonId);
          if (r.error) send({ t: 'toast', text: r.error });
        } else if (op === 'next') core.next();
        else if (op === 'prev') core.prev();
        else if (op === 'goto') core.goto(m.i);
        else if (op === 'teams') core.pickTeams();
        else if (op === 'end') {
          core.end();
          this.captions.stop();
        }
        else if (op === 'spot') core.spotlight(m.id);
        else if (op === 'ackHelp') core.setHelp(m.sid, false);
        else if (op === 'caption') {
          if (m.speaker === 'teacher') this.captions.start('teacher', '소장님', isLang(m.lang) ? m.lang : 'ko');
          else if (m.speaker && core.roster[m.speaker]) this.captions.start(m.speaker, core.roster[m.speaker].name, core.langOf(m.speaker));
          else this.captions.stop();
        }
        else if (op === 'reject') core.reject(m.reqId);
        else if (op === 'approve') {
          const r = core.approve(m.reqId);
          if (r) {
            for (const w of this.ctx.getWebSockets()) {
              const a = w.deserializeAttachment() || {};
              if (a.role === 'pending' && a.reqId === r.reqId) {
                w.serializeAttachment({ role: 'student', sid: r.sid });
                w.send(JSON.stringify({ t: 'joined', token: r.token, name: r.name }));
              }
            }
          }
        }
        break;
      }
      default:
        return;
    }
    await this.persist();
    this.broadcast();
    this.sendCaptions();
  }

  // ---------- 좋아보이는 이유: 사진 올리기와 보여 주기 ----------
  // 사진은 학생 폰에서 줄여서(큰 것 1280px, 작은 것 400px, JPEG) 보낸다. Durable Object 저장소에 그대로 둔다.
  async upload(request) {
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405);
    if (Number(request.headers.get('content-length') || 0) > 2_500_000) return json({ error: '사진이 너무 커요.' }, 413);
    let form;
    try {
      form = await request.formData();
    } catch {
      return json({ error: '올리기 형식이 맞지 않아요.' }, 400);
    }
    const core = this.core;
    const sid = core.auth(String(form.get('token') || ''));
    if (!sid) return json({ error: '먼저 수업에 들어와 주세요.' }, 401);
    const ok = core.checkPhoto(sid, form.get('what'), form.get('why'));
    if (ok.error) return json(ok, 400);
    const full = form.get('full');
    const thumb = form.get('thumb');
    const bytes = async (f, max) => {
      if (!f || typeof f.arrayBuffer !== 'function' || f.size > max) return null;
      const b = new Uint8Array(await f.arrayBuffer());
      return b[0] === 0xff && b[1] === 0xd8 ? b : null; // JPEG만
    };
    const fb = await bytes(full, 1_800_000);
    const tb = await bytes(thumb, 400_000);
    if (!fb || !tb) return json({ error: '사진을 읽지 못했어요. 다른 사진으로 해 볼까요?' }, 400);
    const id = crypto.randomUUID();
    await this.ctx.storage.put({ [`img:${id}:f`]: fb, [`img:${id}:t`]: tb });
    const p = core.addPhoto(sid, { id, what: ok.what, why: ok.why, w: Number(form.get('w')), h: Number(form.get('h')) });
    await this.persist();
    this.broadcast();
    this.sendMine(sid);
    // 유학생이 쓴 글은 무대용으로 한국어 번역을 붙여 둔다
    if (p.lang !== 'ko') {
      this.ctx.waitUntil(
        (async () => {
          const what = p.what ? (await this.translateText(p.what, p.lang)) : '';
          const why = await this.translateText(p.why, p.lang);
          if (why) {
            core.setPhotoKo(id, { what, why });
            await this.persist();
            this.broadcast();
          }
        })(),
      );
    }
    return json({ ok: true, id });
  }

  async translateText(text, from) {
    const line = { text, lang: from };
    const tr = await this.translateLine(line, ['ko']).catch(() => ({}));
    return tr.ko || '';
  }

  async image(path) {
    const m = path.match(/^\/img\/([0-9a-f-]{36})\/(f|t)$/);
    if (!m || !this.core.photos[m[1]]) return new Response('not found', { status: 404 });
    const b = await this.ctx.storage.get(`img:${m[1]}:${m[2]}`);
    if (!b) return new Response('not found', { status: 404 });
    return new Response(b, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  }

  sendMine(sid) {
    const msg = JSON.stringify({ t: 'mine', items: this.core.myPhotos(sid), since: this.core.since() });
    for (const w of this.ctx.getWebSockets()) {
      const a = w.deserializeAttachment() || {};
      if (a.role === 'student' && a.sid === sid) try { w.send(msg); } catch { /* 무시 */ }
    }
  }

  // 지금 접속한 사람들이 보는 언어 + 무대(한국어)
  captionTargets() {
    const langs = new Set(['ko']);
    for (const w of this.ctx.getWebSockets()) {
      const a = w.deserializeAttachment() || {};
      if (a.role === 'student') langs.add(this.core.langOf(a.sid));
    }
    return [...langs];
  }

  // 자막은 화면 전체 상태와 따로 보낸다(말하는 동안 자주 바뀌므로)
  sendCaptions() {
    const cap = this.captions;
    const cache = {};
    const viewFor = (lang) => (cache[lang] ||= cap.view(lang));
    for (const w of this.ctx.getWebSockets()) {
      const a = w.deserializeAttachment() || {};
      let msg = null;
      if (a.role === 'student') msg = { t: 'caption', c: viewFor(this.core.langOf(a.sid)), me: cap.isSpeaker(a.sid) };
      else if (a.role === 'stage') msg = { t: 'caption', c: viewFor('ko') };
      else if (a.role === 'remote') msg = { t: 'caption', c: viewFor('ko'), me: cap.isSpeaker('teacher') };
      if (!msg) continue;
      try {
        w.send(JSON.stringify(msg));
      } catch {
        /* 끊긴 소켓은 무시 */
      }
    }
  }

  async webSocketClose(ws) {
    ws.serializeAttachment({ role: null });
    this.broadcast();
  }
  async webSocketError(ws) {
    ws.serializeAttachment({ role: null });
    this.broadcast();
  }

  async persist() {
    const core = this.core;
    if (!core.dirty.size) return;
    const puts = {};
    const dels = [];
    for (const k of core.dirty) {
      if (k === 'roster') puts.roster = core.roster;
      else if (k === 'meta') puts.meta = core.meta;
      else if (k === 'live') {
        if (core.live) puts.live = core.live;
        else dels.push('live');
      } else if (k.startsWith('session:')) puts[k] = core.archive[k.slice(8)];
      else if (k.startsWith('photo:')) {
        const id = k.slice(6);
        if (core.photos[id]) puts[k] = core.photos[id];
        else dels.push(k, `img:${id}:f`, `img:${id}:t`);
      }
    }
    core.dirty.clear();
    if (Object.keys(puts).length) await this.ctx.storage.put(puts);
    if (dels.length) await this.ctx.storage.delete(dels);
  }

  broadcast() {
    const sockets = this.ctx.getWebSockets();
    const atts = sockets.map((w) => w.deserializeAttachment() || {});
    const online = [...new Set(atts.filter((a) => a.role === 'student').map((a) => a.sid))];
    let stage, remote;
    sockets.forEach((w, k) => {
      const a = atts[k];
      try {
        if (a.role === 'student') w.send(JSON.stringify({ t: 'state', view: this.core.studentView(a.sid) }));
        else if (a.role === 'stage') w.send(JSON.stringify({ t: 'state', view: (stage ||= this.core.stageView(online.length)) }));
        else if (a.role === 'remote') w.send(JSON.stringify({ t: 'state', view: (remote ||= { ...this.core.remoteView(online), people: online.map((sid) => ({ sid, name: this.core.roster[sid]?.name || '?', lang: LANG[this.core.langOf(sid)].label })).sort((x, y) => x.name.localeCompare(y.name, 'ko')), caption: this.captions.on ? { speaker: this.captions.on.speaker, name: this.captions.on.name } : null }) }));
      } catch {
        /* 끊긴 소켓은 무시 */
      }
    });
  }
}
