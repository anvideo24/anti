// 브라우저 음성 인식(Web Speech API)을 감싼 작은 도우미.
// Chrome(안드로이드·PC)과 iPhone Safari에서 된다. 카카오톡 같은 앱 안 브라우저에서는 안 될 수 있다.
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
export const speechSupported = !!Rec;

export function createSpeaker({ lang, onText, onState }) {
  let rec = null;
  let want = false; // 사용자가 켜 둔 상태인지(브라우저가 저절로 멈추면 다시 켠다)
  let speech = lang;
  let lastSent = 0;
  let pending = '';
  let timer = 0;

  const flushInterim = () => {
    timer = 0;
    lastSent = Date.now();
    onText(pending, false);
  };
  const interim = (t) => {
    pending = t;
    if (timer) return;
    const wait = Math.max(0, 250 - (Date.now() - lastSent));
    timer = setTimeout(flushInterim, wait);
  };

  const begin = () => {
    rec = new Rec();
    rec.lang = speech;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let part = '';
      for (let k = e.resultIndex; k < e.results.length; k++) {
        const r = e.results[k];
        if (r.isFinal) {
          clearTimeout(timer);
          timer = 0;
          onText(r[0].transcript, true);
        } else part += r[0].transcript;
      }
      if (part) interim(part);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        want = false;
        onState('denied');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') onState('error', e.error);
    };
    rec.onend = () => {
      if (want) setTimeout(() => want && begin(), 200);
      else onState('off');
    };
    try {
      rec.start();
      onState('on');
    } catch {
      onState('error');
    }
  };

  return {
    start() {
      if (!Rec || want) return;
      want = true;
      begin();
    },
    stop() {
      want = false;
      if (rec) rec.stop();
    },
    setLang(l) {
      speech = l;
      if (want && rec) rec.stop(); // onend에서 새 언어로 다시 켜진다
    },
    get on() {
      return want;
    },
  };
}
