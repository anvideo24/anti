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
