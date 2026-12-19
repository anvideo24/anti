// 세 화면이 함께 쓰는 연결·도움 함수
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function connect(onMessage, onOpen) {
  let ws;
  let wait = 500;
  let queue = [];
  const banner = document.createElement('div');
  banner.className = 'offline';
  banner.textContent = '연결 중이에요…';
  banner.hidden = true;
  document.body.append(banner);

  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      wait = 500;
      banner.hidden = true;
      onOpen(api);
      queue.forEach((m) => ws.send(m));
      queue = [];
    };
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(e.data), api);
      } catch (err) {
        console.error(err);
      }
    };
    ws.onclose = () => {
      banner.hidden = false;
      setTimeout(open, wait);
      wait = Math.min(wait * 2, 8000);
    };
  };
  const api = {
    send(o) {
      const m = JSON.stringify(o);
      if (ws && ws.readyState === 1) ws.send(m);
      else queue.push(m);
    },
  };
  open();
  return api;
}

let toastTimer;
export function toast(text) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

// 소장님 열쇠: 처음 한 번 화면에서 받아 이 기기에 기억한다
export const getKey = () => localStorage.getItem('hub.key') || '';
export const setKey = (k) => (k ? localStorage.setItem('hub.key', k) : localStorage.removeItem('hub.key'));

export function keyForm(root, onDone) {
  root.innerHTML = `<form class="keyform" style="max-width:360px;margin:20vh auto;padding:24px;display:flex;flex-direction:column;gap:12px">
    <h1 style="margin:0;font-size:24px">소장님 열쇠</h1>
    <label for="k">처음 한 번만 넣으면 이 기기에 기억해요.</label>
    <input id="k" class="field" type="password" autocomplete="current-password" required>
    <button class="main">열기</button></form>`;
  root.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const k = root.querySelector('#k').value.trim();
    if (k) { setKey(k); onDone(k); }
  };
}

// 슬라이드 한 장을 그리는 글꼴·크기(--u = 화면 너비의 1%). 무대와 주차 페이지가 같이 쓴다
export const SLIDE_CSS = `
  @import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css');
  html,body{margin:0;height:100%}
  body{font-family:'Pretendard Variable',Pretendard,'Apple SD Gothic Neo','Noto Sans KR',system-ui,sans-serif;color:#111418;word-break:keep-all;font-size:calc(var(--u)*1.9);line-height:1.55}
  .kicker{color:#2b59c3;font-weight:700;font-size:calc(var(--u)*1.25);margin:0 0 1vh}
  h1{font-size:calc(var(--u)*3.6);line-height:1.2;margin:0 0 3vh}
  ul,ol{margin:0;padding-left:1.4em}li{margin:0.6vh 0}p{margin:2vh 0 0}b{font-weight:800}`;
