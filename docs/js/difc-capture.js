/* DIFC capture tool — runs as a bookmarklet on https://www.difc.com/business/public-register.
   It reads only what you open: the search-result cards on screen (and the results the page
   itself loads when you search or press "Show more") and the company page you are on. It never
   requests pages or data by itself. Records are kept in this browser (difc.com storage) until you
   download them for the DFSA · DIFC Network Explorer.
   Needs window.DIFCParse (difc-parse.js), which the bookmarklet bundles in front of this file. */
(function () {
  'use strict';
  const P = window.DIFCParse;
  const KEY = 'difc-capture-v1';
  const onRegister = /(^|\.)difc\.com$/.test(location.hostname) && /\/business\/public-register/.test(location.pathname);
  const isDetail = /public-register-details/.test(location.pathname);
  const today = () => new Date().toISOString().slice(0, 10);

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch (e) { return {} } };
  let store = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)) } catch (e) { msg('Browser storage is full — download and clear', true) } };
  const keyOf = r => r.regNo ? '#' + r.regNo : 'n:' + String(r.name || '').toLowerCase();
  function add(recs, quiet) {
    let added = 0, updated = 0;
    for (const r of recs) {
      if (!r) continue; const k = keyOf(r), had = store[k];
      store[k] = P.mergeRecord(had, { ...r, capturedAt: today() });
      if (!had) added++; else if (r.detail && !had.detail) updated++;
    }
    if (added || updated) save();
    render(); if (!quiet || added || updated) msg(added || updated ? `${added ? added + ' new' : ''}${added && updated ? ', ' : ''}${updated ? updated + ' upgraded to full detail' : ''}` : 'Nothing new on this page');
    return added + updated;
  }

  /* ---- reading the page ---- */
  function cardOf(a) { let c = a; for (let i = 0; i < 7 && c.parentElement; i++) { if (/Registered\s*#\s*\d+/.test(c.innerText || '')) return c; c = c.parentElement } return null }
  function scanCards(quiet) {
    const seen = new Set(), recs = [];
    for (const a of document.querySelectorAll('a[href*="public-register-details"]')) {
      const c = cardOf(a); if (!c || seen.has(c)) continue; seen.add(c);
      const r = P.parseCardText(c.innerText, a.href); if (r) recs.push(r);
    }
    return add(recs, quiet);
  }
  function scanDetail() {
    const main = document.querySelector('main') || document.body;
    const r = P.parseDetailText(main.innerText, location.href);
    if (!r) { msg('This page has not finished loading — wait a moment and click Capture again', true); return 0 }
    return add([r]);
  }
  const capture = quiet => isDetail ? scanDetail() : scanCards(quiet);

  /* ---- passive: results the page loads while you search / press Show more ---- */
  function hookFetch() {
    if (window.__difcCaptureHooked) return; window.__difcCaptureHooked = true;
    const orig = window.fetch;
    window.fetch = async function (u) {
      const res = await orig.apply(this, arguments);
      try {
        if (String(u && u.url || u).includes('handleRequest')) res.clone().json().then(j => {
          const list = j && j.Data && j.Data.companyList; if (Array.isArray(list) && list.length) add(list.map(P.fromApiRecord), true);
        }).catch(() => { });
      } catch (e) { }
      return res;
    };
    let t = 0; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => scanCards(true), 900) }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---- downloads ---- */
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }
  const records = () => Object.values(store);

  /* ---- panel (shadow DOM so the site's styles don't leak in) ---- */
  let host = document.getElementById('difc-capture-host'), root, el = {};
  function panel() {
    if (host) { host.style.display = ''; root = host.shadowRoot; bind(); return }
    host = document.createElement('div'); host.id = 'difc-capture-host';
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      .p{font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;background:#fff;color:#111;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.25);padding:12px 14px;width:300px;border:1px solid #e6e6e6}
      h3{margin:0 0 2px;font-size:14px;display:flex;justify-content:space-between;align-items:center}.x{border:0;background:none;font-size:18px;cursor:pointer;color:#777}
      .n{font-size:22px;font-weight:700;color:#b0365f}.s{color:#666;font-size:12px}.m{min-height:18px;font-size:12px;color:#14804a;margin:6px 0}.m.e{color:#b3261e}
      .r{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}button.b{border:1px solid #ddd;background:#f6f6f4;border-radius:8px;padding:6px 10px;cursor:pointer;font:inherit}
      button.pri{background:#b0365f;color:#fff;border-color:#b0365f}button.dz{color:#b3261e;background:#fff}</style>
      <div class="p"><h3>DIFC capture <button class="x" id="x" title="Hide">×</button></h3>
      <div><span class="n" id="n">0</span> entities <span class="s" id="d"></span></div>
      <div class="s" id="hint"></div><div class="m" id="m"></div>
      <div class="r"><button class="b pri" id="cap">Capture this page</button><button class="b" id="json">Download JSON</button><button class="b" id="csv">CSV</button><button class="b dz" id="clr">Clear</button></div></div>`;
    document.body.append(host); bind();
  }
  function bind() {
    for (const id of ['n', 'd', 'hint', 'm', 'cap', 'json', 'csv', 'clr', 'x']) el[id] = root.getElementById(id);
    el.x.onclick = () => { host.style.display = 'none' };
    el.cap.onclick = () => { store = load(); capture(false) };
    el.json.onclick = () => { const r = records(); if (!r.length) return msg('Nothing captured yet', true); download(`difc-records-${today()}.json`, JSON.stringify(P.exportFile(r), null, 1), 'application/json') };
    el.csv.onclick = () => { const r = records(); if (!r.length) return msg('Nothing captured yet', true); download(`difc-records-${today()}.csv`, P.toCSV(r), 'text/csv') };
    el.clr.onclick = () => { if (!records().length) return; if (el.clr.dataset.arm) { store = {}; save(); render(); msg('Cleared'); delete el.clr.dataset.arm; el.clr.textContent = 'Clear' } else { el.clr.dataset.arm = '1'; el.clr.textContent = 'Click again to clear'; setTimeout(() => { delete el.clr.dataset.arm; el.clr.textContent = 'Clear' }, 3000) } };
    el.hint.textContent = !onRegister ? 'Open difc.com/business/public-register, then click the bookmark again.' : isDetail ? 'Company page: directors, shareholders, secretary and former officers are recorded.' : 'Results you search for or load with “Show more” are recorded while this panel is open. Open a company page and click the bookmark there for its officers.';
    render();
  }
  function render() { if (!el.n) return; const r = records(); el.n.textContent = r.length; el.d.textContent = r.length ? `· ${r.filter(x => x.detail).length} with full detail` : '' }
  function msg(t, err) { if (!el.m) return; el.m.textContent = t; el.m.className = 'm' + (err ? ' e' : '') }

  if (!P) { alert('DIFC capture: parser missing — please re-create the bookmark from the explorer.'); return }
  panel();
  if (!onRegister) { msg('Not on the DIFC Public Register', true); return }
  if (!isDetail) hookFetch();
  capture(false);
})();
