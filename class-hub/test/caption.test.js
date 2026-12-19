import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Captions, translate } from '../src/caption.js';

test('발표자만 말할 수 있고, 각자 자기 언어로 본다', () => {
  const c = new Captions();
  assert.equal(c.view('ko'), null);
  c.start('s1', '민', 'vi');
  assert.ok(c.isSpeaker('s1'));
  assert.ok(!c.isSpeaker('teacher'));
  assert.ok(c.interim('Xin chào'));
  assert.equal(c.view('ko').partial, 'Xin chào');
  const line = c.final(' Xin chào các bạn ');
  assert.equal(line.text, 'Xin chào các bạn');
  assert.equal(c.view('ko').partial, '');
  // 번역 전: 원문 + 기다리는 중
  assert.deepEqual(c.view('ko').lines[0], { id: 1, text: 'Xin chào các bạn', waiting: true });
  // 같은 언어는 원문 그대로
  assert.deepEqual(c.view('vi').lines[0], { id: 1, text: 'Xin chào các bạn' });
  c.fill(1, { ko: '안녕하세요 여러분', en: 'Hello everyone', xx: 'bad' });
  assert.deepEqual(c.view('ko').lines[0], { id: 1, text: '안녕하세요 여러분', orig: 'Xin chào các bạn' });
  // 번역이 끝났는데 그 언어가 없으면 원문(기다림 표시 없음)
  assert.deepEqual(c.view('ja').lines[0], { id: 1, text: 'Xin chào các bạn' });
  assert.equal(c.view('ko').speakerLabel, 'Tiếng Việt');
  c.stop();
  assert.equal(c.final('x'), null);
  assert.equal(c.fill(1, { ko: 'x' }), false);
});

test('빈 말과 긴 말, 줄 수 제한', () => {
  const c = new Captions();
  c.start('teacher', '소장님', 'ko');
  assert.equal(c.final('   '), null);
  assert.equal(c.final('가'.repeat(999)).text.length, 300);
  for (let k = 0; k < 50; k++) c.final('문장 ' + k);
  assert.equal(c.lines.length, 40);
  assert.equal(c.view('ko', 3).lines.length, 3);
});

test('번역: 모델 JSON을 쓰고, 빠진 언어는 번역 전용 모델로 채운다', async () => {
  const calls = [];
  const ai = {
    async run(model, input) {
      calls.push(model);
      if (model === 'llm') assert.equal(input.chat_template_kwargs.enable_thinking, false);
      if (model === '@cf/meta/m2m100-1.2b') return { translated_text: `m2m:${input.target_lang}` };
      return { choices: [{ message: { content: '```json\n{"ko": "안녕", "en": "hi"}\n```' } }] };
    },
  };
  const out = await translate(ai, 'llm', 'xin chào', 'vi', ['ko', 'en', 'zh', 'vi', 'ko']);
  assert.deepEqual(out, { ko: '안녕', en: 'hi', zh: 'm2m:zh' });
  assert.deepEqual(calls, ['llm', '@cf/meta/m2m100-1.2b']);
  // 모델이 실패하면 전부 번역 전용 모델로
  const bad = { async run(model, input) { if (model === 'llm') throw new Error('down'); return { translated_text: input.target_lang }; } };
  assert.deepEqual(await translate(bad, 'llm', 'x', 'ko', ['en']), { en: 'en' });
  // 바인딩이 없거나 대상이 원문 언어뿐이면 번역하지 않는다
  assert.deepEqual(await translate(null, 'llm', 'x', 'ko', ['en']), {});
  assert.deepEqual(await translate(ai, 'llm', 'x', 'ko', ['ko']), {});
});
