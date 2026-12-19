// 발표 실시간 자막. 말한 문장은 메모리에만 두고 저장하지 않는다(수업이 끝나거나 자막을 끄면 사라짐).
import { LANG, isLang } from '../public/langs.js';

const MAX_LINES = 40;
const MAX_LEN = 300;

export class Captions {
  constructor() {
    this.on = null; // { speaker: 'teacher' | sid, name, lang }
    this.lines = []; // { id, lang, text, tr: { code: text } }
    this.partial = '';
    this.seq = 0;
  }
  start(speaker, name, lang) {
    this.on = { speaker, name, lang: isLang(lang) ? lang : 'ko' };
    this.lines = [];
    this.partial = '';
  }
  stop() {
    this.on = null;
    this.lines = [];
    this.partial = '';
  }
  setLang(lang) {
    if (this.on && isLang(lang)) this.on.lang = lang;
  }
  isSpeaker(who) {
    return !!this.on && this.on.speaker === who;
  }
  interim(text) {
    if (!this.on) return false;
    const t = String(text ?? '').slice(0, MAX_LEN);
    if (t === this.partial) return false;
    this.partial = t;
    return true;
  }
  final(text) {
    if (!this.on) return null;
    const t = String(text ?? '').trim().slice(0, MAX_LEN);
    this.partial = '';
    if (!t) return null;
    const line = { id: ++this.seq, lang: this.on.lang, text: t, tr: {} };
    this.lines.push(line);
    if (this.lines.length > MAX_LINES) this.lines.shift();
    return line;
  }
  // 번역이 끝나면 채운다. 그사이 자막이 꺼졌으면 버린다.
  fill(id, tr) {
    const line = this.lines.find((l) => l.id === id);
    if (!line) return false;
    for (const [k, v] of Object.entries(tr || {})) if (isLang(k) && typeof v === 'string' && v.trim()) line.tr[k] = v.trim().slice(0, MAX_LEN * 2);
    line.done = true;
    return true;
  }
  // 한 사람(또는 무대)이 볼 자막: 자기 언어로, 번역 전이면 원문
  view(lang, recent = 6) {
    if (!this.on) return null;
    const pick = (l) => (l.lang === lang ? { text: l.text } : l.tr[lang] ? { text: l.tr[lang], orig: l.text } : l.done ? { text: l.text } : { text: l.text, waiting: true });
    return {
      speaker: this.on.name,
      speakerLang: this.on.lang,
      speakerLabel: LANG[this.on.lang].label,
      lang,
      lines: this.lines.slice(-recent).map((l) => ({ id: l.id, ...pick(l) })),
      partial: this.partial,
    };
  }
}

// 문장 하나를 필요한 언어들로 번역. ai = env.AI (Workers AI 바인딩)
export async function translate(ai, model, text, from, targets) {
  const want = [...new Set(targets)].filter((c) => c !== from && isLang(c));
  if (!want.length) return {};
  if (!ai) return {};
  try {
    const list = want.map((c) => `"${c}": ${LANG[c].name}`).join(', ');
    const res = await ai.run(model, {
      messages: [
        { role: 'system', content: 'You translate live spoken captions from a university interior design class. Keep design terms accurate and the tone natural and short. Reply with one JSON object only, no other text.' },
        { role: 'user', content: `Source language: ${LANG[from].name}. Translate into ${list}. Use these codes as JSON keys.\n\nText: ${text}` },
      ],
      max_tokens: 400,
      temperature: 0.2,
      // 생각 단계를 끈다: 켜 두면 한 문장에 10초 넘게 걸리고 한도를 다 써서 빈 답이 온다
      chat_template_kwargs: { enable_thinking: false },
    });
    const body = res?.response ?? res?.choices?.[0]?.message?.content ?? '';
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    const m = raw.match(/\{[\s\S]*\}/);
    const obj = m ? JSON.parse(m[0]) : {};
    const out = {};
    for (const c of want) if (typeof obj[c] === 'string') out[c] = obj[c];
    if (Object.keys(out).length === want.length) return out;
    // 빠진 언어는 번역 전용 모델로 채운다
    for (const c of want.filter((c) => !out[c])) out[c] = await m2m(ai, text, from, c);
    return out;
  } catch {
    const out = {};
    for (const c of want) out[c] = await m2m(ai, text, from, c).catch(() => '');
    return out;
  }
}

async function m2m(ai, text, from, to) {
  const r = await ai.run('@cf/meta/m2m100-1.2b', { text, source_lang: from, target_lang: to });
  return r?.translated_text || '';
}
