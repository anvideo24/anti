// "중요했던 것" 세 줄 초안. 출구 티켓의 헷갈린 것과 낮은 정답률을 보고 AI가 쓰고, 소장님이 고쳐서 확정한다.
export function recapInput(week, rec) {
  const asks = rec.items.filter((i) => i.rate !== undefined).map((i) => `- ${i.title}: ${i.question} → 정답률 ${i.rate}%`);
  const confused = rec.items
    .filter((i) => i.kind === 'reflect')
    .flatMap((i) => i.rows.map((r) => r.values[r.values.length - 1]))
    .filter(Boolean)
    .slice(0, 40);
  const learned = rec.items
    .filter((i) => i.kind === 'reflect')
    .flatMap((i) => i.rows.map((r) => r.values[0]))
    .filter(Boolean)
    .slice(0, 25);
  return `주차: ${week.title}\n목표: ${week.goal}\n\n퀴즈 결과:\n${asks.join('\n') || '(없음)'}\n\n학생들이 적은 "오늘 배운 것":\n${learned.map((x) => '- ' + x.replace(/\n/g, ' / ')).join('\n') || '(없음)'}\n\n학생들이 적은 "헷갈린 것":\n${confused.map((x) => '- ' + x).join('\n') || '(없음)'}`;
}

export async function draftRecap(ai, model, input) {
  const res = await ai.run(model, {
    messages: [
      { role: 'system', content: '당신은 대학 인테리어디자인 수업의 조교입니다. 수업 기록을 보고 이번 주에 "중요했던 것"을 학생이 나중에 다시 읽을 세 줄로 정리합니다. 각 줄은 한 문장, 쉬운 한국어, 존댓말 없이 "~다"로 끝냅니다. 헷갈린 것이 많았던 개념은 바로잡는 문장으로 씁니다. 세 줄만 출력하고 번호나 다른 말은 붙이지 않습니다.' },
      { role: 'user', content: input },
    ],
    max_tokens: 300,
    temperature: 0.3,
    chat_template_kwargs: { enable_thinking: false },
  });
  const body = res?.response ?? res?.choices?.[0]?.message?.content ?? '';
  return String(body)
    .split('\n')
    .map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 3);
}
