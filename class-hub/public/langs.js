// 자막 언어 목록. 학생 폰·리모컨·서버가 함께 쓴다.
// speech: 브라우저 음성 인식(Web Speech API) 언어 코드, name: 번역 모델에 넘길 영어 이름
export const LANGS = [
  { code: 'ko', label: '한국어', speech: 'ko-KR', name: 'Korean' },
  { code: 'en', label: 'English', speech: 'en-US', name: 'English' },
  { code: 'zh', label: '中文', speech: 'zh-CN', name: 'Simplified Chinese' },
  { code: 'vi', label: 'Tiếng Việt', speech: 'vi-VN', name: 'Vietnamese' },
  { code: 'uz', label: "O'zbekcha", speech: 'uz-UZ', name: 'Uzbek' },
  { code: 'mn', label: 'Монгол', speech: 'mn-MN', name: 'Mongolian' },
  { code: 'ne', label: 'नेपाली', speech: 'ne-NP', name: 'Nepali' },
  { code: 'ja', label: '日本語', speech: 'ja-JP', name: 'Japanese' },
  { code: 'ru', label: 'Русский', speech: 'ru-RU', name: 'Russian' },
];
export const LANG = Object.fromEntries(LANGS.map((l) => [l.code, l]));
export const isLang = (c) => typeof c === 'string' && c in LANG;
