(() => {
  // Page side of the Safari skill. Sent again with every command; does nothing when it is already there.
  const V = 11;
  if (window.__claude) { if (window.__claude.v === V) return; try { window.__claude.kill(); } catch (e) {} }
  const C = { v: V, stopped: false, jobs: {}, jn: 0, dialogs: [], errors: [], logs: [] };
  try { C.stopped = sessionStorage.getItem('__claude_stop') === '1'; } catch (e) {}

  // ---- refs: a stable short name (e12) per element -------------------------------------------------
  const byId = new Map(), ids = new WeakMap(); let rn = 0;
  const ref = el => { let r = ids.get(el); if (!r) { r = 'e' + (++rn); ids.set(el, r); byId.set(r, new WeakRef(el)); } return r; };
  const get = r => { const w = byId.get(r), el = w && w.deref(); return el && el.isConnected ? el : null; };
  const squash = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  // ---- walking, including open shadow roots and same-origin frames ---------------------------------
  let host = null;
  const kids = el => {
    const out = [];
    if (el.tagName === 'IFRAME') { try { if (el.contentDocument && el.contentDocument.body) out.push(el.contentDocument.body); } catch (e) {} }
    if (el.shadowRoot) out.push(...el.shadowRoot.children);
    out.push(...el.children);
    return out.filter(k => k !== host && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|LINK|META)$/.test(k.tagName));
  };
  const shown = el => { try { return el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : true; } catch (e) { return true; } };
  const all = (root, test, out = [], cap = 20000) => {
    const st = [root]; let n = 0;
    while (st.length && n++ < cap) { const el = st.pop(); if (!shown(el)) continue; if (test(el)) out.push(el); const k = kids(el); for (let i = k.length - 1; i >= 0; i--) st.push(k[i]); }
    return out;
  };
  const ROLES = /^(button|link|menuitem|menuitemradio|menuitemcheckbox|tab|checkbox|radio|switch|option|textbox|searchbox|combobox|slider|spinbutton|treeitem)$/;
  const role = el => {
    const r = (el.getAttribute('role') || '').split(' ')[0]; if (r) return r;
    const t = el.tagName;
    if (t === 'A') return el.hasAttribute('href') ? 'link' : '';
    if (t === 'BUTTON' || t === 'SUMMARY') return 'button';
    if (t === 'SELECT') return 'combobox';
    if (t === 'TEXTAREA') return 'textbox';
    if (t === 'INPUT') return ({ button: 'button', submit: 'button', reset: 'button', image: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', file: 'file', hidden: '' })[el.type] ?? 'textbox';
    if (/^H[1-6]$/.test(t)) return 'heading';
    if (t === 'IMG') return 'img';
    if (t === 'DIALOG') return 'dialog';
    return '';
  };
  const editable = el => el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable);
  const interactive = el => ROLES.test(role(el)) || role(el) === 'file' || editable(el);
  const name = el => {
    const a = el.getAttribute('aria-label'); if (a) return squash(a, 120);
    const by = el.getAttribute('aria-labelledby');
    if (by) { const t = by.split(/\s+/).map(i => { const n = el.getRootNode().getElementById && el.getRootNode().getElementById(i); return n ? n.textContent : ''; }).join(' '); if (t.trim()) return squash(t, 120); }
    if (el.labels && el.labels.length) return squash(el.labels[0].innerText, 120);
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return squash(el.placeholder || el.title || (/button|submit|reset/.test(el.type) ? el.value : '') || el.name, 120);
    if (editable(el)) return squash(el.getAttribute('aria-placeholder') || el.getAttribute('data-placeholder') || '', 120);
    const img = el.querySelector && el.querySelector('img[alt]');
    return squash(el.innerText || el.alt || el.title || (img && img.alt) || '', 120);
  };
  // Fields that Claude must never fill or read back.
  const secret = el => {
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    const s = [el.autocomplete, el.name, el.id, el.getAttribute('aria-label'), el.placeholder].join(' ').toLowerCase();
    return el.type === 'password' || /\bcc-|one-time-code|current-password|new-password|card.?num|\bcvv|\bcvc|security.?code|\bssn\b|passport|\biban\b|routing.?num|account.?num|\botp\b|api.?key|secret/.test(s);
  };
  const local = () => /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost|.*\.test)$/.test(location.hostname);
  const state = el => {
    const o = [];
    for (const k of ['pressed', 'expanded', 'selected', 'checked', 'current']) { const v = el.getAttribute('aria-' + k); if (v && v !== 'false') o.push(v === 'true' ? k : k + '=' + v); }
    if (el.checked) o.push('checked'); if (el.disabled || el.getAttribute('aria-disabled') === 'true') o.push('disabled');
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/button|submit|checkbox|radio|file/.test(el.type)) {
      if (secret(el)) o.push('private field'); else if (el.value) o.push('value="' + squash(el.tagName === 'SELECT' ? el.selectedOptions[0]?.text : el.value, 80) + '"');
    }
    if (editable(el) && el.innerText.trim()) o.push('value="' + squash(el.innerText, 80) + '"');
    return [...new Set(o)];
  };
  const rect = el => {
    let r = el.getBoundingClientRect(), x = r.left, y = r.top, w = el.ownerDocument.defaultView;
    while (w && w !== window && w.frameElement) { const f = w.frameElement.getBoundingClientRect(); x += f.left; y += f.top; w = w.parent; }
    return { x, y, w: r.width, h: r.height };
  };
  const inView = el => { const r = rect(el); return r.w > 0 && r.h > 0 && r.y < innerHeight && r.y + r.h > 0 && r.x < innerWidth && r.x + r.w > 0; };
  const line = el => { const s = state(el); return '[' + ref(el) + '] ' + (editable(el) && !ROLES.test(role(el)) ? 'textbox' : role(el) || el.tagName.toLowerCase()) + ' "' + name(el) + '"' + (s.length ? ' (' + s.join(', ') + ')' : ''); };

  C.read = ({ mode = 'all', filter = '', view = false, max = 20000, root = '' }) => {
    const start = root ? find1(root) : document.body; if (typeof start === 'string') return start;
    C.sweep(); const f = filter.toLowerCase(), out = []; let len = 0, cut = 0;
    const add = s => { if (f && !s.toLowerCase().includes(f)) return; if (len + s.length > max) { cut++; return; } out.push(s); len += s.length + 1; };
    const st = [[start, 0]];
    while (st.length) {
      const [el, d] = st.pop(); if (!shown(el)) continue;
      const pad = f ? '' : '  '.repeat(Math.min(d, 8)); let deeper = d;
      if (interactive(el)) { if (!view || inView(el)) add(pad + line(el)); if (role(el) !== 'link' && !el.querySelector('a,button,input,[role]')) continue; deeper++; }
      else if (mode === 'all') {
        const r = role(el);
        if (r === 'heading') { if (!view || inView(el)) add(pad + '# ' + squash(el.innerText, 200)); if (!el.querySelector('a,button')) continue; }
        else if (/^(dialog|alertdialog|navigation|main|listitem|article|alert)$/.test(r) || el.tagName === 'ARTICLE') { if (!view || inView(el)) add(pad + '<' + (r || 'article') + ' ' + ref(el) + '>'); deeper++; }
        else { const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ').trim(); if (own && (!view || inView(el))) add(pad + squash(own, 400)); }
      }
      const k = kids(el); for (let i = k.length - 1; i >= 0; i--) st.push([k[i], deeper]);
    }
    return out.join('\n') + (cut ? '\n… ' + cut + ' more lines; narrow with a filter, --view or --max' : '') || 'nothing found';
  };

  // One element for a query: ref (e12), css=…, or the visible name. A name that fits several is never guessed.
  const find1 = q => {
    if (/^e\d+$/.test(q)) return get(q) || 'NOT FOUND: ' + q + ' is gone from the page; read again';
    if (q.startsWith('css=')) { const l = all(document.documentElement, e => e.matches(q.slice(4))); return l.length ? l[0] : 'NOT FOUND: ' + q; }
    const lc = q.toLowerCase(), els = all(document.body, interactive), nm = els.map(e => name(e).toLowerCase());
    for (const t of [n => n === lc, n => n.startsWith(lc), n => n.includes(lc)]) {
      const hit = els.filter((e, i) => t(nm[i]));
      if (hit.length === 1) return hit[0];
      if (hit.length > 1) return 'SEVERAL (' + hit.length + ') match "' + q + '"; use the ref:\n' + hit.slice(0, 15).map(line).join('\n');
    }
    return 'NOT FOUND: ' + q;
  };
  C.find = q => { const e = find1(q); return typeof e === 'string' ? e : line(e); };

  // ---- hiding private things in pictures and videos ------------------------------------------------
  // Text is covered with the CSS highlight API, so the page itself is not changed. Pictures and frames are blurred.
  const SHY = /^(home|profile|settings|account|log ?out|log ?in|sign|edit|view|see|more|follow|message|connect|people|members?|users?|network|me|you|all|about|posts?|reply|like|comment|share|show|open)\b/i;
  const PROFILE = /\/(in|people|person|profiles?|users?|members?|u|authors?)\/[^/?#]+|\/@[\w.-]+/i;
  const hideSheet = new CSSStyleSheet(); hideSheet.replaceSync(`
    ::highlight(claude-hide){color:transparent;background-color:#b9b5aa;text-shadow:none}
    img,video,canvas,iframe,embed,object,[style*="background-image"]{filter:blur(14px)!important}
    input:not([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=range]):not(:placeholder-shown),textarea:not(:placeholder-shown){color:transparent!important;-webkit-text-fill-color:transparent!important}`);
  let hide = null, hideT = 0, hideRe = null, hideRoots = [];
  const privateBits = t => {
    const o = [];
    for (const m of t.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+?\d[\d\s().-]{7,}\d/g)) { const d = m[0].replace(/\D/g, '').length; if (m[0].includes('@') || (d >= 9 && d <= 15)) o.push([m.index, m.index + m[0].length]); }
    if (hideRe) for (const m of t.matchAll(hideRe)) o.push([m.index, m.index + m[0].length]);
    return o;
  };
  const redact = t => { if (!hide || !t) return t; for (const [a, b] of privateBits(t).sort((x, y) => y[0] - x[0])) t = t.slice(0, a) + '•••' + t.slice(b); return t; };
  const hideScan = () => {
    hideT = 0; if (!hide) return; const texts = [], links = []; hideRoots = [document];
    const walk = r => { const w = document.createTreeWalker(r, 5); let n; while ((n = w.nextNode())) { if (n.nodeType === 3) { if (n.data.trim()) texts.push(n); } else { if (n.tagName === 'A' && PROFILE.test(n.getAttribute('href') || '')) links.push(n); if (n.shadowRoot) { hideRoots.push(n.shadowRoot); walk(n.shadowRoot); } } } };
    walk(document);
    for (const a of links) { const w = document.createTreeWalker(a, 4); let n; while ((n = w.nextNode())) { const t = n.data.trim(); if (t.length > 1 && t.length < 60 && /\p{L}/u.test(t) && t.split(/\s+/).length < 6 && !SHY.test(t)) { hide.names.add(t); const f = t.split(/\s+/)[0]; if (f.length > 3 && /^\p{Lu}/u.test(f)) hide.names.add(f); } } }
    const l = [...hide.names].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    hideRe = l.length ? new RegExp('(?<![\\p{L}\\p{N}])(?:' + l.join('|') + ')(?![\\p{L}\\p{N}])', 'gu') : null;
    const h = new Highlight(); for (const n of texts) for (const [a, b] of privateBits(n.data)) h.add(new StaticRange({ startContainer: n, startOffset: a, endContainer: n, endOffset: b }));
    CSS.highlights.set('claude-hide', h);
    for (const r of hideRoots) if (!r.adoptedStyleSheets.includes(hideSheet)) r.adoptedStyleSheets = [...r.adoptedStyleSheets, hideSheet];
  };
  const setHide = b => {
    if (!b) { if (hide) { hide = null; CSS.highlights.delete('claude-hide'); for (const r of hideRoots) r.adoptedStyleSheets = r.adoptedStyleSheets.filter(s => s !== hideSheet); } return; }
    if (!window.CSS || !CSS.highlights) return;
    if (!hide) hide = { names: new Set() }; for (const w of b) hide.names.add(w); hideScan();
  };
  C.canHide = () => !!(window.CSS && CSS.highlights);

  // ---- the visible sign that Claude is working -----------------------------------------------------
  // Own shadow root, built without innerHTML or <style>, so strict pages (CSP, Trusted Types) allow it.
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LOGO = 'M12 1.5 L14.7 9.3 L22.5 12 L14.7 14.7 L12 22.5 L9.3 14.7 L1.5 12 L9.3 9.3 Z'; // safari.py puts the Claude icon here when Claude Code is installed
  const css = `
    :host{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;color-scheme:dark;font:500 13px/1.25 -apple-system,system-ui,sans-serif;--c:#d97757}
    *{box-sizing:border-box}.need{--c:#6a9bcc}.halt,.rest{--c:#8f8c84}
    .edge{position:absolute;inset:0;box-shadow:inset 0 0 0 2px var(--c),inset 0 0 30px 2px color-mix(in srgb,var(--c) 48%,transparent);opacity:0;transition:opacity .35s}
    .on .edge{opacity:1}.idle .edge{opacity:.4}
    .sweep{position:absolute;left:0;right:0;top:0;height:120px;background:linear-gradient(transparent,color-mix(in srgb,var(--c) 22%,transparent));opacity:0}
    .dock{position:absolute;left:50%;bottom:18px;width:min(580px,94vw);opacity:0;transform:translate(-50%,16px);transition:opacity .3s,transform .3s;color:#faf9f5}
    .on .dock{opacity:1;transform:translate(-50%,0);pointer-events:auto}
    .bar{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:9px 11px;padding:9px 9px 9px 14px;border-radius:18px;background:#1f1e1d;box-shadow:0 8px 30px rgba(0,0,0,.35),inset 0 0 0 1px #3a3936;overflow:hidden;cursor:grab;touch-action:none}
    .bar:active{cursor:grabbing}
    .logo{width:26px;height:26px;flex:none;fill:var(--c);transition:fill .3s}
    .words{flex:1 1 190px;min-width:0}.head,.step{overflow-wrap:anywhere;text-wrap:pretty}.sub{display:flex;gap:12px;align-items:baseline}.step{flex:1;min-width:0}.meta{flex:none;color:#8f8c84}.btns{display:flex;gap:7px;margin-left:auto}
    .head{font-weight:600;font-size:13.5px}.sub{color:#b8b5ab;font-size:12px;margin-top:2px;font-variant-numeric:tabular-nums}
    button{all:unset;box-sizing:border-box;cursor:pointer;flex:none;height:32px;min-width:32px;padding:0 11px;border-radius:10px;background:#34332f;color:#faf9f5;font-size:12.5px;display:grid;place-items:center}
    button:hover{background:#474640}button.stop:hover{background:#b5472f}button:focus-visible{outline:2px solid #faf9f5;outline-offset:-2px}
    button.more{padding:0;background:none}button.more:hover{background:#34332f}
    .more svg{width:12px;height:12px;stroke:#faf9f5;fill:none;stroke-width:2;transition:transform .2s}.open .more svg{transform:rotate(180deg)}
    .halt button.stop,.halt button.pause{display:none}
    .prog{position:absolute;left:0;bottom:0;height:3px;width:0;background:var(--c);transition:width .35s}
    .list{margin:0 0 8px;padding:6px;border-radius:18px;background:#1f1e1d;box-shadow:0 8px 30px rgba(0,0,0,.35),inset 0 0 0 1px #3a3936;display:none;max-height:44vh;overflow:auto}
    .open .list{display:block}
    .row{display:flex;gap:10px;align-items:baseline;padding:6px 9px;font-size:12.5px;color:#dedbd1}
    .row i{font-style:normal;width:12px;flex:none;color:#8fae7e}.row.bad i{color:#e5806a}.row.now i{color:var(--c)}.row.now{color:#fff}
    .row span{flex:1;min-width:0;overflow-wrap:anywhere}.row b{font-weight:500;color:#8f8c84;font-variant-numeric:tabular-nums}
    .cur{position:absolute;left:0;top:0;opacity:0;transition:transform .34s cubic-bezier(.3,.8,.3,1),opacity .25s;filter:drop-shadow(0 1px 3px rgba(0,0,0,.45))}
    .cur svg{width:24px;height:24px;display:block}.tag{position:absolute;left:19px;top:19px;white-space:nowrap;background:var(--c);color:#1f1e1d;font-size:11.5px;font-weight:650;padding:3px 8px;border-radius:3px 9px 9px 9px}
    .box{position:absolute;border:2px solid var(--c);border-radius:7px;opacity:0;transition:opacity .25s;background:color-mix(in srgb,var(--c) 12%,transparent)}
    .spot{position:absolute;border-radius:10px;opacity:0;transition:opacity .25s;box-shadow:0 0 0 3px var(--c),0 0 0 200vmax rgba(20,19,17,.55)}
    .tip{position:absolute;max-width:min(320px,84vw);padding:13px 14px;border-radius:16px;background:#faf9f5;color:#1f1e1d;font-size:14.5px;line-height:1.4;box-shadow:0 10px 34px rgba(0,0,0,.35);opacity:0;transition:opacity .25s}
    .tip b{display:block;font-size:11.5px;font-weight:650;color:#3f6f9f}.tip button{height:28px;margin-top:10px;background:#e8e6dc;color:#1f1e1d;font-size:12px;width:max-content}.tip button:hover{background:#dcd9cc}
    .hide{visibility:hidden}`;
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (t, c, p, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; if (p) p.append(e); return e; };
  const draw = (p, cls, box, d, at = {}) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', box); if (cls) s.setAttribute('class', cls); const q = document.createElementNS(NS, 'path'); q.setAttribute('d', d); for (const k in at) q.setAttribute(k, at[k]); s.append(q); p.append(s); return s; };
  const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem('__claude_' + k); v === null ? sessionStorage.removeItem('__claude_' + k) : sessionStorage.setItem('__claude_' + k, v); } catch (e) {} };
  let spot, tip, tipN, tipT, skip, wrap, dock, list, head, sub, stepE, meta, prog, logo, cur, tag, box, sweep, pauseB, spin, idleT, goneT, tick, info = {}, mode = '';
  const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const icon = kind => {
    if (spin) spin.cancel(); if (calm) return;
    spin = kind === 'work' ? logo.animate([{ transform: 'rotate(0) scale(1)' }, { transform: 'rotate(180deg) scale(.86)' }, { transform: 'rotate(360deg) scale(1)' }], { duration: 2400, iterations: Infinity, easing: 'ease-in-out' })
      : kind === 'think' ? logo.animate([{ transform: 'scale(1)' }, { transform: 'scale(.8)' }, { transform: 'scale(1)' }], { duration: 1900, iterations: Infinity, easing: 'ease-in-out' }) : null;
  };
  const build = () => {
    host = document.createElement('claude-safari'); const sh = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet(); sheet.replaceSync(css); sh.adoptedStyleSheets = [sheet];
    wrap = mk('div', '', sh); mk('div', 'edge', wrap); sweep = mk('div', 'sweep', wrap); spot = mk('div', 'spot', wrap); tip = mk('div', 'tip', wrap); tipN = mk('b', '', tip); tipT = mk('div', '', tip); skip = mk('button', '', tip, 'Skip this step'); box = mk('div', 'box', wrap);
    cur = mk('div', 'cur', wrap); draw(cur, '', '0 0 22 22', 'M3 2 L3 17 L7.2 13.3 L10 19.4 L12.8 18.1 L10.1 12.2 L15.7 11.8 Z', { fill: '#d97757', stroke: '#fff', 'stroke-width': '1.4' }); tag = mk('div', 'tag', cur);
    dock = mk('div', 'dock', wrap); dock.setAttribute('role', 'region'); dock.setAttribute('aria-label', 'Claude is working in this tab');
    list = mk('div', 'list', dock); const bar = mk('div', 'bar', dock);
    logo = draw(bar, 'logo', '0 0 24 24', LOGO); const w = mk('div', 'words', bar); head = mk('div', 'head', w); sub = mk('div', 'sub', w); stepE = mk('span', 'step', sub); meta = mk('span', 'meta', sub); const btns = mk('div', 'btns', bar);
    const btn = (c, t, label, fn) => { const b = mk('button', c, btns, t); b.setAttribute('aria-label', label); b.title = label; b.addEventListener('click', e => { if (e.isTrusted) fn(b); }); return b; };
    const more = btn('more', '', 'Show the steps', b => { const o = dock.classList.toggle('open'); b.setAttribute('aria-expanded', o); store('open', o ? '1' : null); rows(); }); draw(more, '', '0 0 12 12', 'M2 8 L6 4 L10 8');
    pauseB = btn('pause', 'Pause', 'Pause Claude', () => { C.paused = !C.paused; store('pause', C.paused ? '1' : null); paint(); });
    btn('stop', 'Stop', 'Stop Claude in this tab', () => { C.stopped = true; store('stop', '1'); paint(); });
    prog = mk('div', 'prog', bar); if (store('open')) dock.classList.add('open');
    let dx = 0, dy = 0, from = null; const move = () => { dock.style.translate = dx + 'px ' + dy + 'px'; };
    const p = (store('pos') || '').split(',').map(Number); if (p.length === 2 && p.every(Number.isFinite)) { [dx, dy] = p; move(); }
    bar.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; from = [e.clientX - dx, e.clientY - dy]; bar.setPointerCapture(e.pointerId); });
    bar.addEventListener('pointermove', e => { if (!from) return; const mx = (innerWidth - dock.offsetWidth) / 2; dx = Math.max(-mx, Math.min(mx, e.clientX - from[0])); dy = Math.max(-(innerHeight - bar.offsetHeight - 30), Math.min(8, e.clientY - from[1])); move(); });
    bar.addEventListener('pointerup', () => { from = null; store('pos', dx + ',' + dy); });
    document.documentElement.append(host);
  };
  const rows = () => {
    if (!dock.classList.contains('open')) return; const st = info.steps || [];
    list.replaceChildren(...st.map((s, i) => { const now = i === st.length - 1 && mode === 'work', r = mk('div', 'row' + (s[1] === 'x' ? ' bad' : now ? ' now' : '')); mk('i', '', r, s[1] === 'x' ? '✕' : now ? '●' : '✓'); mk('span', '', r, redact(s[0])); if (s[2] >= .1) mk('b', '', r, s[2].toFixed(1) + ' s'); return r; }));
    if (!st.length) mk('div', 'row', list, 'No steps yet'); list.scrollTop = list.scrollHeight;
  };
  const words = () => {
    const last = (info.steps || []).slice(-1)[0], t = info.started ? clock(Date.now() / 1000 - info.started) : '';
    const step = info.note && /work|think/.test(mode) ? info.note : mode === 'work' ? (last ? last[0] : 'Working') : mode === 'think' ? 'Thinking about the next step' : mode === 'pause' ? 'Paused until you press Resume' : mode === 'stop' ? 'Stopped. Tell me in the chat to go on' : 'Waiting for you';
    head.textContent = redact(mode === 'need' ? info.need : info.task || 'Claude is working');
    stepE.textContent = redact(step); meta.textContent = [info.total ? info.n + ' of ' + info.total : '', t].filter(Boolean).join('  ·  ');
    prog.style.width = info.total ? Math.round(info.n / info.total * 100) + '%' : '0';
  };
  const paint = () => {
    mode = C.stopped ? 'stop' : C.paused ? 'pause' : info.need ? 'need' : mode === 'think' ? 'think' : 'work';
    wrap.className = 'on' + ({ stop: ' halt', pause: ' rest', need: ' need', think: ' idle' }[mode] || ''); pauseB.textContent = C.paused ? 'Resume' : 'Pause';
    if (mode === 'stop' || mode === 'pause') { cur.style.opacity = 0; box.style.opacity = 0; }
    icon(mode); words(); rows();
  };
  C.touch = o => {
    if (!host || !host.isConnected) build();
    clearTimeout(idleT); clearTimeout(goneT); if (o) { info = o; setHide(o.blur); } if (mode !== 'work') mode = '';
    if (C.stopped || C.paused || info.need || mode !== 'work') paint(); else { words(); rows(); }
    if (!tick) tick = setInterval(() => { if (/work|think/.test(mode)) words(); }, 1000);
    if (info.note) return;
    if (/work/.test(mode)) idleT = setTimeout(() => { if (mode === 'work') { mode = 'think'; cur.style.opacity = 0; box.style.opacity = 0; paint(); } }, 4000);
    if (/work/.test(mode)) goneT = setTimeout(() => { if (mode === 'think') { wrap.className = ''; clearInterval(tick); tick = 0; } }, 180000);
  };
  C.paused = store('pause') === '1';
  C.ui = on => { if (host) wrap.classList.toggle('hide', !on); return 'ok'; };
  C.resume = () => { C.stopped = C.paused = false; store('stop', null); store('pause', null); mode = ''; C.touch({ ...info, need: '' }); return 'resumed'; };
  C.kill = () => { endAsk(); setHide(null); clearTimeout(idleT); clearTimeout(goneT); clearInterval(tick); if (host) host.remove(); host = null; };
  C.bye = () => { C.kill(); for (const k of ['open', 'pos', 'stop', 'pause', 'answer']) store(k, null); mo.disconnect(); Object.assign(window, native); delete window.__claude; return 'ok'; };
  C.sweep = () => { if (!calm && sweep) sweep.animate([{ transform: 'translateY(-120px)', opacity: 1 }, { transform: `translateY(${innerHeight}px)`, opacity: 1 }], { duration: 750, easing: 'ease-in-out' }); };
  const point = (el, what) => {
    const r = rect(el), x = r.x + Math.min(r.w / 2, 260), y = r.y + r.h / 2; tag.textContent = redact(what || 'here');
    // near the right or bottom edge the label goes to the other side of the pointer, so it is never cut
    tag.style.left = x + 26 + tag.offsetWidth > innerWidth ? -tag.offsetWidth - 2 + 'px' : ''; tag.style.top = y + 26 + tag.offsetHeight > innerHeight ? -tag.offsetHeight - 2 + 'px' : '';
    cur.style.opacity = 1; cur.style.transform = `translate(${x - 3}px,${y - 2}px)`;
    Object.assign(box.style, { left: r.x - 4 + 'px', top: r.y - 4 + 'px', width: r.w + 8 + 'px', height: r.h + 8 + 'px', opacity: 1 });
    return { x, y };
  };

  // ---- acting --------------------------------------------------------------------------------------
  C.aim = (q, force, what) => {
    const el = find1(q); if (typeof el === 'string') return el;
    if (!inView(el) || rect(el).y < 70 || rect(el).y + rect(el).h > innerHeight - 70) el.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return 'DISABLED: ' + line(el);
    point(el, what);
    if (!force) {
      const r = el.getBoundingClientRect(), root = el.getRootNode(), top = root.elementFromPoint && root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (top && top !== host && !el.contains(top) && !top.contains(el) && !(el.labels && [...el.labels].some(l => l.contains(top)))) return 'COVERED: ' + line(el) + ' is behind <' + top.tagName.toLowerCase() + '> "' + squash(top.innerText, 60) + '". Close that first, or use --force';
    }
    return 'OK ' + ref(el) + ' ' + line(el);
  };
  C.hit = r => {
    const el = get(r); if (!el) return 'NOT FOUND: ' + r + ' disappeared before the click';
    const b = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, view: el.ownerDocument.defaultView, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...o, pointerId: 1, isPrimary: true, buttons: 1 })); el.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
    if (el.focus) el.focus({ preventScroll: true });
    el.dispatchEvent(new PointerEvent('pointerup', { ...o, pointerId: 1, isPrimary: true })); el.dispatchEvent(new MouseEvent('mouseup', o));
    if (!calm) box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420 }); box.style.opacity = 0;
    const said = line(el); el.click(); return 'clicked ' + said;
  };
  C.fill = (r, text, keep) => {
    const el = get(r); if (!el) return 'NOT FOUND: ' + r;
    if (secret(el) && !local()) return 'REFUSED: this looks like a password, card, ID or key field. The person fills it in.';
    el.focus({ preventScroll: true });
    if (el.tagName === 'SELECT') { const o = [...el.options].find(o => o.text.trim() === text || o.value === text); if (!o) return 'NO SUCH OPTION. Options: ' + [...el.options].map(o => o.text.trim()).join(' | ').slice(0, 600); el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'chose ' + o.text.trim(); }
    if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) {
      const w = el.ownerDocument.defaultView, P = el.tagName === 'INPUT' ? w.HTMLInputElement : w.HTMLTextAreaElement, v = (keep ? el.value : '') + text;
      Object.getOwnPropertyDescriptor(P.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new w.InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })); el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value === v ? 'filled ' + line(el) : 'CHECK: the field now holds "' + squash(el.value, 200) + '"';
    }
    if (el.isContentEditable) {
      const d = el.ownerDocument, g = d.defaultView.getSelection(), a = d.createRange(); a.selectNodeContents(el); if (keep) a.collapse(false); g.removeAllRanges(); g.addRange(a);
      if (!keep && el.innerText.trim()) d.execCommand('delete');
      text.split('\n').forEach((l, i) => { if (i) d.execCommand('insertParagraph'); if (l) d.execCommand('insertText', false, l); });
      const now = squash(el.innerText, 1e6), miss = text.split('\n').map(l => squash(l, 1e6)).filter(l => l && !now.includes(l));
      return miss.length ? 'INCOMPLETE: ' + miss.length + ' line(s) missing, first: "' + squash(miss[0], 80) + '"' : 'filled ' + line(el);
    }
    return 'NOT A FIELD: ' + line(el);
  };
  C.press = (r, key) => {
    const el = r ? get(r) : document.activeElement; if (!el) return 'NOT FOUND: ' + r;
    const code = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, ' ': 32 }[key] || key.toUpperCase().charCodeAt(0);
    const o = { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true };
    const go = el.dispatchEvent(new KeyboardEvent('keydown', o)); if (key.length === 1 || key === 'Enter') el.dispatchEvent(new KeyboardEvent('keypress', o)); el.dispatchEvent(new KeyboardEvent('keyup', o));
    if (go && key === 'Enter' && el.form && el.tagName === 'INPUT') { el.form.requestSubmit(); return 'pressed Enter, form submitted'; }
    return 'pressed ' + key;
  };
  const scroller = el => { let p = el; while (p && p !== document.documentElement) { if (p.scrollHeight > p.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p; p = p.parentElement || (p.getRootNode().host); } return document.scrollingElement; };
  C.scroll = (dir, q) => {
    let el = q ? find1(q) : document.elementFromPoint(innerWidth / 2, innerHeight / 2) || document.body; if (typeof el === 'string') return el;
    const s = scroller(el), a = s.scrollTop, h = s.clientHeight * .85;
    if (dir === 'to') { el.scrollIntoView({ block: 'center', behavior: 'instant' }); return 'in view: ' + line(el); }
    s.scrollTo({ top: dir === 'top' ? 0 : dir === 'bottom' ? s.scrollHeight : a + (dir === 'up' ? -h : h), behavior: 'instant' });
    return 'scrolled ' + Math.round(s.scrollTop - a) + 'px, now at ' + Math.round(s.scrollTop) + ' of ' + (s.scrollHeight - s.clientHeight);
  };

  // ---- asking the person: "press this one" and "which one do you mean?" ----------------------------
  let ask = null;
  const endAsk = v => { if (!ask) return; const a = ask; ask = null; for (const [t, f] of a.on) window.removeEventListener(t, f, true); cancelAnimationFrame(a.raf); spot.style.opacity = tip.style.opacity = box.style.opacity = cur.style.opacity = 0; tip.style.pointerEvents = 'none'; if (v) store('answer', v); };
  const listen = o => { ask.on = Object.entries(o); for (const [t, f] of ask.on) window.addEventListener(t, f, true); };
  C.answer = () => { const v = store('answer'); if (v) { store('answer', null); return 'DONE ' + v; } return ask ? 'WAIT' : 'GONE'; };
  C.quit = () => { endAsk(); store('answer', null); return 'ok'; };
  C.show = (q, text, label) => {
    const el = find1(q); if (typeof el === 'string') return el; endAsk(); store('answer', null); cur.style.opacity = box.style.opacity = 0;
    if (!inView(el) || rect(el).y < 70 || rect(el).y + rect(el).h > innerHeight - 130) el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const typed = (/^(INPUT|TEXTAREA)$/.test(el.tagName) && !/button|submit|reset|checkbox|radio|file|image/.test(el.type)) || el.tagName === 'SELECT', rich = editable(el), said = line(el).replace(/ \(value=.*$/, '');
    tipN.textContent = label || ''; tipT.textContent = redact(text); skip.onclick = e => { if (e.isTrusted) endAsk('skipped ' + said); };
    ask = { on: [], raf: 0 }; const has = e => e.isTrusted && e.composedPath().includes(el);
    listen({ click: e => { if (has(e) && !typed && !rich) endAsk('the person pressed ' + said); }, change: e => { if (has(e)) endAsk('the person filled ' + said); }, focusout: e => { if (rich && has(e) && el.innerText.trim()) endAsk('the person wrote in ' + said); } });
    const place = () => {
      if (!ask) return; const r = rect(el), p = 7; Object.assign(spot.style, { left: r.x - p + 'px', top: r.y - p + 'px', width: r.w + 2 * p + 'px', height: r.h + 2 * p + 'px', opacity: 1 });
      const w = tip.offsetWidth, h = tip.offsetHeight, below = r.y + r.h + 18 + h < innerHeight - 110;
      Object.assign(tip.style, { left: Math.max(12, Math.min(innerWidth - w - 12, r.x + r.w / 2 - w / 2)) + 'px', top: Math.max(12, below ? r.y + r.h + 18 : r.y - h - 18) + 'px', opacity: 1, pointerEvents: 'auto' });
    };
    const loop = () => { place(); if (ask) ask.raf = requestAnimationFrame(loop); }; place(); loop(); return 'OK ' + said;
  };
  C.pick = () => {
    endAsk(); store('answer', null); ask = { on: [], raf: 0 }; let last = null;
    const at = e => { const p = e.composedPath(); if (p.includes(host)) return null; const els = p.filter(x => x.nodeType === 1); return els.find(x => interactive(x)) || els[0]; };
    const eat = e => { if (e.isTrusted && !e.composedPath().includes(host)) { e.preventDefault(); e.stopImmediatePropagation(); } };
    listen({
      pointermove: e => { const el = at(e); if (el && el !== last) { last = el; point(el, squash(redact(name(el)), 40) || role(el) || el.tagName.toLowerCase()); } },
      pointerdown: eat, mousedown: eat, pointerup: eat, mouseup: eat, touchstart: eat,
      click: e => { const el = at(e); if (!el || !e.isTrusted) return; eat(e); const near = el.closest('li,article,tr,[role=listitem],[role=row],section,form') || el.parentElement || el; endAsk(line(el) + '\nin: ' + (secret(el) ? '' : squash(near.innerText, 400))); },
      keydown: e => { if (e.key === 'Escape' && e.isTrusted) { eat(e); endAsk('nothing: the person pressed Escape'); } }
    });
    return 'OK';
  };

  // ---- tables and lists as rows ----------------------------------------------------------------------
  const cell = s => String(s || '').replace(/\s+/g, ' ').trim();
  const grid = start => {
    const ok = e => e.tagName === 'TABLE' || /^(table|grid|treegrid)$/.test(role(e)), rowsOf = t => all(t, e => e.tagName === 'TR' || role(e) === 'row').map(r => all(r, e => /^(TD|TH)$/.test(e.tagName) || /^(cell|gridcell|columnheader|rowheader)$/.test(role(e)))).filter(r => r.length);
    const t = (ok(start) ? [start] : all(start, ok)).map(rowsOf).filter(r => r.length > 1 && Math.max(...r.map(c => c.length)) > 1).sort((a, b) => b.length * b[0].length - a.length * a[0].length)[0];
    if (t) { const heads = t[0].every(c => c.tagName === 'TH' || role(c) === 'columnheader'), h = t[0].map((c, i) => (heads && cell(c.innerText)) || 'Column ' + (i + 1)); return { kind: 'table', items: t.slice(heads ? 1 : 0).map(r => r.map((c, i) => [h[i] || 'Column ' + (i + 1), cell(c.innerText)])) }; }
    // A list: the parent whose children look alike and say the most.
    let best = null, top = 0;
    for (const p of [start, ...all(start, e => e.childElementCount > 2)]) {
      const by = {}; for (const k of kids(p)) if (shown(k)) (by[k.tagName + '|' + (k.getAttribute('role') || '')] ||= []).push(k);
      for (const g of Object.values(by)) { const f = g.filter(k => cell(k.innerText).length > 3); if (f.length < 3) continue; const s = Math.min(f.length, 80) * Math.min(300, f.reduce((n, k) => n + k.innerText.length, 0) / f.length) * (p.closest('nav,header,footer,aside') ? .2 : 1); if (s > top) { top = s; best = f; } }
    }
    if (!best) return { kind: 'none', items: [] };
    return { kind: 'list', items: best.map(it => {
      const o = new Map(), w = document.createTreeWalker(it, 4); let n;
      while ((n = w.nextNode())) {
        const v = cell(n.data), e = n.parentElement; if (!v || v === '•' || !e || !shown(e) || /^(SCRIPT|STYLE)$/.test(e.tagName)) continue;
        let path = '', x = e; while (x && x !== it) { path = x.tagName + '.' + (x.classList[0] || '') + '>' + path; x = x.parentElement; }
        const c = [...e.classList].find(k => /^[a-z]{3,16}$/i.test(k)), kind = e.closest('h1,h2,h3,h4,h5,h6') ? 'Title' : e.closest('time') ? 'Date' : c ? c[0].toUpperCase() + c.slice(1) : '', key = kind + '\u0001' + path;
        o.set(key, o.has(key) ? o.get(key) + ' ' + v : v);
      }
      const a = it.matches('a[href]') ? it : it.querySelector('a[href]'); if (a && /^https?:/.test(a.href)) o.set('Link\u0001a', a.href); return [...o];
    }) };
  };
  C.table = async (q, more) => {
    const seen = new Set(), items = []; let kind = 'none';
    for (let i = 0; i <= more; i++) {
      const start = q ? find1(q) : document.body; if (typeof start === 'string') return start;
      const g = grid(start); if (g.items.length) kind = g.kind; for (const r of g.items) { const k = JSON.stringify(r); if (!seen.has(k)) { seen.add(k); items.push(r); } }
      if (i < more) { const s = scroller(document.elementFromPoint(innerWidth / 2, innerHeight / 2) || document.body), h = s.scrollHeight; s.scrollTo({ top: h, behavior: 'instant' }); await new Promise(r => setTimeout(r, 1500)); if (s.scrollHeight === h && kind === 'table') break; }
    }
    return JSON.stringify({ kind, items });
  };
  C.words = q => { const e = q ? find1(q) : document.body; return typeof e === 'string' ? e : e.innerText; };

  // ---- waiting -------------------------------------------------------------------------------------
  let lastMut = performance.now(); const mo = new MutationObserver(l => { if (l.some(m => m.target !== host)) lastMut = performance.now(); if (hide && !hideT) hideT = setTimeout(hideScan, 150); }); mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  C.check = (kind, arg) => {
    if (kind === 'idle') return document.readyState === 'complete' && performance.now() - lastMut > 700;
    if (kind === 'text') return document.body.innerText.toLowerCase().includes(arg.toLowerCase());
    if (kind === 'gone') return !document.body.innerText.toLowerCase().includes(arg.toLowerCase());
    if (kind === 'css') return !!document.querySelector(arg);
    if (kind === 'url') return location.href.includes(arg);
    return document.readyState !== 'loading';
  };
  C.start = fn => { const id = ++C.jn, j = C.jobs[id] = { done: false }; Promise.resolve().then(fn).then(v => { j.val = v === undefined ? '(no value)' : typeof v === 'string' ? v : JSON.stringify(v, null, 1); j.done = true; }, e => { j.val = 'ERROR: ' + (e && e.message || e); j.done = true; }); return String(id); };
  C.poll = id => { const j = C.jobs[id]; if (!j) return 'LOST'; if (!j.done) return 'WAIT'; delete C.jobs[id]; return 'DONE' + j.val; };

  // ---- what the page says --------------------------------------------------------------------------
  // A native dialog would freeze every later command, so it is noted and answered with "cancel".
  const native = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
  window.alert = m => { C.dialogs.push('alert: ' + m); };
  window.confirm = m => { C.dialogs.push('confirm (answered Cancel): ' + m); return false; };
  window.prompt = m => { C.dialogs.push('prompt (answered Cancel): ' + m); return null; };
  window.addEventListener('error', e => { C.errors.push(squash(e.message, 200)); if (C.errors.length > 50) C.errors.shift(); });
  C.logsOn = () => { if (C.logging) return 'already recording'; C.logging = true; for (const k of ['log', 'info', 'warn', 'error']) { const o = console[k]; console[k] = (...a) => { C.logs.push(k + ': ' + squash(a.map(x => { try { return typeof x === 'string' ? x : JSON.stringify(x); } catch (e) { return String(x); } }).join(' '), 400)); if (C.logs.length > 300) C.logs.shift(); o.apply(console, a); }; } return 'recording the console from now on'; };
  C.said = () => { const d = C.dialogs.splice(0); return d.length ? '\n! ' + d.join('\n! ') : ''; };
  window.__claude = C;
})();
