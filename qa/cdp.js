/* qa/cdp.js — minimal CDP driver, vendored into the repo so the gates run from a clean clone.
   The three gates in this folder used to `require('./cdp')` a helper that was never committed,
   so every one of them died at module load outside the machine it was written on.
   API: connect() -> { send(method, params), eval(expression), close() }
   Port comes from process.env.CDP_PORT, which each gate sets before requiring this file. */
const fs = require('fs');
const path = require('path');

function chromePath() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'];
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) for (const n of names) {
    const p = path.join(d, n);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch (e) { }
  }
  throw new Error('no chrome found: set CHROME_BIN or put google-chrome on PATH');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function connect(port) {
  const p = Number(port || process.env.CDP_PORT || 9222);
  let target = null;
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${p}/json/list`)).json();
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch (e) { }
    await sleep(200);
  }
  if (!target) throw new Error('cdp: no page target on port ' + p);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); if (m.error) rej(new Error(m.error.message)); else res(m.result); }
  };
  const send = (method, params = {}) => {
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((res, rej) => pending.set(i, { res, rej }));
  };
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails.exception && r.exceptionDetails.exception.description;
      throw new Error('eval: ' + (d || r.exceptionDetails.text));
    }
    return r.result ? r.result.value : undefined;
  };
  await send('Page.enable'); await send('Runtime.enable');
  return { send, eval: evalJs, close: () => { try { ws.close(); } catch (e) { } } };
}

module.exports = { connect, chromePath };
