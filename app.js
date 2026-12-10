/* Prompter · Teleprompter-Web-App für phildienberg.de
   Kamera (getUserMedia), Teleprompter, Aufnahme (MediaRecorder), Looks (WebGL), Frontlicht, Taschenlampe.
   Alles läuft lokal im Browser. Texte: localStorage, Aufnahmen: IndexedDB. */
'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------------- Icons ---------------- */
  const ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    paste: '<rect x="6" y="4" width="12" height="17" rx="2.5"/><path d="M9 4.5V3.5h6v1M9 11h6M9 15h4"/>',
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    camera: '<rect x="3" y="6.5" width="13" height="11" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    bolt: '<path d="M13 2.5L5 13.5h6l-1 8 8-11h-6z"/>',
    flip: '<path d="M4 9a8 8 0 0 1 14-3.5L20 8M20 4v4h-4M20 15a8 8 0 0 1-14 3.5L4 16M4 20v-4h4"/>',
    text: '<path d="M4 7V5h11v2M9.5 5v14M7.5 19h4M14 12v-1.5h6V12M17 10.5V19M15.8 19h2.4"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
    rewind: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4v4.5h4.5"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
    download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
  };
  const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const paintIcons = (root = document) => $$('[data-icon]', root).forEach(el => { if (!el.firstChild) el.innerHTML = svg(ICONS[el.dataset.icon] || ''); });

  /* ---------------- Speicher ---------------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Speicher voll'); } }
  };

  const DEFAULTS = {
    wpm: 130, fontSize: 34, boxTop: 0.085, boxLeft: 0.5, boxHeight: 0.3, boxWidth: 0.92, bgOpacity: 0.55,
    mirror: false, autoScroll: true, countdown: 3,
    facing: 'user', res: '1080', fps: 30, grid: 'off', mic: 'raw',
    look: 'natural', exposure: 0, ring: 'off', ringColor: 'warm', torch: 'off'
  };
  const S = Object.assign({}, DEFAULTS, store.get('tp.settings', {}));
  const saveSettings = () => store.set('tp.settings', S);

  let texts = store.get('tp.texts', null);
  let deleted = store.get('tp.deleted', []);
  const saveTexts = () => store.set('tp.texts', texts);
  let saveTimer = 0;
  const saveTextsSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveTexts, 400); };
  const getText = id => texts.find(t => t.id === id);

  if (!texts) {
    const now = Date.now();
    texts = [{
      id: uid(), title: 'Willkommen im Prompter', source: 'local', created: now, updated: now,
      body: 'Hallo und schön, dass du da bist.\n\nDas hier ist dein eigener Teleprompter. Tippe auf das Textfeld, dann läuft der Text. Noch einmal tippen hält ihn an.\n\nMit dem Finger wischst du im Text vor und zurück. Unten am Feld sitzt ein Griff. Damit schiebst du das Feld dorthin, wo es für dich am besten passt, am besten direkt unter die Kamera.\n\n[kurze Pause]\n\nTempo und Schriftgröße stellst du links neben der Aufnahmetaste ein. Rechts daneben findest du die Looks und das Frontlicht.\n\nViel Spaß beim Aufnehmen.'
    }];
    saveTexts();
  }

  /* IndexedDB für Aufnahmen */
  const DB = {
    p: null,
    open() {
      return this.p || (this.p = new Promise((res, rej) => {
        const r = indexedDB.open('prompter', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('takes', { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      }));
    },
    async run(mode, fn) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx = db.transaction('takes', mode);
        const req = fn(tx.objectStore('takes'));
        tx.oncomplete = () => res(req ? req.result : undefined);
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error);
      });
    },
    put(x) { return this.run('readwrite', s => s.put(x)); },
    all() { return this.run('readonly', s => s.getAll()); },
    del(id) { return this.run('readwrite', s => s.delete(id)); }
  };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* ---------------- Helfer ---------------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const words = s => (s || '').replace(/\[[^\]]*\]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  const fmtDur = sec => { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
  const fmtDate = ts => { const d = new Date(ts); return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
  const isoDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const slug = s => (s || 'teleprompter').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/_\d{4}-\d{2}-\d{2}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'teleprompter';
  const cleanText = s => (s || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const fmtMB = b => (b / 1048576).toFixed(b > 104857600 ? 0 : 1).replace('.', ',') + ' MB';

  /* Titel aus Text ableiten. Notizen aus Apple Notizen beginnen mit „Titel_JJJJ-MM-TT“. */
  function splitTitle(raw) {
    const txt = cleanText(raw);
    const lines = txt.split('\n');
    const first = (lines[0] || '').replace(/^#+\s*/, '').trim();
    if (/^[\wÄÖÜäöüß\- ]+_\d{4}-\d{2}-\d{2}$/.test(first) || (/^#/.test(lines[0] || '') && first.length < 80)) {
      return { title: first, body: cleanText(lines.slice(1).join('\n')) };
    }
    const w = first.split(/\s+/);
    const title = first.length <= 48 && w.length <= 7 ? first : w.slice(0, 5).join(' ') + ' …';
    return { title, body: txt };
  }

  let toastT = 0;
  function toast(msg, ms = 2600, actionLabel, onAction) {
    const el = $('#toast');
    el.innerHTML = '';
    const s = document.createElement('span'); s.textContent = msg; el.appendChild(s);
    el.classList.toggle('has-action', !!actionLabel);
    if (actionLabel) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = actionLabel;
      b.addEventListener('click', () => { el.classList.remove('show'); clearTimeout(toastT); onAction(); });
      el.appendChild(b);
    }
    el.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms);
  }

  /* Nach links wischen zum Löschen, wie in Mail. Kurz wischen: Löschen-Knopf, weit wischen: sofort löschen. */
  let closeOpenSwipe = null;
  function makeSwipe(card, onDelete) {
    const wrap = document.createElement('div'); wrap.className = 'swipe';
    const del = document.createElement('button'); del.type = 'button'; del.className = 'swipe-del';
    del.innerHTML = '<span data-icon="trash"></span>Löschen';
    wrap.append(del, card);
    let g = null, x = 0;
    const set = (v, anim) => {
      x = v;
      card.style.transition = anim ? 'transform .26s cubic-bezier(.2,.7,.2,1)' : 'none';
      card.style.transform = v ? `translate3d(${v}px,0,0)` : '';
      del.style.opacity = v < -4 ? '1' : '0';
      if (v < 0) card.dataset.block = '1';
    };
    const close = () => { set(0, true); setTimeout(() => { if (x === 0) delete card.dataset.block; }, 60); if (closeOpenSwipe === close) closeOpenSwipe = null; };
    card._closeSwipe = close;
    const remove = () => {
      set(-wrap.clientWidth - 20, true);
      wrap.style.transition = 'height .24s cubic-bezier(.2,.7,.2,1) .16s, opacity .2s .16s';
      wrap.style.height = wrap.offsetHeight + 'px';
      requestAnimationFrame(() => { wrap.style.height = '0px'; wrap.style.opacity = '0'; });
      setTimeout(onDelete, 420);
    };
    card.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (closeOpenSwipe && closeOpenSwipe !== close) closeOpenSwipe();
      g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, start: x, mode: null };
    });
    card.addEventListener('pointermove', e => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.mode) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) { g.mode = 'h'; try { card.setPointerCapture(e.pointerId); } catch { /* */ } }
        else if (Math.abs(dy) > 8) g.mode = 'v';
      }
      if (g.mode === 'h') {
        let v = Math.min(0, g.start + dx);
        if (v > -8 && dx > 0) v = Math.min(0, v);
        set(Math.max(v, -wrap.clientWidth), false);
      }
    });
    const end = e => {
      if (!g || e.pointerId !== g.id) return;
      const wasH = g.mode === 'h'; g = null;
      if (!wasH) return;
      card.dataset.block = '1';
      const w = wrap.clientWidth;
      if (x < -w * 0.5) remove();
      else if (x < -48) { set(-104, true); closeOpenSwipe = close; }
      else close();
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
    del.addEventListener('click', remove);
    return wrap;
  }
  /* Klick auf eine Karte nur auswerten, wenn sie nicht gerade gewischt wurde */
  const swipeBlocked = el => { if (!el.dataset.block) return false; if (el._closeSwipe) el._closeSwipe(); return true; };

  function deleteText(t) {
    const idx = texts.indexOf(t);
    if (idx < 0) return;
    texts.splice(idx, 1);
    if (t.source === 'claude' && !deleted.includes(t.id)) { deleted.push(t.id); store.set('tp.deleted', deleted); }
    saveTexts(); renderLibrary();
    toast('Text gelöscht', 6000, 'Rückgängig', () => {
      texts.splice(Math.min(idx, texts.length), 0, t);
      deleted = deleted.filter(d => d !== t.id); store.set('tp.deleted', deleted);
      saveTexts(); renderLibrary();
    });
  }
  async function deleteTake(k) {
    try { await DB.del(k.id); } catch { /* */ }
    renderTakes();
    toast(k.saved ? 'Aufnahme gelöscht' : 'Aufnahme gelöscht, war nicht gesichert', 7000, 'Rückgängig', async () => {
      try { await DB.put(k); } catch { /* */ }
      renderTakes();
    });
  }

  /* ---------------- Ansichten ---------------- */
  let current = 'library';
  function show(id) {
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + id));
    current = id;
    const dark = id === 'studio' || id === 'review';
    $('meta[name="theme-color"]').setAttribute('content', dark ? '#131313' : '#FAFAF9');
    document.body.style.background = dark ? '#131313' : '#FAFAF9';
  }

  /* ---------------- Bibliothek ---------------- */
  function renderLibrary() {
    const list = $('#text-list');
    list.innerHTML = '';
    const sorted = [...texts].sort((a, b) => b.updated - a.updated);
    if (!sorted.length) list.innerHTML = '<div class="empty">Noch keine Texte. Leg einen neuen an oder füge einen ein.</div>';
    for (const t of sorted) {
      const w = words(t.body);
      const el = document.createElement('div');
      el.className = 'card'; el.setAttribute('role', 'button'); el.tabIndex = 0;
      el.innerHTML = `<div class="card-main"><div class="card-title"></div><div class="card-sub"></div><div class="card-prev"></div></div>
        <button class="card-go" type="button" aria-label="Aufnehmen"><span data-icon="camera"></span></button>`;
      $('.card-title', el).textContent = t.title || 'Ohne Titel';
      $('.card-sub', el).innerHTML = (t.source === 'claude' ? '<span class="badge">Claude</span>' : '') +
        `<span>${w} Wörter · ca. ${fmtDur(w / S.wpm * 60)} · ${fmtDate(t.updated)}</span>`;
      $('.card-prev', el).textContent = (t.body || '').replace(/\s+/g, ' ').slice(0, 160);
      el.addEventListener('click', e => {
        if (swipeBlocked(el)) return;
        if (e.target.closest('.card-go')) openStudio(t.id, 'library');
        else openEditor(t.id);
      });
      list.appendChild(makeSwipe(el, () => deleteText(t)));
    }
    paintIcons(list);
    renderTakes();
  }

  let takeURLs = [];
  async function renderTakes() {
    const list = $('#take-list');
    let takes = [];
    try { takes = await DB.all(); } catch { /* ohne IndexedDB */ }
    takes.sort((a, b) => b.created - a.created);
    takeURLs.forEach(u => URL.revokeObjectURL(u)); takeURLs = [];
    $('#take-count').textContent = takes.length ? String(takes.length) : '';
    list.innerHTML = takes.length ? '' : '<div class="empty">Noch keine Aufnahmen.</div>';
    for (const k of takes) {
      const el = document.createElement('div');
      el.className = 'card take'; el.setAttribute('role', 'button');
      el.innerHTML = `<div class="take-thumb"></div><div class="card-main"><div class="card-title"></div><div class="card-sub"></div></div>
        <div class="take-actions"><button class="mini clay" data-a="save" type="button" aria-label="In Fotos sichern"><span data-icon="download"></span></button></div>`;
      if (k.thumb) $('.take-thumb', el).style.backgroundImage = `url(${k.thumb})`;
      $('.card-title', el).textContent = k.title;
      const when = new Date(k.created).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      $('.card-sub', el).innerHTML = (k.saved ? '<span class="badge">Gesichert</span>' : '') +
        `<span>Take ${k.n || 1} · ${when}</span><span>${fmtDur(k.duration)} · ${takeFormat(k)} · ${fmtMB(k.size)}</span>`;
      el.addEventListener('click', async e => {
        if (swipeBlocked(el)) return;
        const a = e.target.closest('[data-a]');
        if (a && a.dataset.a === 'save') { e.stopPropagation(); await shareTake(k); renderTakes(); return; }
        openReview(k, 'library');
      });
      list.appendChild(makeSwipe(el, () => deleteTake(k)));
    }
    paintIcons(list);
  }
  const takeFormat = k => {
    const short = Math.min(k.w || 0, k.h || 0);
    const label = short >= 2000 ? '4K' : short >= 1400 ? '2K' : short >= 1000 ? 'HD' : short ? short + 'p' : '';
    return `${label} ${k.fps ? Math.round(k.fps) + ' fps' : ''}`.trim();
  };

  function addText(title, body, source) {
    const now = Date.now();
    const t = { id: uid(), title, body, created: now, updated: now, source };
    texts.push(t); saveTexts();
    return t;
  }

  $('#btn-new').addEventListener('click', () => { const t = addText('', '', 'local'); openEditor(t.id, true); });
  $('#btn-paste').addEventListener('click', async () => {
    let raw = '';
    try { raw = await navigator.clipboard.readText(); } catch { /* keine Freigabe */ }
    if (!raw || !raw.trim()) {
      const t = addText('', '', 'paste'); openEditor(t.id, true);
      toast('Ins Textfeld tippen, lang drücken, „Einfügen“');
      return;
    }
    const { title, body } = splitTitle(raw);
    const t = addText(title, body, 'paste');
    openEditor(t.id);
    toast('Text eingefügt');
  });
  $('#btn-import').addEventListener('click', () => $('#file-import').click());
  $('#file-import').addEventListener('change', async e => {
    const files = [...e.target.files];
    let n = 0;
    for (const f of files) {
      try {
        const raw = await f.text();
        const name = f.name.replace(/\.(txt|md|markdown)$/i, '');
        const sp = splitTitle(raw);
        const body = sp.title === name ? sp.body : cleanText(raw);
        addText(name, body, 'datei'); n++;
      } catch { /* Datei nicht lesbar */ }
    }
    e.target.value = '';
    renderLibrary();
    toast(n === 1 ? '1 Text importiert' : `${n} Texte importiert`);
  });

  /* Abgleich mit den Texten, die Claude ablegt (texte/texte.json neben der App).
     Die Datei ist mit AES-GCM verschlüsselt, der Schlüssel liegt nur auf Phils Mac und in der App. */
  let syncing = false, needKey = false;
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const normKey = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  async function decryptPayload(d, key) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(normKey(key)), 'PBKDF2', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(d.salt), iterations: d.iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(d.iv) }, k, b64(d.data));
    return JSON.parse(new TextDecoder().decode(pt));
  }
  function askKey() {
    const k = prompt('Schlüssel für die Claude-Texte eingeben (steht in deiner Notiz „Prompter Schlüssel“):', '');
    if (k && normKey(k)) { store.set('tp.key', normKey(k)); syncRemote(true); }
  }
  async function syncRemote(manual) {
    if (syncing) return; syncing = true;
    const line = $('#sync-line');
    try {
      const r = await fetch('texte/texte.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      let data = await r.json();
      if (data && data.data && data.iv) {
        const key = store.get('tp.key', '');
        if (!key) { needKey = true; line.innerHTML = '<b>Claude-Texte verbinden</b> · tippen und Schlüssel eingeben'; line.hidden = false; return; }
        try { data = await decryptPayload(data, key); needKey = false; }
        catch { needKey = true; line.innerHTML = '<b>Schlüssel passt nicht</b> · tippen zum neu Eingeben'; line.hidden = false; return; }
      }
      let added = 0, changed = 0;
      for (const x of (data.texte || [])) {
        if (!x || !x.id || !x.text) continue;
        const id = 'claude:' + x.id;
        if (deleted.includes(id)) continue;
        const upd = Date.parse(x.aktualisiert || x.datum) || 0;
        const ex = getText(id);
        if (!ex) {
          texts.push({ id, title: x.titel || x.id, body: cleanText(x.text), created: upd || Date.now(), updated: upd || Date.now(), source: 'claude', remote: upd });
          added++;
        } else if (!ex.edited && upd > (ex.remote || 0)) {
          ex.title = x.titel || ex.title; ex.body = cleanText(x.text); ex.updated = upd; ex.remote = upd; changed++;
        }
      }
      saveTexts();
      const time = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      line.innerHTML = added ? `<b>${added === 1 ? '1 neuer Text' : added + ' neue Texte'}</b> von Claude · ${time}`
        : changed ? `<b>${changed} aktualisiert</b> · ${time}` : `Mit Claude abgeglichen · ${time} · tippen zum Aktualisieren`;
      line.hidden = false;
      if ((added || changed) && current === 'library') renderLibrary();
      if (manual && !added && !changed) toast('Keine neuen Texte');
    } catch {
      if (manual) toast('Keine Verbindung zu den Claude-Texten');
      line.hidden = true;
    } finally { syncing = false; }
  }
  $('#sync-line').addEventListener('click', () => (needKey ? askKey() : syncRemote(true)));

  /* ---------------- Editor ---------------- */
  let editId = null;
  function openEditor(id, focus) {
    editId = id;
    const t = getText(id);
    if (!t) return;
    $('#ed-title').value = t.title;
    $('#ed-body').value = t.body;
    updateMeta();
    show('editor');
    if (focus) setTimeout(() => (t.body ? $('#ed-title') : $('#ed-body')).focus(), 320);
  }
  function updateMeta() {
    const t = getText(editId); if (!t) return;
    const w = words(t.body);
    $('#ed-meta').textContent = `${w} Wörter · ca. ${fmtDur(w / S.wpm * 60)} bei ${S.wpm} Wörtern pro Minute`;
  }
  function editorInput() {
    const t = getText(editId); if (!t) return;
    t.title = $('#ed-title').value;
    t.body = $('#ed-body').value;
    t.updated = Date.now();
    if (t.source === 'claude') t.edited = true;
    updateMeta(); saveTextsSoon();
  }
  $('#ed-title').addEventListener('input', editorInput);
  $('#ed-body').addEventListener('input', editorInput);
  $('#ed-title').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#ed-body').focus(); } });
  function leaveEditor() {
    const t = getText(editId);
    if (t) {
      if (!t.title.trim() && !t.body.trim()) texts = texts.filter(x => x !== t);
      else if (!t.title.trim()) t.title = splitTitle(t.body).title;
      t.body = cleanText(t.body);
    }
    saveTexts();
  }
  $('#ed-back').addEventListener('click', () => { leaveEditor(); renderLibrary(); show('library'); });
  $('#ed-delete').addEventListener('click', () => {
    const t = getText(editId); if (!t) return;
    show('library'); deleteText(t);
  });
  $('#ed-record').addEventListener('click', () => {
    leaveEditor();
    const t = getText(editId);
    if (!t || !t.body.trim()) { toast('Erst einen Text eingeben'); return; }
    openStudio(editId, 'editor');
  });

  /* ---------------- Prompter ---------------- */
  const P = {
    y: 0, max: 0, speed: 0, playing: false, dragging: false, last: 0, nWords: 0, readFrac: 0.3,
    el: $('#pr-text'), view: $('#pr-view'),
    setText(body) {
      const paras = cleanText(body).split(/\n\s*\n/).filter(p => p.trim());
      this.el.innerHTML = paras.map(p => '<p>' + esc(p).replace(/\n/g, '<br>').replace(/\[([^\]]*)\]/g, '<span class="cue">[$1]</span>') + '</p>').join('')
        + '<p class="end">Ende</p>';
      this.nWords = words(body);
      this.y = 0; this.playing = false;
      this.layout(); this.state();
    },
    layout() {
      const frac = this.max ? this.y / this.max : 0;
      this.el.style.fontSize = S.fontSize + 'px';
      const vh = this.view.clientHeight || 1;
      const pad = Math.round(vh * this.readFrac);
      this.el.style.paddingTop = pad + 'px';
      this.el.style.paddingBottom = vh + 'px';
      this.max = Math.max(0, this.el.scrollHeight - pad - vh);
      const dur = this.nWords / S.wpm * 60;
      this.speed = dur > 0 ? this.max / dur : 0;
      $('#pr-line').style.top = (pad + S.fontSize * 0.66) + 'px';
      this.view.style.transform = S.mirror ? 'scaleX(-1)' : '';
      this.y = frac * this.max;
      this.apply();
    },
    apply() { this.y = clamp(this.y, 0, this.max); this.el.style.transform = `translate3d(0,${-this.y}px,0)`; },
    play() { if (this.y >= this.max - 1) this.y = 0; this.playing = true; this.last = performance.now(); this.state(); },
    pause() { this.playing = false; this.state(); },
    toggle() { this.playing ? this.pause() : this.play(); },
    rewind() { this.y = 0; this.apply(); this.state(); },
    tick(now) {
      if (this.playing && !this.dragging) {
        const dt = Math.min(0.1, (now - this.last) / 1000);
        this.y += this.speed * dt;
        if (this.y >= this.max) { this.y = this.max; this.playing = false; this.state(); }
        this.apply();
      }
      this.last = now;
    },
    remaining() { return this.speed ? (this.max - this.y) / this.speed : 0; },
    state() {
      const el = $('#pr-state');
      let txt = '';
      if (!this.playing) txt = this.y <= 0 ? 'Tippen zum Starten' : this.y >= this.max ? 'Ende' : 'Pause';
      el.textContent = txt; el.classList.toggle('show', !!txt);
    }
  };

  function applyBox() {
    const b = $('#prompter');
    S.boxWidth = clamp(S.boxWidth, 0.5, 1);
    S.boxLeft = clamp(S.boxLeft, S.boxWidth / 2, 1 - S.boxWidth / 2);
    S.boxHeight = clamp(S.boxHeight, 0.14, 0.8);
    S.boxTop = clamp(S.boxTop, 0, 1 - S.boxHeight);
    b.style.top = S.boxTop * 100 + '%';
    b.style.height = S.boxHeight * 100 + '%';
    b.style.width = S.boxWidth * 100 + '%';
    b.style.left = (S.boxLeft - S.boxWidth / 2) * 100 + '%';
    b.style.background = `rgba(19,19,19,${S.bgOpacity})`;
    b.style.backdropFilter = b.style.webkitBackdropFilter = S.bgOpacity > 0.05 ? 'blur(2px)' : 'none';
    P.layout();
  }

  /* Gesten im Text: Tippen = Start/Pause, Wischen = vor/zurück */
  (() => {
    let g = null;
    const v = $('#pr-view');
    v.addEventListener('pointerdown', e => { g = { id: e.pointerId, y0: e.clientY, start: P.y, moved: false }; v.setPointerCapture(e.pointerId); });
    v.addEventListener('pointermove', e => {
      if (!g || e.pointerId !== g.id) return;
      const dy = e.clientY - g.y0;
      if (!g.moved && Math.abs(dy) > 7) { g.moved = true; P.dragging = true; }
      if (g.moved) { P.y = g.start - dy; P.apply(); }
    });
    const end = e => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.moved) P.toggle(); else P.state();
      P.dragging = false; g = null;
    };
    v.addEventListener('pointerup', end);
    v.addEventListener('pointercancel', end);
  })();

  /* Feld verschieben (Griff) und Höhe ändern (Ecke) */
  function dragHandle(el, onMove) {
    let g = null;
    el.addEventListener('pointerdown', e => {
      e.stopPropagation();
      const r = $('#preview').getBoundingClientRect();
      g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, W: r.width, H: r.height, top: S.boxTop, left: S.boxLeft, h: S.boxHeight };
      el.setPointerCapture(e.pointerId);
      $('#prompter').classList.add('dragging');
    });
    el.addEventListener('pointermove', e => { if (g && e.pointerId === g.id) { onMove(g, (e.clientX - g.x0) / g.W, (e.clientY - g.y0) / g.H); applyBox(); } });
    const end = e => { if (g && e.pointerId === g.id) { g = null; $('#prompter').classList.remove('dragging'); saveSettings(); } };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  dragHandle($('#pr-grip'), (g, dx, dy) => { S.boxTop = g.top + dy; S.boxLeft = g.left + dx; });
  dragHandle($('#pr-resize'), (g, dx, dy) => { S.boxHeight = Math.min(g.h + dy, 1 - S.boxTop); });
  $('#pr-grip').addEventListener('dblclick', () => { S.boxLeft = 0.5; applyBox(); saveSettings(); });

  /* ---------------- Looks (WebGL) ---------------- */
  const LOOKS = {
    natural: { label: 'Natürlich', tile: '#8C8880', contrast: 1, sat: 1, warm: 0, detail: 0, lift: 0, radius: 1.5 },
    warm: { label: 'Warm', tile: '#C37B62', contrast: 1.03, sat: 1.05, warm: 0.035, detail: 0.1, lift: 0.006, radius: 1.5 },
    klar: { label: 'Klar', tile: '#FAFAF9', contrast: 1.08, sat: 1.08, warm: 0, detail: 0.55, lift: 0, radius: 1.5 },
    weich: { label: 'Weich', tile: '#E7E7E3', contrast: 0.96, sat: 0.98, warm: 0.015, detail: -0.6, lift: 0.018, radius: 3 },
    studio: { label: 'Studio', tile: '#56564F', contrast: 1.06, sat: 1.03, warm: 0.02, detail: -0.25, lift: 0.022, radius: 2.5 }
  };
  const FX_CAP = 2560; // längste Kante bei Aufnahme mit Look

  const FX = {
    gl: null, on: false, raf: 0, u: {},
    init() {
      if (this.gl) return true;
      const c = $('#fx');
      const gl = c.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
      if (!gl) return false;
      const vs = 'attribute vec2 p;varying vec2 v;void main(){v=p*0.5+0.5;gl_Position=vec4(p,0.,1.);}';
      const fs = `precision mediump float;varying vec2 v;uniform sampler2D t;uniform vec2 tx;
        uniform float zoom,expo,con,sat,warm,det,lift,rad;
        vec3 s(vec2 q){return texture2D(t,q).rgb;}
        void main(){
          vec2 q=(v-0.5)/zoom+0.5;
          vec3 c=s(q);
          if(abs(det)>0.001){
            vec2 o=tx*rad;
            vec3 b=(s(q+vec2(o.x,0.))+s(q-vec2(o.x,0.))+s(q+vec2(0.,o.y))+s(q-vec2(0.,o.y))
              +s(q+o)+s(q-o)+s(q+vec2(o.x,-o.y))+s(q+vec2(-o.x,o.y)))*0.125;
            c=c+(c-b)*det;
          }
          c*=expo;
          c=(c-0.5)*con+0.5+lift;
          float l=dot(c,vec3(0.2126,0.7152,0.0722));
          c=mix(vec3(l),c,sat);
          c+=vec3(warm,warm*0.3,-warm);
          gl_FragColor=vec4(clamp(c,0.,1.),1.);
        }`;
      const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
      gl.useProgram(pr);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]
        .forEach(([k, val]) => gl.texParameteri(gl.TEXTURE_2D, k, val));
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      ['tx', 'zoom', 'expo', 'con', 'sat', 'warm', 'det', 'lift', 'rad'].forEach(n => { this.u[n] = gl.getUniformLocation(pr, n); });
      this.gl = gl;
      return true;
    },
    start() {
      if (this.on) return true;
      if (!this.init()) return false;
      this.on = true;
      const step = () => { if (!this.on) return; this.draw(); this.raf = requestAnimationFrame(step); };
      this.raf = requestAnimationFrame(step);
      return true;
    },
    stop() { this.on = false; cancelAnimationFrame(this.raf); },
    draw() {
      const v = $('#cam'), gl = this.gl, c = $('#fx');
      if (v.readyState < 2 || !v.videoWidth) return;
      const k = Math.min(1, FX_CAP / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.round(v.videoWidth * k / 2) * 2, h = Math.round(v.videoHeight * k / 2) * 2;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; gl.viewport(0, 0, w, h); }
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); } catch { return; }
      const L = LOOKS[S.look] || LOOKS.natural, u = this.u;
      gl.uniform2f(u.tx, 1 / v.videoWidth, 1 / v.videoHeight);
      gl.uniform1f(u.zoom, digitalZoom);
      gl.uniform1f(u.expo, Math.pow(2, S.exposure));
      gl.uniform1f(u.con, L.contrast); gl.uniform1f(u.sat, L.sat); gl.uniform1f(u.warm, L.warm);
      gl.uniform1f(u.det, L.detail); gl.uniform1f(u.lift, L.lift); gl.uniform1f(u.rad, L.radius);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };

  /* ---------------- Kamera ---------------- */
  const RES = {
    '1080': { w: 1920, h: 1080, label: 'HD', br: 12e6 },
    '1440': { w: 2560, h: 1440, label: '2K', br: 22e6 },
    '2160': { w: 3840, h: 2160, label: '4K', br: 45e6 }
  };
  let stream = null, vTrack = null, caps = {}, camOK = false, testMode = false;
  let zoom = 1, digitalZoom = 1, nativeZoom = false, zoomRange = { min: 1, max: 4 }, hasTorch = false;
  let studioTextId = null, studioReturn = 'library', camStarting = false;

  async function openStudio(id, from) {
    studioTextId = id; studioReturn = from || 'library';
    const t = getText(id);
    show('studio');
    syncControls();
    requestAnimationFrame(() => { applyBox(); P.setText(t ? t.body : ''); rangeSyncs.forEach(f => f()); });
    await startCamera();
    requestWake();
  }

  function stopCamera() {
    camOK = false;
    FX.stop();
    $('#preview').classList.remove('fx-on');
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; vTrack = null; caps = {};
    if (testTimer) { cancelAnimationFrame(testTimer); testTimer = 0; }
    const v = $('#cam'); v.srcObject = null;
  }

  function camMessage(title, text) {
    const m = $('#cam-msg');
    if (!title) { m.hidden = true; return; }
    m.innerHTML = `<b>${esc(title)}</b>${esc(text)}`; m.hidden = false;
    m.onclick = () => { m.hidden = true; };
  }

  async function startCamera() {
    if (camStarting) return;
    camStarting = true;
    stopCamera(); camMessage(null); testMode = false;
    const r = RES[S.res];
    const video = { facingMode: { ideal: S.facing }, width: { ideal: r.w }, height: { ideal: r.h }, frameRate: { ideal: S.fps } };
    const audio = S.mic === 'voice'
      ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      : { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    let err = null;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('nogum'), { name: 'NoGUM' });
      try { stream = await navigator.mediaDevices.getUserMedia({ video, audio }); }
      catch (e) {
        if (e.name === 'OverconstrainedError') stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: S.facing }, audio });
        else if (e.name === 'NotFoundError') { stream = await navigator.mediaDevices.getUserMedia({ video }); toast('Kein Mikrofon gefunden, Aufnahme ohne Ton'); }
        else throw e;
      }
    } catch (e) { err = e; }

    if (!stream) {
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        camMessage('Kamera nicht freigegeben', 'Erlaube Kamera und Mikrofon: iPhone-Einstellungen › Apps › Safari › Kamera und Mikrofon › „Fragen“ oder „Erlauben“. Danach den Prompter neu öffnen.');
      } else {
        camMessage('Keine Kamera gefunden', 'Der Prompter läuft trotzdem, du siehst ein Testbild.');
      }
      stream = makeTestStream(); testMode = true;
    }

    vTrack = stream.getVideoTracks()[0];
    try { caps = vTrack.getCapabilities ? vTrack.getCapabilities() : {}; } catch { caps = {}; }
    vTrack.addEventListener('ended', () => { camOK = false; });
    const v = $('#cam');
    v.srcObject = stream;
    try { await v.play(); } catch { /* iOS startet nach Geste */ }
    await new Promise(res => { if (v.readyState >= 2 && v.videoWidth) res(); else { v.onloadeddata = () => res(); setTimeout(res, 2500); } });
    camOK = true;
    $('#preview').classList.toggle('mirror', S.facing === 'user' && !testMode);
    setupZoom(); setupLight(); updateFx(); attachMeter(); updateFormatInfo();
    camStarting = false;
  }

  /* Testbild, falls keine Kamera da ist (Desktop, Simulator, verweigert) */
  let testTimer = 0;
  function makeTestStream() {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    const x = c.getContext('2d');
    const t0 = performance.now();
    const draw = () => {
      const t = (performance.now() - t0) / 1000;
      x.fillStyle = '#2a2622'; x.fillRect(0, 0, 1080, 1920);
      x.fillStyle = '#3a332d'; x.beginPath(); x.arc(540, 1020, 300, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#4a4038'; x.fillRect(240, 1360, 600, 560);
      x.fillStyle = 'rgba(195,123,98,.9)'; x.fillRect(0, 1900 - 8, 1080 * ((t % 10) / 10), 8);
      x.fillStyle = '#FAFAF9'; x.font = '600 44px Outfit, sans-serif'; x.textAlign = 'center';
      x.fillText('TESTBILD · ' + fmtDur(t), 540, 1250);
      testTimer = requestAnimationFrame(draw);
    };
    draw();
    const s = c.captureStream(30);
    try {
      const ac = getAudioCtx();
      const osc = ac.createOscillator(), g = ac.createGain(), d = ac.createMediaStreamDestination();
      osc.frequency.value = 220; g.gain.value = 0.05; osc.connect(g); g.connect(d); osc.start();
      d.stream.getAudioTracks().forEach(tr => s.addTrack(tr));
    } catch { /* ohne Ton */ }
    return s;
  }

  function setupZoom() {
    const row = $('#zoom-row'); row.innerHTML = '';
    nativeZoom = !!(caps.zoom && caps.zoom.max > caps.zoom.min);
    zoomRange = nativeZoom ? { min: caps.zoom.min, max: Math.min(caps.zoom.max, 10) } : { min: 1, max: 4 };
    const stops = [0.5, 1, 2, 3, 5].filter(z => z >= zoomRange.min - 0.01 && z <= zoomRange.max + 0.01);
    for (const z of stops) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.z = z;
      b.addEventListener('click', () => setZoom(z));
      row.appendChild(b);
    }
    zoom = 1; digitalZoom = 1;
    if (nativeZoom) setZoom(clamp(1, zoomRange.min, zoomRange.max)); else markZoom();
  }
  function markZoom() {
    const btns = $$('#zoom-row button');
    let best = null;
    btns.forEach(b => { const z = +b.dataset.z; if (z <= zoom + 0.01) best = b; });
    btns.forEach(b => {
      const z = +b.dataset.z;
      const on = b === best;
      b.classList.toggle('on', on);
      const val = on ? zoom : z;
      b.textContent = (val < 1 ? String(Math.round(val * 10) / 10).replace(/^0/, '') : String(Math.round(val * 10) / 10).replace('.', ',')) + (on ? '×' : '');
    });
  }
  let zoomBusy = false, zoomWanted = null;
  async function setZoom(z) {
    z = clamp(z, zoomRange.min, zoomRange.max);
    if (!nativeZoom && recording && !fxRecording && z > 1.001) { toast('Digitaler Zoom erst nach der Aufnahme'); return; }
    zoom = z; markZoom();
    if (nativeZoom) {
      zoomWanted = z;
      if (zoomBusy) return;
      zoomBusy = true;
      while (zoomWanted !== null) {
        const want = zoomWanted; zoomWanted = null;
        try { await vTrack.applyConstraints({ advanced: [{ zoom: want }] }); } catch { /* ignorieren */ }
      }
      zoomBusy = false;
    } else { digitalZoom = z; updateFx(); }
  }
  /* Zwei Finger auf dem Bild: Zoom */
  (() => {
    const pts = new Map(); let base = null;
    const pv = $('#preview');
    pv.addEventListener('pointerdown', e => { if (e.target.closest('#prompter')) return; pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()]; base = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom }; } });
    pv.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
      if (pts.size === 2 && base) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); setZoom(base.z * d / base.d); }
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) base = null; };
    pv.addEventListener('pointerup', up); pv.addEventListener('pointercancel', up);
  })();

  /* Licht: Frontkamera = Bildschirm als Ringlicht, Rückkamera = Taschenlampe (wenn Safari sie freigibt) */
  function setupLight() {
    hasTorch = !!caps.torch && S.facing === 'environment' && !testMode;
    const front = S.facing === 'user';
    $('#row-torch').hidden = !hasTorch;
    $('#row-ring').hidden = !front; $('#row-ringcolor').hidden = !front;
    applyRing();
    if (hasTorch && S.torch === 'on') setTorch(true);
  }
  function applyRing() {
    const st = $('#stage');
    const on = S.facing === 'user' && S.ring !== 'off';
    st.className = on ? `ring-${S.ring} ring-${S.ringColor}` : '';
    const lb = $('#st-light');
    const lit = on || (hasTorch && S.torch === 'on');
    lb.classList.toggle('on', lit);
    requestAnimationFrame(() => P.layout());
  }
  async function setTorch(on) {
    S.torch = on ? 'on' : 'off'; saveSettings();
    try { await vTrack.applyConstraints({ advanced: [{ torch: on }] }); } catch { toast('Taschenlampe nicht verfügbar'); }
    applyRing(); markSegs();
  }
  $('#st-light').addEventListener('click', () => {
    if (S.facing === 'user') {
      S.ring = S.ring === 'off' ? 'soft' : S.ring === 'soft' ? 'strong' : 'off';
      saveSettings(); applyRing(); markSegs();
      toast(S.ring === 'off' ? 'Frontlicht aus' : S.ring === 'soft' ? 'Frontlicht weich · Bildschirm ganz hell stellen' : 'Frontlicht hell');
    } else if (hasTorch) setTorch(S.torch !== 'on');
    else toast('Safari gibt für diese Kamera kein Licht frei. Frontkamera nutzt den Bildschirm als Licht.', 3600);
  });

  /* Wann läuft die Look-Berechnung? */
  const fxNeeded = () => S.look !== 'natural' || Math.abs(S.exposure) > 0.01 || digitalZoom > 1.001;
  function updateFx() {
    const want = camOK && (fxNeeded() || (recording && fxRecording));
    if (want) { if (!FX.start()) { $('#preview').classList.remove('fx-on'); return; } FX.draw(); }
    else FX.stop();
    $('#preview').classList.toggle('fx-on', want);
  }

  $('#st-flip').addEventListener('click', async () => {
    if (recording || countdownOn) return;
    S.facing = S.facing === 'user' ? 'environment' : 'user'; saveSettings();
    await startCamera();
  });
  $('#st-close').addEventListener('click', () => {
    if (countdownOn) { cancelCountdown(); return; }
    if (recording) { if (confirm('Aufnahme beenden?')) stopRecording(); return; }
    closeStudio();
  });
  function closeStudio() {
    stopCamera(); releaseWake(); closeSheets(); P.pause();
    if (studioReturn === 'editor' && getText(studioTextId)) openEditor(studioTextId);
    else { renderLibrary(); show('library'); }
  }

  /* ---------------- Pegel ---------------- */
  let actx = null, analyser = null, meterSrc = null, meterBuf = null, peakHold = 0, peakAt = 0;
  function getAudioCtx() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    return actx;
  }
  function attachMeter() {
    const at = stream && stream.getAudioTracks()[0];
    if (meterSrc) { try { meterSrc.disconnect(); } catch { /* */ } meterSrc = null; }
    if (!at) return;
    try {
      const ac = getAudioCtx();
      if (!analyser) { analyser = ac.createAnalyser(); analyser.fftSize = 1024; meterBuf = new Float32Array(analyser.fftSize); }
      meterSrc = ac.createMediaStreamSource(new MediaStream([at]));
      meterSrc.connect(analyser);
    } catch { /* ohne Pegel */ }
  }
  function drawMeter(now) {
    if (!analyser || !meterSrc) return;
    analyser.getFloatTimeDomainData(meterBuf);
    let pk = 0; for (let i = 0; i < meterBuf.length; i++) { const a = Math.abs(meterBuf[i]); if (a > pk) pk = a; }
    const db = pk > 0 ? 20 * Math.log10(pk) : -90;
    const pct = clamp((db + 60) / 60, 0, 1);
    if (pct >= peakHold || now - peakAt > 1500) { peakHold = pct; peakAt = now; }
    const f = $('#meter-fill');
    f.style.width = (pct * 100).toFixed(1) + '%';
    f.classList.toggle('hot', db > -3);
    $('#meter-peak').style.left = `calc(${(peakHold * 100).toFixed(1)}% - 2px)`;
  }

  /* ---------------- Aufnahme ---------------- */
  let recorder = null, chunks = [], recording = false, recStart = 0, fxRecording = false, recMime = '', recMeta = {};
  let countdownOn = false, cdTimer = 0, cdResolve = null;

  function pickMime() {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
    const list = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
    return list.find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
  }

  function runCountdown(n) {
    return new Promise(res => {
      countdownOn = true; cdResolve = res;
      const el = $('#countdown');
      $('#st-rec').classList.add('busy');
      let i = n;
      const step = () => {
        if (!countdownOn) return;
        if (i === 0) { countdownOn = false; el.textContent = ''; $('#st-rec').classList.remove('busy'); res(true); return; }
        el.textContent = i; el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
        i--; cdTimer = setTimeout(step, 1000);
      };
      step();
    });
  }
  function cancelCountdown() {
    countdownOn = false; clearTimeout(cdTimer);
    $('#countdown').textContent = ''; $('#st-rec').classList.remove('busy');
    if (cdResolve) cdResolve(false);
  }

  $('#st-rec').addEventListener('click', async () => {
    getAudioCtx();
    if (countdownOn) { cancelCountdown(); return; }
    if (recording) { stopRecording(); return; }
    if (!camOK) { toast('Kamera startet noch'); return; }
    if (typeof MediaRecorder === 'undefined') { toast('Dieser Browser kann nicht aufnehmen'); return; }
    closeSheets();
    if (S.countdown > 0) { const ok = await runCountdown(S.countdown); if (!ok) return; }
    startRecording();
  });

  function startRecording() {
    fxRecording = fxNeeded();
    let src = stream;
    if (fxRecording) {
      updateFx();
      const c = $('#fx');
      FX.draw(); // Leinwand vor dem Mitschnitt auf volle Größe bringen
      if (!c.captureStream) { fxRecording = false; toast('Look kann hier nicht mit aufgenommen werden'); }
      else src = new MediaStream([...c.captureStream(S.fps).getVideoTracks(), ...stream.getAudioTracks()]);
    }
    recMime = pickMime();
    const opts = { videoBitsPerSecond: Math.round(RES[S.res].br * (S.fps >= 50 ? 1.5 : 1)), audioBitsPerSecond: 192000 };
    if (recMime) opts.mimeType = recMime;
    try { recorder = new MediaRecorder(src, opts); }
    catch { try { recorder = new MediaRecorder(src); } catch { toast('Aufnahme konnte nicht starten'); fxRecording = false; return; } }
    const v = $('#cam'), c = $('#fx');
    const set = vTrack && vTrack.getSettings ? vTrack.getSettings() : {};
    recMeta = fxRecording && c.width > 300 ? { w: c.width, h: c.height } : { w: v.videoWidth, h: v.videoHeight };
    if (fxRecording && c.width <= 300) { const k = Math.min(1, FX_CAP / Math.max(v.videoWidth, v.videoHeight)); recMeta = { w: Math.round(v.videoWidth * k / 2) * 2, h: Math.round(v.videoHeight * k / 2) * 2 }; }
    recMeta.fps = set.frameRate || S.fps;
    chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = finishRecording;
    recorder.start(1000);
    recording = true; recStart = performance.now();
    $('#st-rec').classList.add('recording'); $('#st-rec').setAttribute('aria-label', 'Aufnahme stoppen');
    $('#st-timer').classList.add('live');
    lockControls(true);
    if (S.autoScroll) P.play();
  }

  function stopRecording() {
    if (!recording) return;
    recording = false;
    P.pause();
    $('#st-rec').classList.remove('recording'); $('#st-rec').classList.add('busy');
    $('#st-timer').classList.remove('live');
    try { recorder.requestData(); } catch { /* */ }
    try { recorder.stop(); } catch { finishRecording(); }
  }

  function makeThumb() {
    try {
      const src = $('#cam');
      const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
      if (!sw) return '';
      const c = document.createElement('canvas'); c.width = 144; c.height = 256;
      const x = c.getContext('2d');
      const k = Math.max(144 / sw, 256 / sh);
      x.drawImage(src, (144 - sw * k) / 2, (256 - sh * k) / 2, sw * k, sh * k);
      return c.toDataURL('image/jpeg', 0.72);
    } catch { return ''; }
  }

  async function finishRecording() {
    const type = ((recorder && recorder.mimeType) || recMime || 'video/mp4').split(';')[0] || 'video/mp4';
    const blob = new Blob(chunks, { type });
    chunks = [];
    const duration = (performance.now() - recStart) / 1000;
    const thumb = makeThumb();
    const t = getText(studioTextId);
    let n = 1;
    try { const all = await DB.all(); n = all.filter(k => k.textId === studioTextId && isoDate(new Date(k.created)) === isoDate()).length + 1; } catch { /* */ }
    const ext = type.includes('webm') ? 'webm' : 'mp4';
    const take = {
      id: uid(), created: Date.now(), textId: studioTextId, title: (t && t.title) || 'Aufnahme',
      name: `aufnahme_${slug(t && t.title)}_take-${String(n).padStart(2, '0')}_${isoDate()}.${ext}`,
      n, blob, type, duration, size: blob.size, w: recMeta.w, h: recMeta.h, fps: recMeta.fps, look: fxRecording ? S.look : 'natural', thumb, saved: false
    };
    fxRecording = false;
    $('#st-rec').classList.remove('busy'); $('#st-rec').setAttribute('aria-label', 'Aufnahme starten');
    $('#st-timer').textContent = '0:00';
    lockControls(false);
    if (blob.size < 1000) { toast('Aufnahme war leer'); updateFx(); return; }
    try { await DB.put(take); } catch { toast('Konnte nicht in der App speichern, bitte gleich sichern', 4000); }
    stopCamera(); releaseWake();
    openReview(take, 'studio');
  }

  function lockControls(on) {
    ['#st-flip', '#st-format', '#st-close'].forEach(s => { if (s !== '#st-close') $(s).disabled = on; });
    $$('#looks .look').forEach(b => { b.disabled = on && !fxRecording; });
    $('#r-exp').disabled = on && !fxRecording;
  }

  /* ---------------- Review ---------------- */
  let reviewTake = null, reviewURL = null;
  function openReview(take, from) {
    reviewTake = take;
    if (reviewURL) URL.revokeObjectURL(reviewURL);
    reviewURL = URL.createObjectURL(take.blob);
    const v = $('#rv-video'); v.src = reviewURL; v.currentTime = 0;
    $('#rv-title').textContent = `Take ${take.n || 1} · ${take.title}`;
    $('#rv-meta').textContent = `${fmtDur(take.duration)} · ${take.w || '?'} × ${take.h || '?'} · ${take.fps ? Math.round(take.fps) + ' fps' : ''} · ${fmtMB(take.size)} · ${take.look && take.look !== 'natural' ? 'Look ' + LOOKS[take.look].label : 'ohne Look'}`;
    $('#rv-save').classList.toggle('done', !!take.saved);
    $('#rv-again').hidden = !take.textId || !getText(take.textId);
    show('review');
    if (from === 'studio') setTimeout(() => v.play().catch(() => {}), 300);
  }
  async function shareTake(take) {
    const file = new File([take.blob], take.name, { type: take.type || take.blob.type || 'video/mp4' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        take.saved = true; await DB.put(take).catch(() => {});
        toast('Erledigt');
        return true;
      } catch (e) { if (e && e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(take.blob); a.download = take.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    take.saved = true; await DB.put(take).catch(() => {});
    return true;
  }
  $('#rv-save').addEventListener('click', () => { if (reviewTake) shareTake(reviewTake); });
  $('#rv-back').addEventListener('click', () => { $('#rv-video').pause(); renderLibrary(); show('library'); });
  $('#rv-delete').addEventListener('click', async () => {
    if (!reviewTake) return;
    $('#rv-video').pause();
    const k = reviewTake;
    await deleteTake(k);
    if (reviewTake.textId && getText(reviewTake.textId)) openStudio(reviewTake.textId, studioReturn);
    else { renderLibrary(); show('library'); }
  });
  $('#rv-again').addEventListener('click', () => { $('#rv-video').pause(); if (reviewTake && reviewTake.textId) openStudio(reviewTake.textId, studioReturn); });

  /* ---------------- Sheets und Bedienelemente ---------------- */
  function openSheet(id) {
    closeSheets(true);
    $('#' + id).classList.add('open'); $('#scrim').classList.add('on');
    if (id === 'sheet-format') updateFormatInfo();
  }
  function closeSheets(keepScrim) {
    $$('.sheet.open').forEach(s => s.classList.remove('open'));
    if (!keepScrim) $('#scrim').classList.remove('on');
  }
  $('#scrim').addEventListener('click', () => closeSheets());
  $$('[data-close]').forEach(b => b.addEventListener('click', () => closeSheets()));
  $('#st-prompter').addEventListener('click', () => openSheet('sheet-prompter'));
  $('#st-format').addEventListener('click', () => openSheet('sheet-format'));
  $('#st-look').addEventListener('click', () => openSheet('sheet-look'));
  /* Sheet nach unten wischen schließt */
  $$('.sheet').forEach(sh => {
    let y0 = null;
    sh.addEventListener('touchstart', e => { y0 = sh.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    sh.addEventListener('touchend', e => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 70) closeSheets(); y0 = null; }, { passive: true });
  });

  function bindRange(id, get, set, fmt) {
    const r = $('#' + id), o = r.closest('.ctl').querySelector('output');
    const sync = () => { r.value = get(); o.textContent = fmt(); };
    r.addEventListener('input', () => { set(+r.value); o.textContent = fmt(); });
    r.addEventListener('change', saveSettings);
    return sync;
  }
  const rangeSyncs = [
    bindRange('r-wpm', () => S.wpm, v => { S.wpm = v; P.layout(); updateRemain(); }, () => `${S.wpm} Wörter/Min · ${fmtDur(P.nWords / S.wpm * 60)} gesamt`),
    bindRange('r-size', () => S.fontSize, v => { S.fontSize = v; P.layout(); }, () => S.fontSize + ' pt'),
    bindRange('r-height', () => Math.round(S.boxHeight * 100), v => { S.boxHeight = v / 100; applyBox(); }, () => Math.round(S.boxHeight * 100) + ' %'),
    bindRange('r-width', () => Math.round(S.boxWidth * 100), v => { S.boxWidth = v / 100; applyBox(); }, () => Math.round(S.boxWidth * 100) + ' %'),
    bindRange('r-bg', () => Math.round(S.bgOpacity * 100), v => { S.bgOpacity = v / 100; applyBox(); }, () => Math.round(S.bgOpacity * 100) + ' %'),
    bindRange('r-exp', () => S.exposure, v => { S.exposure = v; updateFx(); }, () => (S.exposure > 0 ? '+' : '') + S.exposure.toFixed(2).replace('.', ',') + ' EV')
  ];

  const SEGS = {
    'seg-countdown': { key: 'countdown', parse: Number },
    'seg-res': { key: 'res', parse: String, after: () => startCamera() },
    'seg-fps': { key: 'fps', parse: Number, after: () => startCamera() },
    'seg-grid': { key: 'grid', parse: String, after: () => applyGrid() },
    'seg-mic': { key: 'mic', parse: String, after: () => { startCamera(); toast(S.mic === 'voice' ? 'Sprachfilter an: Rauschen und Hall werden gedämpft' : 'Natürlicher Ton ohne Filter'); } },
    'seg-ring': { key: 'ring', parse: String, after: () => applyRing() },
    'seg-ringcolor': { key: 'ringColor', parse: String, after: () => applyRing() },
    'seg-torch': { key: 'torch', parse: String, after: () => setTorch(S.torch === 'on') }
  };
  Object.entries(SEGS).forEach(([id, cfg]) => {
    $$('#' + id + ' button').forEach(b => b.addEventListener('click', () => {
      if ((id === 'seg-res' || id === 'seg-fps' || id === 'seg-mic') && (recording || countdownOn)) { toast('Während der Aufnahme nicht möglich'); return; }
      const val = cfg.parse(b.dataset.v);
      if (S[cfg.key] === val) return;
      S[cfg.key] = val; saveSettings(); markSegs();
      if (cfg.after) cfg.after();
      updateChip();
    }));
  });
  $$('#seg-dyn button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.v === 'hdr') toast('HDR geben Web-Apps auf dem iPhone nicht frei. Aufgenommen wird in SDR.', 3600);
  }));
  function markSegs() {
    Object.entries(SEGS).forEach(([id, cfg]) => $$('#' + id + ' button').forEach(b => b.classList.toggle('on', String(S[cfg.key]) === b.dataset.v)));
  }
  function applyGrid() { $('#grid').className = 'grid ' + (S.grid !== 'off' ? S.grid : ''); }
  function updateChip() { $('#st-format').textContent = `${RES[S.res].label} · ${S.fps}`; }

  $('#t-auto').addEventListener('change', e => { S.autoScroll = e.target.checked; saveSettings(); });
  $('#t-mirror').addEventListener('change', e => { S.mirror = e.target.checked; saveSettings(); P.layout(); });
  $('#pr-rewind').addEventListener('click', () => { P.pause(); P.rewind(); });
  $('#pr-reset').addEventListener('click', () => {
    Object.assign(S, { boxTop: DEFAULTS.boxTop, boxLeft: DEFAULTS.boxLeft, boxHeight: DEFAULTS.boxHeight, boxWidth: DEFAULTS.boxWidth, bgOpacity: DEFAULTS.bgOpacity });
    saveSettings(); applyBox(); rangeSyncs.forEach(f => f());
  });

  /* Looks */
  (() => {
    const wrap = $('#looks');
    Object.entries(LOOKS).forEach(([k, L]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'look'; b.dataset.look = k;
      b.innerHTML = `<i style="background:${L.tile}"></i>${L.label}`;
      b.addEventListener('click', () => { S.look = k; saveSettings(); markLooks(); updateFx(); updateFormatInfo(); });
      wrap.appendChild(b);
    });
  })();
  function markLooks() { $$('#looks .look').forEach(b => b.classList.toggle('on', b.dataset.look === S.look)); }

  function syncControls() {
    rangeSyncs.forEach(f => f());
    markSegs(); markLooks(); applyGrid(); updateChip();
    $('#t-auto').checked = S.autoScroll; $('#t-mirror').checked = S.mirror;
    $('#look-hint').textContent = 'Looks und Helligkeit werden live berechnet und mit aufgenommen (dann höchstens 2K). „Natürlich“ nimmt das reine Kamerabild in voller Auflösung auf. Für das Frontlicht die Bildschirmhelligkeit ganz hoch stellen.';
  }

  function updateFormatInfo() {
    const box = $('#format-info');
    if (!vTrack) { box.innerHTML = 'Kamera startet …'; return; }
    const v = $('#cam');
    const set = vTrack.getSettings ? vTrack.getSettings() : {};
    const w = v.videoWidth || set.width, h = v.videoHeight || set.height;
    const fps = set.frameRate ? Math.round(set.frameRate) : '?';
    const short = Math.min(w || 0, h || 0);
    const want = +S.res;
    let html = `<b>Kamera liefert:</b> ${w || '?'} × ${h || '?'} · ${fps} fps`;
    if (testMode) html += '<br>Testbild, keine echte Kamera.';
    else if (short && short < want - 8) html += `<br>Gewünscht ${RES[S.res].label}. Diese Kamera gibt im Browser höchstens ${short}p frei.`;
    if (fps !== '?' && Math.abs(fps - S.fps) > 1) html += `<br>Gewünscht ${S.fps} fps, die Kamera läuft mit ${fps} fps.`;
    if (fxNeeded() && Math.max(w, h) > FX_CAP) html += '<br>Mit Look wird in höchstens 2K aufgenommen.';
    const mime = pickMime();
    html += `<br><b>Datei:</b> ${mime.includes('mp4') ? 'MP4 (H.264, AAC)' : mime ? 'WebM' : 'Browser-Standard'}, ca. ${Math.round(RES[S.res].br * (S.fps >= 50 ? 1.5 : 1) / 1e6)} Mbit/s, Ton 192 kbit/s`;
    html += '<br><b>HDR:</b> In Web-Apps gibt das iPhone nur SDR frei.';
    box.innerHTML = html;
  }

  function updateRemain() {
    $('#st-remain').textContent = P.nWords ? 'Text ' + fmtDur(P.remaining()) : '';
  }

  /* ---------------- Bildschirm wach halten ---------------- */
  let wakeLock = null;
  async function requestWake() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* */ }
  }
  function releaseWake() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (recording) stopRecording();
      if (countdownOn) cancelCountdown();
    } else {
      if (current === 'studio') { requestWake(); if (!camOK || !vTrack || vTrack.readyState === 'ended') startCamera(); }
      if (current === 'library') syncRemote(false);
    }
  });
  window.addEventListener('resize', () => { if (current === 'studio') P.layout(); });

  /* ---------------- Hauptschleife ---------------- */
  let lastUi = 0;
  function frame(now) {
    if (current === 'studio') {
      P.tick(now);
      drawMeter(now);
      if (now - lastUi > 200) {
        lastUi = now;
        if (recording) $('#st-timer').textContent = fmtDur((now - recStart) / 1000);
        updateRemain();
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ---------------- Start ---------------- */
  paintIcons();
  renderLibrary();
  syncRemote(false);
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.__prompter = { S, P, openStudio, startCamera }; // nur zum Testen
})();
