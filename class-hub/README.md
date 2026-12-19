# 수업 허브

수업 시간에 학생 폰, 프로젝터, 소장님 폰이 함께 움직이는 작은 웹앱입니다. 가입 없이 QR과 이름만으로 들어옵니다.

| 주소 | 누가 | 하는 일 |
|---|---|---|
| `/` | 학생 폰 | "지금" 할 일 하나만 보임. 답하기, 막혔어요 신호, 수업 뒤 내 기록 |
| `/stage` | 프로젝터 | 슬라이드, 입장 QR과 코드, 응답 수, 공개된 결과 |
| `/remote` | 소장님 폰 | 큰 버튼 하나로 진행(다음 → 활동 열기 → 마감 → 결과 공개), 미응답 명단, 막힘 신호, 발표 팀 뽑기, 지난 수업 요약 |

## 발표 실시간 자막

유학생이 모국어로 발표하면 무대에는 한국어 자막이, 듣는 학생 폰에는 각자 고른 언어로 자막이 뜹니다. 소장님 말씀도 같은 방식으로 학생 언어로 번역됩니다.

1. 학생은 입장할 때(또는 화면 위 언어 버튼에서) 자막 언어를 고릅니다. 한국어·English·中文·Tiếng Việt·O'zbekcha·Монгол·नेपाली·日本語·Русский
2. 리모컨에서 **자막** → 발표할 사람을 누릅니다(소장님 본인도 가능).
3. 발표자 폰에 "말하기 시작" 버튼이 뜹니다. 말하는 언어를 고르고 누르면 됩니다.
4. 끝나면 리모컨에서 **자막 끄기**. 자막은 저장하지 않습니다.

- 음성 인식: 발표자 폰 브라우저의 기본 기능(Web Speech API). Chrome(안드로이드·PC)과 iPhone Safari에서 되고, 카카오톡 안 브라우저에서는 안 될 수 있습니다. 무료.
- 번역: Cloudflare Workers AI(`TRANSLATE_MODEL`, 기본 Gemma 4, 실패하면 m2m100). 문장 하나에 약 1~2 뉴런이라 무료 한도(하루 10,000 뉴런)로 하루 수천 문장까지 됩니다.

무대와 리모컨은 처음 한 번 "소장님 열쇠"(`TEACHER_KEY`)를 넣으면 그 기기에 기억합니다. 무대 화면은 두 번 누르면 전체 화면이 됩니다.

## 내 컴퓨터에서 켜 보기

```bash
cd class-hub
npm install
echo "TEACHER_KEY=아무거나" > .dev.vars   # git에 올라가지 않음
npm run dev                                # http://localhost:8787 (번역에 Cloudflare 로그인 필요)
npm run dev:local                          # 로그인 없이: 번역은 "[en] 원문"처럼 흉내만 냄
```

같은 와이파이의 폰으로 보려면 `npm run dev -- --ip 0.0.0.0` 후 컴퓨터 IP 주소로 접속합니다.

## 인터넷에 올리기 (Cloudflare 무료 플랜)

```bash
npx wrangler login
npx wrangler secret put TEACHER_KEY   # 소장님 열쇠 등록
npm run deploy                        # https://class-hub.<계정>.workers.dev
```

Durable Objects 무료 한도는 하루 요청 10만 건이라 25명 수업에는 넉넉합니다.

## 확인

```bash
npm test       # 상태 로직 단위 테스트
npm run e2e    # 빈 서버를 따로 띄워 리모컨·무대·학생 폰(브라우저) + 학생 23명(봇)으로 한 수업을 끝까지 돌림
```

`npm run e2e`는 Playwright가 필요합니다(`npm i -D playwright && npx playwright install chromium`). 화면 캡처는 `test/shots/`에 남습니다.

## 수업 하나 만들기

`src/lessons/w07.json`을 복사해 고치고 `src/lessons/index.js`에 추가합니다. 단계(`steps`)는 위에서부터 순서대로 진행됩니다.

| kind | 학생이 하는 일 | 필요한 칸 |
|---|---|---|
| `slide` | 화면 보기 | `html` |
| `ask` | 보기 고르기 또는 글로 답하기 | `question`, `options`(없으면 글), `answer`(정답 번호, 0부터), `explain` |
| `vote` | 찬반 투표 | `question`, `options` |
| `pick` | 안 하나 고르고 이유 쓰기 | `question`, `options` |
| `reflect` | 출구 티켓(소장님만 봄, 결과 공개 없음) | `fields`: `[{ "label": "...", "multiline": true }]` |

`reflect`의 마지막 칸에 적힌 내용은 리모컨의 "헷갈린 것"으로 모여 다음 주 복습 퀴즈 후보가 됩니다.

## 구조

- `src/core.js`: 수업 상태와 규칙 전부(순수 함수, 테스트 대상)
- `src/caption.js`: 발표 자막(메모리에만 보관)과 번역 호출
- `public/langs.js`, `public/speech.js`: 자막 언어 목록, 브라우저 음성 인식
- `src/worker.js`: Cloudflare Worker + Durable Object 교실 하나. 웹소켓으로 세 화면에 각자 볼 것만 보냄. 정답은 공개 전까지 학생에게 가지 않음
- `public/`: 화면 세 개(빌드 없음, 바닐라 JS)
- 저장: Durable Object 저장소에 명단, 진행 중 수업, 지난 수업 기록

## 정해 둔 것과 아직 정할 것

- 정해 둠: 실명(이름만), 폰 우선, 강조색 `#2B59C3`, 같은 이름이 새 기기로 오면 소장님 승인
- 정할 것: 허브 이름, 학교 와이파이·프로젝터 환경, 사진 올리기(2차, R2 사용)
