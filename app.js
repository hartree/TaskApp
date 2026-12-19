'use strict';
/* The Home Screen icon follows the role. Open the address with ?as=owner or ?as=worker before Add to Home Screen; once the role is known the app remembers it too (roleIcons below). */
(() => {
  let r = ''; try { const m = /[?&]as=(owner|worker)(&|$)/.exec(location.search); r = m ? m[1] : localStorage.getItem('task-track-as') || ''; } catch (e) {}
  if (r !== 'owner' && r !== 'worker') return;
  const m = document.querySelector('link[rel=manifest]'), a = document.querySelector('link[rel=apple-touch-icon]');
  if (m) m.href = 'manifest-' + r + '.webmanifest'; if (a) a.href = 'icon-' + r + '-180.png';
})();
const L = Logic, KEY = 'points-pact-v2';
const $ = q => document.querySelector(q);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36)).join('');
const today = () => L.day(new Date());
const nice = s => new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const pts = n => `${n} pt${Math.abs(n) === 1 ? '' : 's'}`;

let db = null, S = null, tab = null, unlocked = false, autoSync = false;
/* The names the owner set on the Settings screen. They show whenever the record can be read (unlocked, or no PIN);
   before that, on the lock screen and at first set-up, the plain role words stand in. */
const OWN = () => (S && S.ownerName) || 'Owner';
const WRK = () => (S && S.workerName) || 'Worker';
/* The "type" the owner gave this install (blank by default). It shows in the header, goes in the saved file names so several
   installs never overwrite each other, and keeps their data apart on a server. */
const TYPE = () => (S && S.profile) || '';
const typeSlug = () => TYPE().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 30);
const ownerFileName = () => `task-track-owner${typeSlug() ? '-' + typeSlug() : ''}.txt`;
const workerFileName = () => `task-track-worker-${db.device}${typeSlug() ? '-' + typeSlug() : ''}.txt`;
const setupFields = extra => ({ ownerName: S.ownerName, workerName: S.workerName, ownerColour: S.ownerColour, workerColour: S.workerColour, ownerSave: S.ownerSave, workerSave: S.workerSave, profile: S.profile, ...extra });
try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); if (typeof syncSoon === 'function') syncSoon(); }
  catch (e) { alert('Could not save on this phone. Check free storage, and that you are not in Private Browsing.'); }
}
const stamp = (type, d) => ({ id: uid(), at: new Date().toISOString(), type, d });
/* Owner: write to the record. */
function emit(type, d) {
  if (db.role !== 'owner') return;
  if (type !== 'save.pay' && type !== 'loan.pay') settleSavings(true);   // record the savings interest and returns due so far first, so a change never applies to the past
  db.events.push(stamp(type, d));
  S = L.build(db.events, db.queue);
  save(); render();
  if (type === 'job.grade') setTimeout(askPenaltyEnd, 150);
}
/* Owner: the owner's phone is the only place savings interest and returns are worked out. It records what is due as
   save.pay events; the worker's phone only shows what has been recorded. force also records days that earned nothing,
   so a later change to the rate or the balance never reaches back to them. */
function settleSavings(force) {
  if (!db || db.role !== 'owner' || !S || !S.savings || (!S.savings.size && !S.loans.size)) return false;
  const now = new Date(), keep = x => force || x.amount > 0 || x.kind === 'release';
  const due = [...L.savingsDue(S, now).filter(keep).map(x => ['save.pay', x]), ...L.loansDue(S, now).filter(keep).map(x => ['loan.pay', x])];
  if (!due.length) return false;
  for (const [type, x] of due) db.events.push(stamp(type, x));
  S = L.build(db.events, db.queue);
  return true;
}
/* Owner: once every task given with penalty mode is ranked as done, offer to switch it off (asked once per period). */
const askedEnd = new Set();
function askPenaltyEnd() {
  const m = L.locked(S, new Date());
  if (!m || !(m.jobs || []).length || askedEnd.has(m.from)) return;
  if (!m.jobs.every(id => { const j = S.jobs.get(id); return j && j.status === 'done'; })) return;
  askedEnd.add(m.from);
  if (confirm(`Every task given with penalty mode is now done. Switch penalty mode off now? (${WRK()} can then use rewards again.)`)) emit('penalty.mode', { until: '' });
}
/* Worker: ask the owner. */
function ask(type, d) { db.requests.push(stamp(type, d)); save(); render(); }
function decide(r, ok, extra = {}) {
  db.queue = db.queue.filter(q => q.id !== r.id);
  emit('decide', { reqId: r.id, ok, what: describe(r), req: ok ? { type: r.type, at: r.at, d: { ...r.d, ...extra.d } } : null, reason: extra.reason || '', lift: r.type === 'restr.lift' ? { restrId: r.d.restrId, liftId: r.d.liftId } : undefined });
}
const queued = id => db.queue.find(q => q.id === id);
/* Requests the owner's phone approves itself on import: starting a task, declining an offered one, progress notes and
   worker-started timers. Only finishing, failing, giving up, purchases, extensions and early lifts wait for the owner. */
const AUTO = ['item.start', 'job.accept', 'job.decline', 'job.progress', 'job.bonus', 'save.open', 'save.in', 'save.out', 'loan.repay'];
function autoApprove(fresh) {
  let n = 0;
  for (const r of fresh) {
    if (!AUTO.includes(r.type) || !queued(r.id) || !L.can(S, r)) continue;
    // the owner's own price always wins, so an edited request file cannot raise the points on a task
    const item = r.type === 'job.accept' && r.d.taskId && S.items.get(r.d.taskId);
    decide(r, true, item ? { d: { points: L.price(S, item, L.day(new Date(r.at))).points } } : {});
    n++;
  }
  return n;
}
const PRIVATE = ['fine.save', 'bonus.save', 'restr.save', 'hist.hide', 'hist.show', 'restr.hide', 'restr.show', 'restr.purge'];
const RESTR_EVENTS = ['restr.set', 'restr.go', 'restr.end'];
/* What the worker may receive is an allow-list: a new kind of event stays with the owner until someone decides it is shared.
   Every event type must be in exactly one of PRIVATE, SHARED or the worker's requests (tests/hardening.js checks it). */
const SHARED = ['adjust', 'buy.approve', 'buy.counter', 'buy.decline', 'buy.fulfil', 'decide', 'item.again', 'item.save', 'timer.begin', 'item.skip', 'item.unskip', 'job.grade', 'job.offer', 'job.penalty', 'job.redo', 'job.reject', 'job.terms',
  'job.withdraw', 'offer.clear', 'offer.set', 'tbonus.del', 'tbonus.reset', 'tbonus.set', 'rdisc.del', 'rdisc.reset', 'rdisc.set', 'overdraft.set', 'penalty.mode', 'restr.end', 'restr.go', 'restr.set', 'reward.hold', 'reward.release', 'rule.save', 'loan.pay', 'loan.setup', 'save.close', 'save.pay', 'save.type', 'save.typedel', 'save.until', 'setup', 'theme.save', 'workerpin.set'];
const shared = e => SHARED.includes(e.type);
/* What the worker may read. A restriction scheduled for later stays out of the shared part until it starts. */
function sharedEvents(events, now = new Date()) {
  const start = new Map();
  for (const e of events) if (e.type === 'restr.set') start.set(e.d.id, new Date(e.d.start || e.at));
  // A rule's links to penalties, restrictions and tasks stay with the owner: the worker only needs the warning.
  const bare = e => { if (e.type !== 'rule.save') return e; const { fineId, fineIds, restrIds, taskIds, ...rest } = e.d; return { ...e, d: rest }; };
  return events.filter(e => shared(e) && !(RESTR_EVENTS.includes(e.type) && start.has(e.d.id) && start.get(e.d.id) > now)).map(bare);
}
const unsent = () => { if (db.role === 'owner' && mark() === db.savedMark) return 0; const k = new Set(db.sent); const n = (db.role === 'owner' ? db.events : db.requests).filter(e => !k.has(e.id)).length; return db.role === 'owner' ? Math.max(1, n) : n; };
/* Changes this phone has not got to the other side yet. With the server connected that means the server (a backup file saved by hand
   does not count as sent there); otherwise it is the file or copied text. The header's save icon, the Settings tab's red number and the icon badge all use it. */
const serverOn = () => typeof srvState !== 'undefined' && !!srvState;
const pendingCount = () => (db.role === 'owner' && serverOn() ? (dirtyOwner() ? Math.max(1, unsent()) : 0) : unsent());
const items = kind => [...S.items.values()].filter(i => i.kind === kind && !i.archived);
const jobs = (...st) => [...S.jobs.values()].filter(j => st.includes(j.status)).sort((a, b) => b.at.localeCompare(a.at));
const buys = (...st) => [...S.buys.values()].filter(b => st.includes(b.status)).sort((a, b) => b.at.localeCompare(a.at));

/* ---------- small UI helpers ---------- */
let appVersion = '';
const btn = (label, act, id, cls = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id || '')}">${esc(label)}</button>`;
const STAR = '<svg class="star" viewBox="0 0 24 24" width="18" height="18" role="img" aria-label="Bonus options available"><title>Bonus options available</title><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" fill="currentColor"/></svg>';
const card = (title, badge, body, actions = '', cls = '', star = false) => `<article class="${cls}"><div class="row"><h3>${esc(title)}${star === 'discount' ? STAR.replace(/Bonus options available/g, 'Discount options available') : star ? STAR : ''}</h3>${badge ? `<b class="badge">${esc(badge)}</b>` : ''}</div>${body}${actions ? `<div class="actions">${actions}</div>` : ''}</article>`;
const p = t => (t ? `<p>${esc(t)}</p>` : '');
const section = (title, list, empty) => `<h2>${title}</h2>${list.length ? list.join('') : `<p class="empty">${empty}</p>`}`;

/* A wrong PIN or passphrase: say so, clear that box and put the cursor back in it. The dialog stays open; Cancel closes it. */
function wrong(el, name, msg) {
  alert(msg);
  const box = el.elements.namedItem(name); if (box) { box.value = ''; box.focus(); }
  return false;
}
function form(title, fields, onOk, okLabel = 'Save') {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form><h2>${esc(title)}</h2>${fields.map(f => {
    const v = f.value == null ? '' : f.value;
    if (f.type === 'note') return f.pre ? `<p class="pre">${esc(f.label)}</p>` : p(f.label);
    if (f.type === 'radios') return `<fieldset class="choices"><legend>${esc(f.label)}</legend>${f.options.map(([val, title, tag, sub]) => `<label class="choice"><input type="radio" name="${f.name}" value="${esc(val)}" required><span><b>${esc(title)}</b>${tag ? ` <b class="chip new">${esc(tag)}</b>` : ''}${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`).join('')}</fieldset>`;
    if (f.type === 'checks') return `<fieldset class="choices"><legend>${esc(f.label)}</legend>${f.options.length ? f.options.map(([val, t]) => `<label class="choice"><input type="checkbox" name="${f.name}" value="${esc(val)}"${(f.value || []).includes(val) ? ' checked' : ''}><span><b>${esc(t)}</b></span></label>`).join('') : '<p class="empty">None saved yet. Add them on the Restrictions tab.</p>'}</fieldset>`;
    if (f.type === 'select') return `<label>${esc(f.label)}<select name="${f.name}">${f.options.map(([val, l]) => `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    if (f.type === 'textarea') return `<label>${esc(f.label)}<textarea name="${f.name}" rows="3"${f.required ? ' required' : ''}>${esc(v)}</textarea></label>`;
    if (f.type === 'password') return `<div class="pw"><label>${esc(f.label)}<input name="${f.name}" type="password"${f.digits ? ' inputmode="numeric" pattern="[0-9]*"' : ''} maxlength="200" autocapitalize="none" autocorrect="off" spellcheck="false"${f.required ? ' required' : ''}></label><button type="button" class="quiet" data-reveal="${f.name}" aria-pressed="false">Show</button></div>`;
    const extra = f.type === 'number' ? ` step="${f.step || 1}" inputmode="${f.signed ? 'text' : f.step ? 'decimal' : 'numeric'}"${f.signed ? '' : ' min="0"'} max="1000000"` : ' maxlength="200"';
    return `<label>${esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}"${extra}${f.required ? ' required' : ''}></label>`;
  }).join('')}<div class="actions"><button type="submit">${esc(okLabel)}</button><button type="button" class="quiet" data-close>Cancel</button></div></form>`;
  const el = dlg.querySelector('form');
  /* A handler returns false to keep the dialog open (for example a wrong PIN, so it can be typed again), or a promise that
     settles to false. It can call close() itself before carrying on; a dialog that has since been replaced is left alone. */
  const close = () => { if (el.isConnected && dlg.open) dlg.close(); };
  el.onsubmit = ev => {
    ev.preventDefault();
    const fd = new FormData(el), vals = Object.fromEntries(fd);
    for (const f of fields) if (f.type === 'checks') vals[f.name] = fd.getAll(f.name);
    const r = onOk(vals, el, close);
    if (r && typeof r.then === 'function') {
      const go = el.querySelector('[type=submit]'); if (go) go.disabled = true;
      r.then(v => { if (v !== false) close(); }, e => console.error(e)).finally(() => { if (go) go.disabled = false; });
    } else if (r !== false) close();
  };
  el.querySelectorAll('[data-reveal]').forEach(b => {
    b.onclick = () => {
      const input = el.elements.namedItem(b.dataset.reveal), show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.textContent = show ? 'Hide' : 'Show';
      b.setAttribute('aria-pressed', String(show));
    };
  });
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  dlg.showModal();
  return el;
}

/* ---------- moving updates between phones (always encrypted) ---------- */
let secret = null, ownerSecret = null, busy = false; // each { key, salt }
/* While a file picker or share sheet is open the screen must not be redrawn: the file input the picker belongs to
   would be replaced by a new copy, and the chosen file would go to one that is no longer on the page (the import
   button then does nothing). A redraw that is asked for meanwhile waits until the picker is finished. */
let renderPending = false, busyDog = null;
function setBusy(on) {
  busy = on; clearTimeout(busyDog);
  if (on) busyDog = setTimeout(() => setBusy(false), 90000);   // never stay stuck if the picker reports nothing
  else if (renderPending) { renderPending = false; render(); }
}
Crypt.load().then(k => { secret = k || null; }).catch(() => {});
Crypt.load('owner').then(k => { ownerSecret = k || null; }).catch(() => {});
async function keep(k, name = 'key') {
  if (name === 'owner') ownerSecret = k; else secret = k;
  try { await Crypt.keep(k, name); } catch (e) { alert('The key could not be saved, so you will be asked for the passphrase again next time.'); }
}
async function samePassphrase(passphrase, other) {
  if (!other) return false;
  try { await Crypt.open(await Crypt.derive(passphrase, other.salt), JSON.parse(await Crypt.seal(other, 1))); return true; } catch (e) { return false; }
}
/* which: 'key' = shared with the worker, 'owner' = the owner's devices only */
function choosePassphrase(which, changing) {
  const own = which === 'owner';
  form(own ? (changing ? 'New owner passphrase' : 'Choose your owner passphrase') : (changing ? 'New shared passphrase' : 'Choose a shared passphrase'), [
    ...(changing ? [{ name: 'pin', label: 'Your owner PIN', type: 'password', digits: true, required: true }] : []),
    { type: 'note', label: own ? 'This protects your private half of the owner file and sets up your other devices. Make it different from the shared one and never tell ' + WRK() + '. It cannot be recovered.'
      : 'This is the one ' + WRK() + ' knows. Use four or more random words, tell them face to face, and keep a note of it. It cannot be recovered.' },
    { name: 'a', label: 'Passphrase (12 characters or more)', type: 'password', required: true },
    { name: 'b', label: 'Type it again', type: 'password', required: true }
  ], (f, el, close) => {
    if (f.a.trim().length < 12) { alert('Use at least 12 characters.'); return false; }
    if (f.a !== f.b) { alert('The two do not match.'); return false; }
    return (async () => {
      if (changing && !(await pinOk(f.pin))) return wrong(el, 'pin', 'Wrong PIN. The passphrase has not changed.');
      if (await samePassphrase(f.a, own ? secret : ownerSecret)) { alert('The owner and shared passphrases must be different.'); return false; }
      close();
      await keep(await Crypt.derive(f.a, Crypt.newSalt()), which);
      if (!changing) return alert('Passphrase set. Now tap the button again.');
      db.savedMark = null; save(); render();
      alert('Passphrase changed. Save the owner file now.');
    })();
  }, changing ? 'Change passphrase' : 'Set passphrase');
}

/* ----- the files -----
   Owner file: { shared: what the worker may read, private: the whole owner state }.
   Worker file: that device's requests only. */
const mark = () => JSON.stringify([db.events.map(e => e.id), db.queue.map(q => q.id), db.pin.hash, db.recovery && db.recovery.hash]);
async function ownerFile() {
  syncWarnings();
  const saveId = uid(), history = [...(db.history || []), db.saveId].filter(Boolean).slice(-50);
  const shared_ = { kind: 'update', role: 'owner', pairId: db.pairId, events: sharedEvents(db.events), pending: db.queue, history, saveId };
  const priv = { kind: 'owner', pairId: db.pairId, events: db.events, queue: db.queue, pin: db.pin, recovery: db.recovery, saveId, history };
  const text = JSON.stringify({ app: 'points-pact', v: 3, shared: await Crypt.seal(secret, shared_), private: await Crypt.seal(ownerSecret, priv) });
  const snapshot = mark(), ids = db.events.map(e => e.id);
  return { text, name: ownerFileName(), done: () => { db.saveId = saveId; db.history = history; db.savedMark = snapshot; markSent(ids); } };
}
async function workerFile() {
  if (!db.device) { db.device = uid().slice(-4); save(); }
  const ids = db.requests.map(r => r.id);
  const text = await Crypt.seal(secret, { kind: 'update', role: 'worker', pairId: db.pairId, requests: db.requests });
  return { text, name: workerFileName(), done: () => markSent(ids) };
}
function markSent(ids) { db.sent = ids; db.lastSent = new Date().toISOString(); save(); render(); }
async function deliver(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    setBusy(true);
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name !== 'AbortError') alert('Sharing failed. Please try again.'); return false; }
    finally { setBusy(false); }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return true;
}
function ready() {
  if (db.role === 'worker') { if (!secret) alert('Import ' + OWN() + "'s latest file first, and enter the shared passphrase."); return !!secret; }
  if (!secret) { choosePassphrase('key'); return false; }
  if (!ownerSecret) { choosePassphrase('owner'); return false; }
  return true;
}
async function sendFile() {
  if (!ready()) return;
  const out = await (db.role === 'owner' ? ownerFile() : workerFile());
  if (await deliver(new File([out.text], out.name, { type: 'text/plain' }))) out.done();
}
async function copyText() {
  if (!ready()) return;
  const out = await (db.role === 'owner' ? ownerFile() : workerFile());
  try { await navigator.clipboard.writeText(out.text); out.done(); alert('Copied. Paste it into a message.'); }
  catch (e) { form('Copy this text', [{ name: 't', label: 'Select all, then copy', type: 'textarea', value: out.text }], () => {}, 'Done'); }
}

/* Decrypt with a saved key if it fits, otherwise ask for the passphrase. */
function unlockBox(text, saved, title, then) {
  let box;
  try { box = JSON.parse(text); } catch (e) { box = null; }
  if (!box || box.app !== 'points-pact' || box.v !== 2 || typeof box.salt !== 'string' || typeof box.iv !== 'string' || typeof box.data !== 'string') return alert('That is not a complete Task Track file.');
  if (saved && saved.salt === box.salt) {
    return Crypt.open(saved, box).then(m => then(m, saved), () => alert('This file is damaged or has been altered, so it was not imported.'));
  }
  form(title, [{ name: 'a', label: 'Passphrase', type: 'password', required: true }], (f, el, close) => (async () => {
    let k, m;
    try { k = await Crypt.derive(f.a, box.salt); m = await Crypt.open(k, box); }
    catch (e) { return wrong(el, 'a', 'Wrong passphrase, or the file has been altered.'); }
    close();
    then(m, k);
  })(), 'Unlock');
}
function receive(text, mode) {
  let box;
  text = updateText(text) || String(text || '').trim();   // ignore any words around the update
  try { box = JSON.parse(text); } catch (e) { return alert('That is not a complete Task Track file.'); }
  if (box && box.app === 'points-pact' && box.v === 3) {
    if (mode === 'owner' || (db && db.role === 'owner')) {
      return unlockBox(box.private, ownerSecret, 'Enter your owner passphrase', (m, k) => loadOwner(m, k, box.shared));
    }
    return unlockBox(box.shared, secret, 'Enter the shared passphrase', (m, k) => apply(m, k, mode));
  }
  // a backup saved by an earlier version can still set up an owner device
  if (mode === 'owner') return unlockBox(text.trim(), null, 'Enter the owner backup passphrase', (m, k) => apply(m, k, 'restore'));
  if (!db || db.role !== 'owner') return alert("Choose the owner's file, " + ownerFileName() + '.');
  return unlockBox(text.trim(), secret, 'Enter the shared passphrase', (m, k) => apply(m, k, mode));
}
/* Owner: take the whole state from the owner file (another device saved it). */
function loadOwner(m, k, sharedText) {
  const list = (a, ok) => Array.isArray(a) && a.every(ok);
  if (!m || m.kind !== 'owner' || typeof m.pairId !== 'string' || !list(m.events, L.validEvent) || !list(m.queue, L.validRequest) || !list(m.history, h => typeof h === 'string') || !m.pin) return alert('That is not a Task Track owner file.');
  if (db) {
    if (m.pairId !== db.pairId) return alert('This file belongs to a different owner and worker pair' + typeNote(m.events) + ', so it was not loaded.');
    const dirty = mark() !== db.savedMark;
    if (m.saveId === db.saveId && !dirty) return alert('Already up to date.');
    const newer = !!db.saveId && (m.saveId === db.saveId || m.history.includes(db.saveId));
    if ((dirty || !newer) && !confirm('Loading this file will throw away changes on this phone that are not in it (it may be older than what you have). Load it anyway?')) return;
  }
  const samePin = !!db && db.pin.hash === m.pin.hash;
  db = { role: 'owner', pairId: m.pairId, events: m.events, queue: m.queue, pin: m.pin, recovery: m.recovery, saveId: m.saveId, history: m.history, sent: m.events.map(e => e.id) };
  if (!samePin) unlocked = false;
  db.savedMark = mark();
  keep(k, 'owner'); save(); tab = null; render();
  return unlockBox(sharedText, secret, 'Now enter the shared passphrase', (_, sk) => { if (!secret || secret.salt !== sk.salt) keep(sk); alert('This device now matches the owner file.'); if (typeof noteLoaded === 'function') noteLoaded(); });
}
function apply(m, k, mode) {
  const bad = () => alert('That is not the right kind of Task Track file.');
  if (!m || typeof m.pairId !== 'string') return bad();
  const list = (a, ok) => Array.isArray(a) && a.every(ok);
  if (mode === 'restore') {
    if (db || m.kind !== 'backup' || m.role !== 'owner' || !list(m.events, L.validEvent) || !list(m.queue, L.validRequest) || !m.pin) return bad();
    db = { role: 'owner', pairId: m.pairId, events: m.events, queue: m.queue, pin: m.pin, recovery: m.recovery, sent: [] };
    save(); tab = null; return render();
  }
  if (m.kind !== 'update') return bad();
  if (mode === 'reconcile-keep' || mode === 'reconcile-drop') return reconcile(m, k, mode === 'reconcile-keep');
  if (db && m.pairId !== db.pairId) return alert('This file belongs to a different owner and worker pair' + typeNote(m.events) + ', so it was not imported.');

  if (db && db.role === 'owner') {
    // Only requests are ever read from the worker. Anything else is ignored.
    if (m.role !== 'worker' || !Array.isArray(m.requests)) return bad();
    const seen = new Set([...S.decided, ...db.queue.map(q => q.id)]);
    const fresh = m.requests.filter(r => L.validRequest(r) && !seen.has(r.id)).map(r => ({ id: r.id, at: r.at, type: r.type, d: r.d }));
    db.queue.push(...fresh);
    S = L.build(db.events, db.queue);
    const auto = autoApprove(fresh);
    const rest = fresh.filter(r => queued(r.id)).length;
    if (!secret) keep(k);
    save(); if (!autoSync && rest) tab = 'Inbox'; render();
    return alert(rest ? `${rest} request${rest === 1 ? '' : 's'} waiting for your approval.` : auto ? 'Updates from ' + WRK() + ' have been recorded.' : fresh.length ? 'Nothing new to approve.' : 'No new requests.');
  }
  if (m.role !== 'owner' || !list(m.events, L.validEvent)) return bad();
  if (db) {
    const incoming = new Set(m.events.map(e => e.id));
    if (!db.events.every(e => incoming.has(e.id))) return alert('That file is older than what you already have, so it was not imported.');
  }
  const first = !db;
  if (first) db = { role: 'worker', pairId: m.pairId, events: [], requests: [], sent: [] };
  const before = L.build(db.events);
  const oldPin = JSON.stringify(L.build(db.events).workerPin);
  db.events = m.events;
  if (JSON.stringify(L.build(db.events).workerPin) !== oldPin) unlocked = false;
  const decided = L.build(db.events).decided;
  db.requests = db.requests.filter(r => !decided.has(r.id));
  db.others = (m.pending || []).filter(L.validRequest);
  const told = first ? '' : noteOutcomes(before, L.build(db.events));
  keep(k); save(); render();
  if (typeof noteLoaded === 'function') noteLoaded();
  alert('Updated from ' + OWN() + '.' + (told ? '\n' + told : ''));
}
/* Worker: tell them what the owner has decided about their purchases since the last sync. */
const OUTCOME = { approved: 'Approved', delivered: 'Approved', declined: 'Declined', countered: 'New price suggested' };
const news = () => (db.news || []).map(id => S.buys.get(id)).filter(b => b && OUTCOME[b.status]);
function noteOutcomes(before, after) {
  const fresh = [...after.buys.values()].filter(b => OUTCOME[b.status] && OUTCOME[(before.buys.get(b.id) || {}).status] !== OUTCOME[b.status]);
  db.news = [...new Set([...(db.news || []), ...fresh.map(b => b.id)])];
  const lines = fresh.map(b => `\n${OUTCOME[b.status]}: ${b.title} (${b.cost} pts)`);
  const now = new Date();
  for (const r of after.restrs.values()) {
    const was = before.restrs.get(r.id);
    if (!was && L.restrStatus(r, now) === 'active') lines.push(`\nNew restriction: ${r.title}${r.end ? ` (until ${when(r.end)})` : ''}`);
    else if (was && r.lifted && !was.lifted) lines.push(`\nRestriction lifted early: ${r.title}`);
  }
  for (const x of after.refused.slice(before.refused.length)) if (x.restrId) lines.push(`\nRequest turned down: ${x.what}${x.reason ? ` (${x.reason})` : ''}`);
  return lines.join('');
}
/* Worker: everything waiting for the owner, from this device or (via the owner file) another. */
const waiting = () => [...new Map([...(db.others || []), ...db.requests].map(r => [r.id, r])).values()].sort((a, b) => a.at.localeCompare(b.at));
/* Worker: replace everything with the owner's copy, even if it is older
   (for example after the owner restored a backup) or newly set up. */
function reconcile(m, k, keepWaiting) {
  if (db.role !== 'worker' || m.role !== 'owner' || !Array.isArray(m.events) || !m.events.every(L.validEvent)) return alert('Choose ' + OWN() + "'s file, " + ownerFileName() + '.');
  const newPair = m.pairId !== db.pairId;
  if (newPair && !confirm('This file is from a different owner setup' + typeNote(m.events) + '. Replace everything on this phone with it? Waiting requests will be removed.')) return;
  const record = L.build(m.events), waiting_ = [];
  if (keepWaiting && !newPair) {
    // keep only requests that still make sense against the owner's record, in order
    for (const r of db.requests) if (!record.decided.has(r.id) && L.can(L.preview(m.events, waiting_), r)) waiting_.push(r);
  }
  const removed = db.requests.length - waiting_.length;
  const told = newPair ? '' : noteOutcomes(L.build(db.events), record);
  if (newPair) db.news = [];
  if (JSON.stringify(L.build(db.events).workerPin) !== JSON.stringify(record.workerPin)) unlocked = false;
  db.pairId = m.pairId; db.events = m.events; db.requests = waiting_; db.sent = db.sent.filter(id => waiting_.some(r => r.id === id));
  db.others = (m.pending || []).filter(L.validRequest);
  keep(k); save(); tab = null; render();
  alert(`Now matching ${OWN()}. Points: ${record.balance}. Requests still waiting: ${waiting_.length}. Removed: ${removed}.` + (told ? '\n' + told : ''));
}
// The input has to be part of the page: iPhone Safari can ignore a detached one.
async function readPicked(f, mode) {
  if (!f) return;
  if (f.size > 4e6) return alert('That file is too large.');
  let text;
  try { text = await f.text(); } catch (e) { return alert('The file could not be read. In the Files app, open the shared folder and wait for it to download, then try again.'); }
  receive(text, mode);
}
/* Buttons that open the file chooser are real file inputs the person taps directly.
   iPhone Safari is far more reliable with that than with a script calling click(). */
const fileBtn = (label, mode = '', cls = '') => `<label class="filebtn ${cls}">${esc(label)}<input type="file" data-pick="${esc(mode)}"></label>`;
document.addEventListener('click', e => { if (e.target.dataset && e.target.dataset.pick !== undefined) setBusy(true); }, true);
document.addEventListener('cancel', e => { if (e.target.dataset && e.target.dataset.pick !== undefined) setTimeout(() => setBusy(false), 500); }, true);
document.addEventListener('change', e => {
  const i = e.target; if (!i.dataset || i.dataset.pick === undefined) return;
  const f = i.files[0], mode = i.dataset.pick || undefined; i.value = '';
  setBusy(false);   // the chooser has closed and the file is in hand, so redraws are safe again
  readPicked(f, mode);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && busy) setTimeout(() => setBusy(false), 3000); });
// Used where the choice comes from a form (the reconcile dialog), so no button can be tapped directly.
function pickFile(mode) {
  const old = document.getElementById('picker'); if (old) old.remove();
  const i = document.createElement('input');
  i.type = 'file'; i.id = 'picker';
  i.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(i);
  setBusy(true);
  i.addEventListener('cancel', () => { setTimeout(() => setBusy(false), 500); i.remove(); });
  i.addEventListener('change', () => { setBusy(false); const f = i.files[0]; i.remove(); readPicked(f, mode); });
  i.click();
}
// Opens the paste box and, if the clipboard already holds a Task Track update, fills it in. Anything else on the
// clipboard is left alone, so a copied password never lands in the box. iPhones may ask to allow the paste first.
// An owner file (v 3) or a worker's changes (v 2), even with other text around it, as can happen when it is copied out of a message.
const updateText = t => { const s = String(t || ''), a = s.indexOf('{'), z = s.lastIndexOf('}'); if (a < 0 || z < a) return ''; const j = s.slice(a, z + 1);
  try { const b = JSON.parse(j); return b && b.app === 'points-pact' && (b.v === 3 || (b.v === 2 && typeof b.data === 'string')) ? j : ''; } catch (e) { return ''; } };
const looksLikeUpdate = t => !!updateText(t);
function pasteBox(mode) {
  const el = form('Paste an update', [{ name: 't', label: 'Paste the text you were sent', type: 'textarea', required: true }], f => { setTimeout(() => receive(f.t, mode), 0); }, 'Import');
  const box = el && el.querySelector('textarea');
  if (box && navigator.clipboard && navigator.clipboard.readText) {
    navigator.clipboard.readText().then(t => { const u = updateText(t); if (!box.value && box.isConnected && u) { box.value = u; box.dispatchEvent(new Event('input', { bubbles: true })); } }).catch(() => {});
  }
}

/* ---------- forms ---------- */
function itemForm(kind, id, preset, after) {
  const i = preset || S.items.get(id) || {};
  const task = kind === 'task';
  form(`${id ? 'Edit' : 'New'} ${kind}`, [
    { name: 'title', label: 'Name', value: i.title, required: true },
    { name: 'details', label: task ? 'What does "done properly" look like?' : 'Details', type: 'textarea', value: i.details },
    { name: 'points', label: task ? 'Points earned' : 'Points cost', type: 'number', value: i.points, required: true },
    { name: 'repeat', label: 'How often', type: 'select', value: task && L.needs(i) > 1 ? 'custom' : i.repeat || 'once', options: task ? [...repeatOptions(kind), ['custom', 'Custom (several times in a period)']] : repeatOptions(kind) },
    ...(task ? [
      { name: 'reps', label: 'Custom: how many times is it needed (1 to 99)?', type: 'number', value: L.needs(i) > 1 ? L.needs(i) : 2 },
      { name: 'per', label: 'Custom: in each', type: 'select', value: REPEATING_FOR_CUSTOM.includes(i.repeat) ? i.repeat : 'weekly', options: [['daily', 'Day'], ['weekly', 'Week (Monday to Sunday)'], ['monthly', 'Month']] }
    ] : []),
    { name: 'duration', label: 'Timer length (optional, e.g. 1h 30m; blank = no timer)', type: 'text', value: L.fmtDuration(i.secs || 0) },
    { name: 'mode', label: 'When does the timer start?', type: 'select', value: i.mode || 'worker', options: [['worker', `${S.workerName} chooses when to start it`], ['fixed', 'At a fixed time of day']] },
    { name: 'fixedAt', label: 'Fixed start time (only if fixed)', type: 'time', value: i.fixedAt || '' },
    { type: 'note', label: 'Either way you can start it yourself, at any time, from its card once it is taken on.' },
    ...groupFields(items(kind), i.group)
  ], f => {
    const secs = L.parseDuration(f.duration);
    if (secs === null) { alert(DUR_HELP + ' Or leave it blank for no timer.'); return false; }
    if (secs > 0 && f.mode === 'fixed' && !f.fixedAt) { alert('Choose the fixed start time, or let ' + WRK() + ' choose.'); return false; }
    let repeat = f.repeat, reps = 1;
    if (task && repeat === 'custom') {
      reps = Number(f.reps);
      if (!Number.isInteger(reps) || reps < 1 || reps > 99) { alert('Say how many times it is needed, as a whole number from 1 to 99.'); return false; }
      repeat = f.per;
    }
    if (after) after();
    emit('item.save', { id: id || uid(), kind, title: f.title.trim(), details: f.details.trim(), points: f.points, repeat, times: reps, secs, minutes: Math.ceil(secs / 60), mode: f.mode, fixedAt: secs > 0 && f.mode === 'fixed' ? f.fixedAt : '', group: pickGroup(f, items(kind)) });
  });
}
function gradeForm(j, done, editTitle) {
  const marks = [100, 90, 75, 50, 25, 0].map(n => [n, n + '%']);
  const el = form(`Rank: ${j.title}`, [
    ...(editTitle ? [{ name: 'title', label: 'Task name', value: j.title, required: true }] : []),
    { name: 'base', label: 'Points for full marks', type: 'number', value: j.points, required: true },
    { name: 'accuracy', label: 'Accuracy', type: 'select', value: 100, options: marks },
    { name: 'completeness', label: 'Completeness', type: 'select', value: 100, options: marks },
    ...(L.earnBlock(S, j.sentAt || j.at || new Date()) ? [{ type: 'note', label: `\u201c${L.earnBlock(S, j.sentAt || j.at || new Date()).title}\u201d stops ${WRK()} earning points, and it was active when this was done, so it will earn 0 points whatever you enter.` }] : L.locked(S, j.sentAt || j.at || new Date()) ? [{ type: 'note', label: `Penalty mode was on when this was done, so it will earn 0 points whatever you enter.` }] : []),
    { name: 'award', label: 'Points to award (you can override)', type: 'number', value: j.points, required: true },
    ...(j.bonuses || []).flatMap(b => [{ type: 'note', label: `${WRK()} took the bonus \u201c${b.title}\u201d (+${pts(b.points)} extra).${b.note ? ' Conditions: ' + b.note : ''}` },
      { name: 'bonus_' + b.id, label: `How much of \u201c${b.title}\u201d was done?`, type: 'select', value: 100, options: [100, 90, 75, 50, 25, 0].map(n => [n, `${n}%: ${pts(Math.round(b.points * n / 100))} of ${pts(b.points)}`]) }]),
    { name: 'feedback', label: 'Feedback (optional)', type: 'textarea' }
  ], f => done({ accuracy: +f.accuracy, completeness: +f.completeness, award: +f.award, feedback: f.feedback, ...((j.bonuses || []).length ? { bonusPct: Object.fromEntries(j.bonuses.map(b => [b.id, +f['bonus_' + b.id]])) } : {}) }, f.title && f.title.trim()), 'Award points');
  el.addEventListener('input', e => { if (['base', 'accuracy', 'completeness'].includes(e.target.name)) el.elements.award.value = L.award(+el.elements.base.value, +el.elements.accuracy.value, +el.elements.completeness.value); });
}
const pinOk = async pin => (await pinHash(pin, db.pin.salt)) === db.pin.hash;
const tidy = code => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
async function newRecoveryCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => chars[n % 32]).join('');
  const salt = uid();
  db.recovery = { salt, hash: await pinHash(code, salt) };
  save();
  form('Your recovery code', [{ type: 'note', label: code.match(/.{4}/g).join('-') },
    { type: 'note', label: 'Write this down and keep it away from ' + WRK() + '. It resets a forgotten PIN and is not shown again. Any older code no longer works.' }], () => {}, 'I have written it down');
}
async function setPin(pin) {
  const salt = uid();
  db.pin = { salt, hash: await pinHash(pin, salt) };
  save();
}
const newPinFields = [{ name: 'a', label: 'New PIN (6 or more digits)', type: 'password', digits: true, required: true }, { name: 'b', label: 'Type it again', type: 'password', digits: true, required: true }];
function checkNewPin(f) {
  if (!/^\d{6,}$/.test(f.a)) { alert('Use at least 6 digits.'); return false; }
  if (f.a !== f.b) { alert('The two PINs do not match.'); return false; }
  return true;
}
const currentPin = () => (db.role === 'owner' ? db.pin : S.workerPin);
async function pinHash(pin, salt) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join('');
}
const termFields = j => [
  { name: 'due', label: 'Deadline (optional)', type: 'datetime-local', value: j.due },
  { name: 'mandatory', label: 'Mandatory? (cannot be declined or given up)', type: 'select', value: j.mandatory ? 'yes' : 'no', options: [['no', 'No'], ['yes', 'Yes, mandatory']] },
  { name: 'penalty', label: 'Points deducted if not done by the deadline (0 for none)', type: 'number', value: j.penalty || 0 }
];
function penaltyOk(f) {
  const n = Number(f.penalty || 0);
  if (!Number.isInteger(n) || n < 0) { alert('The deduction must be a whole number, 0 or more.'); return false; }
  if (n > 0 && (f.mandatory !== 'yes' || !f.due)) { alert('A deduction needs a mandatory task with a deadline.'); return false; }
  return true;
}
function dueOk(due) {
  if (!due || new Date(due) > new Date()) return true;
  alert('That deadline has already passed.'); return false;
}
const when = s => new Date(s).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...(new Date(s).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
const OPEN = ['offered', 'accepted', 'redo'];
const overdue = j => !!j.due && OPEN.includes(j.status) && new Date(j.due) < new Date();
const late = (due, sentAt) => !!due && !!sentAt && new Date(sentAt) > new Date(due);
/* mandatory first, then the nearest deadline */
const urgent = list => [...list].sort((a, b) => (b.mandatory - a.mandatory) || (a.due || '9').localeCompare(b.due || '9'));
function dueLine(j, sentAt) {
  if (!j.due) return '';
  const flag = overdue(j) ? ' · OVERDUE' : (late(j.due, sentAt) ? ' · done late' : '');
  const owner = db.role === 'owner';
  // the worker hears nothing about a deduction until the owner has confirmed it
  const fine = j.fined ? `<p class="late">${pts(j.fined)} deducted</p>`
    : j.fined === 0 ? (owner ? '<p>Penalty waived</p>' : '')
    : owner && j.penaltyDue ? `<p class="late">Penalty of ${pts(j.penalty)} awaiting your confirmation</p>`
    : j.mandatory && j.penalty && OPEN.includes(j.status) && !overdue(j) ? `<p class="late">Miss this and lose ${pts(j.penalty)}</p>` : '';
  return `<p class="${flag ? 'late' : 'due'}">Due ${esc(when(j.due))}${flag}</p>` + fine;
}
const tag = '<span class="tag">MANDATORY</span>';
const timesField = { name: 'times', label: 'Number of times (1 to 20)', type: 'number', value: 1, required: true };
function times(f) {
  const n = Number(f.times);
  if (Number.isInteger(n) && n >= 1 && n <= 20) return n;
  alert('Enter a whole number from 1 to 20.'); return 0;
}
/* Owner: set a missed task again. The worker sees it as a new item. */
function resend(id) {
  const j = S.jobs.get(id), item = S.items.get(j.taskId);
  form(`Send again: ${j.title}`, [
    { type: 'note', label: 'It appears to ' + WRK() + ' as a new mandatory task. Cancel if you do not want to send it again.' },
    { name: 'due', label: 'New deadline', type: 'datetime-local', required: true },
    { name: 'penalty', label: 'Points deducted if missed (0 for none)', type: 'number', value: j.penalty || 0 },
    { name: 'note', label: 'Note (optional)', type: 'textarea' }
  ], f => {
    if (!dueOk(f.due) || !penaltyOk({ ...f, mandatory: 'yes' })) return false;
    emit('job.offer', { jobId: uid(), replaces: id, taskId: j.taskId, title: j.title, points: j.points, period: item ? L.periodKey(item.repeat, new Date()) : j.period, note: f.note, due: f.due, mandatory: true, penalty: +f.penalty || 0 });
  }, 'Send again');
}
const acts = {
  newBonus: () => bonusForm(), editBonus: id => bonusForm(id),
  restrHide: id => emit('restr.hide', { id }),
  restrShow: id => emit('restr.show', { id }),
  restrToggle: () => { showHiddenRestr = !showHiddenRestr; render(); },
  restrPurge: id => { const r = S.restrs.get(id); if (r && confirm(`Delete "${r.title}" from the history for good? This cannot be undone. Any points it moved stay as they are.`)) emit('restr.purge', { id }); },
  histHide: id => emit('hist.hide', { id }),
  histShow: id => emit('hist.show', { id }),
  histToggle: () => { showHidden = !showHidden; render(); },
  delBonus: id => { const x = S.bonuses.get(id); if (confirm(`Delete "${x.title}" from the list? Points already given are kept.`)) emit('bonus.save', { ...x, deleted: true }); },
  giveBonus: id => {
    const x = S.bonuses.get(id);
    form(`Give: ${x.title}`, [
      { type: 'note', label: `${pts(x.points)} will be added for ${S.workerName}. Balance now: ${S.balance}.` },
      { name: 'note', label: 'Message (optional, ' + WRK() + ' will see it)' }
    ], f => emit('adjust', { amount: x.points, reason: `Bonus: ${x.title}${f.note.trim() ? ` (${f.note.trim()})` : ''}` }), `Add ${pts(x.points)}`);
  },
  penaltyMode: () => { if (!L.locked(S, new Date())) penaltyModeForm(); else if (confirm('Turn penalty mode off now?')) emit('penalty.mode', { until: '' }); },
  penaltyUntil: () => penaltyModeForm(),
  newFine: () => fineForm(), editFine: id => fineForm(id), dupFine: id => { const x = S.fines.get(id); fineForm(null, { ...x, title: copyName(x.title) }); },
  newRestrTpl: () => restrTplForm(), editRestrTpl: id => restrTplForm(id), dupRestrTpl: id => { const x = S.restrList.get(id); restrTplForm(null, { ...x, title: copyName(x.title) }); },
  dupItem: id => { const x = S.items.get(id); itemForm(x.kind, null, { ...x, title: copyName(x.title) }); },
  delRestrTpl: id => { const x = S.restrList.get(id); if (confirm(`Delete "${x.title}" from the saved list? Restrictions already running carry on.`)) emit('restr.save', { ...x, deleted: true }); },
  startRestr: id => startRestriction(S.restrList.get(id)),
  oneOffRestr: () => startRestriction({ title: '', details: '', secs: 0 }, { oneOff: true }),
  editRestr: id => editRestriction(id),
  endRestr: id => { const r = S.restrs.get(id), up = L.restrStatus(r, new Date()) === 'upcoming'; if (confirm(up ? `Cancel the scheduled restriction "${r.title}"?` : `End "${r.title}" now?`)) emit('restr.end', { id }); },
  liftAsk: id => liftAsk(id),
  saveNow: async () => {
    if (!db || !S || !pendingCount()) return;
    if (serverOn()) {   // connected: save to the server now
      net.problem = ''; await syncNow(true); render();
      if (net.problem) alert(net.problem); else if (!pendingCount()) toast('Saved to the server.');
      return;
    }
    await (saveMode() === 'copy' ? copyText() : sendFile());
    render();   // the count and the greyed-out state follow straight away
  },
  sound: () => { setSoundPref(!soundPref()); if (soundPref()) playSound('start', true); render(); },
  soundTest: kind => playSound(kind, true),
  badge: async () => {
    if (badgePref()) { setBadgePref(false); badgeLast = -1; try { navigator.clearAppBadge && navigator.clearAppBadge(); } catch (e) {} return render(); }
    if (!('setAppBadge' in navigator) || !('Notification' in window)) return alert('This phone or browser cannot show an icon badge. On an iPhone, add Task Track to the Home Screen (iOS 16.4 or later) and open it from there.');
    let ok = Notification.permission === 'granted';
    if (!ok) { try { ok = (await Notification.requestPermission()) === 'granted'; } catch (e) { ok = false; } }
    if (!ok) return alert('Notifications are not allowed for Task Track, so the badge cannot be shown. Allow them in Settings > Notifications, then try again.');
    setBadgePref(true); badgeLast = -1; updateBadge(); render();
  },
  beginTimer: id => {   // owner: start a task's or reward's timer now, whatever its start setting
    const x = S.jobs.get(id) || S.buys.get(id);
    if (x && confirm(`Start the ${dur(x)} timer for "${x.title}" now? It cannot be stopped once it is running.`)) emit('timer.begin', S.jobs.has(id) ? { jobId: id } : { buyId: id });
  },
  startTimer: id => {
    const x = S.jobs.get(id) || S.buys.get(id);
    if (confirm(`Start the ${dur(x)} timer for "${x.title}" now? It cannot be stopped once it is running.`)) ask('item.start', S.jobs.has(id) ? { jobId: id } : { buyId: id });
  },
  reqLift: id => reqLift(id),
  delFine: id => { const x = S.fines.get(id); if (confirm(`Delete "${x.title}" from the list? Past deductions are kept.`)) emit('fine.save', { ...x, deleted: true }); },
  applyFine: id => applyPenalty(S.fines.get(id)),
  ruleBreak: id => {
    const r = S.rules.get(id);
    form(`Tell ${OWN()} you broke: ${r.title}`, [
      { type: 'note', label: `Owning up yourself can mean a smaller penalty, but it is ${OWN()}'s decision. Nothing changes until ${OWN()} has seen this.` },
      { name: 'details', label: 'How was the rule broken?', type: 'textarea', required: true }
    ], f => {
      const details = f.details.trim();
      if (!details) { alert('Say how the rule was broken, so ' + OWN() + ' can decide.'); return false; }
      ask('rule.break', { breakId: uid(), ruleId: id, title: r.title, details: details.slice(0, 2000) });
    }, 'Send to ' + OWN());
  },
  breach: id => { const r = S.rules.get(id); applyPenalty(ruleLink(r), r); },
  penalty: id => {
    const j = S.jobs.get(id);
    form(`Deduct and close: ${j.title}`, [
      { type: 'note', label: 'Import ' + WRK() + '\'s latest file first, in case it was done in time. This closes the task. ' + WRK() + ' sees it after your next update.' },
      { name: 'amount', label: 'Points to deduct', type: 'number', value: j.penalty, required: true }
    ], f => {
      const n = Number(f.amount);
      if (!Number.isInteger(n) || n < 1) { alert('Enter a whole number of 1 or more, or use Waive.'); return false; }
      emit('job.penalty', { jobId: id, amount: n, close: true });
      setTimeout(() => resend(id), 0);
    }, 'Deduct points');
  },
  waive: id => { if (confirm('Waive the penalty and close this task? No points will be deducted.')) { emit('job.penalty', { jobId: id, amount: 0, close: true }); resend(id); } },
  closeFailed: id => { if (confirm('Close this task as failed?')) { emit('job.penalty', { jobId: id, amount: 0, close: true }); resend(id); } },
  newTheme: () => themeForm(), editTheme: id => themeForm(id),
  delTheme: id => { const t = S.themes.get(id); if (confirm(`Delete the theme "${t.title}" and its ${rulesIn(id).length} item(s)?`)) emit('theme.save', { ...t, deleted: true }); },
  newRule: id => ruleForm(id), editRule: id => ruleForm(null, id),
  delRule: id => { const r = S.rules.get(id); if (confirm(`Delete "${r.title}"?`)) emit('rule.save', { ...r, deleted: true }); },
  tab: id => { tab = id; render(); window.scrollTo(0, 0); },
  dueGo: id => { taskFilter = id; tab = 'Tasks'; render(); window.scrollTo(0, 0); },
  taskFilter: id => { taskFilter = taskFilter === id ? '' : id; render(); },
  newTask: () => itemForm('task'), newReward: () => itemForm('reward'),
  edit: id => itemForm(S.items.get(id).kind, id),
  archive: id => { const i = S.items.get(id); if (confirm(`Remove "${i.title}" from the list? Past history is kept.`)) emit('item.save', { ...i, archived: true }); },
  offer: id => {
    const i = S.items.get(id), o = S.offers.get(id) || {}, reward = i.kind !== 'task', word = reward ? 'discount' : 'bonus';
    form(reward ? `Discount: ${i.title}` : `Bonus: ${i.title}`, [
      { type: 'note', label: `Normally ${pts(i.points)}. The ${word} ends by itself after the last day, or sooner if you set a limit.${reward ? '' : ` A task taken at the bonus price keeps it, and counts towards the limit while it is open.`}` },
      { name: 'points', label: reward ? 'Points cost during discount' : 'Points earned during bonus', type: 'number', value: o.points, required: true },
      { name: 'from', label: 'First day', type: 'date', value: o.from || today(), required: true },
      { name: 'to', label: 'Last day', type: 'date', value: o.to || today(), required: true },
      { name: 'max', label: reward ? 'Most purchases at the discount (0 = no limit)' : 'Most times at the bonus price (0 = no limit)', type: 'number', value: o.max || 0, required: true }
    ], f => {
      if (f.to < f.from) { alert('The last day is before the first day.'); return false; }
      if (!(Number.isInteger(+f.max) && +f.max >= 0)) { alert(`Enter a whole number of ${reward ? 'purchases' : 'times'}, or 0 for no limit.`); return false; }
      emit('offer.set', { itemId: id, ...f, max: +f.max });
    });
  },
  endOffer: id => emit('offer.clear', { itemId: id }),
  hold: id => form(`Make unavailable: ${S.items.get(id).title}`, [
    { type: 'note', label: WRK() + ' cannot ask to buy it until then. It comes back by itself. Send an update so they see the change.' },
    { name: 'until', label: 'Available again from', type: 'datetime-local', required: true }
  ], f => {
    if (!(new Date(f.until) > new Date())) { alert('Choose a date and time in the future.'); return false; }
    emit('reward.hold', { itemId: id, until: new Date(f.until).toISOString() });
  }),
  release: id => emit('reward.release', { itemId: id }),
  /* A task for this once only: it goes straight to the worker and is not added to the task list. */
  quickTask: () => form(`One-off task for ${S.workerName}`, [
    { type: 'note', label: 'This is not saved to your task list.' },
    { name: 'title', label: 'Task', required: true },
    { name: 'note', label: 'Details', type: 'textarea' },
    { name: 'points', label: 'Points earned', type: 'number', required: true },
    ...termFields({})
  ], f => {
    if (!f.title.trim()) return false;
    if (!dueOk(f.due) || !penaltyOk(f)) return false;
    emit('job.offer', { jobId: uid(), title: f.title.trim(), points: +f.points, period: 'once', note: f.note.trim(), due: f.due, mandatory: f.mandatory === 'yes', penalty: +f.penalty || 0 });
  }, 'Send to ' + WRK()),
  randomTask: () => pickRandom(),
  randomNext: () => pickRandom(),
  randomClose: () => { randomPick = null; render(); },
  /* Give the suggested task now: mandatory unless changed, so it goes straight to In progress for the worker. */
  randomAssign: id => {
    const i = S.items.get(id);
    form(`Assign now: ${i.title}`, [{ type: 'note', label: `${WRK()} is asked to start this straight away. As a mandatory task it goes straight to their To do list as in progress, and cannot be declined or given up.` },
      ...termFields({ mandatory: true }), { name: 'note', label: 'Message', type: 'textarea', value: 'Please start this now.' }], f => {
      if (!dueOk(f.due) || !penaltyOk(f)) return false;
      emit('job.offer', { jobId: uid(), taskId: id, points: L.price(S, i, today()).points, period: L.periodKey(i.repeat, new Date()), note: f.note, due: f.due, mandatory: f.mandatory === 'yes', penalty: +f.penalty || 0 });
      randomPick = null;
    }, 'Assign');
  },
  assign: id => {
    const i = S.items.get(id);
    form(`Assign to ${S.workerName}: ${i.title}`, [...termFields({}), { name: 'note', label: 'Message (optional)', type: 'textarea' }], f => {
      if (!dueOk(f.due) || !penaltyOk(f)) return false;
      emit('job.offer', { jobId: uid(), taskId: id, points: L.price(S, i, today()).points, period: L.periodKey(i.repeat, new Date()), note: f.note, due: f.due, mandatory: f.mandatory === 'yes', penalty: +f.penalty || 0 });
    }, 'Assign');
  },
  /* The owner records work that has already been done. There is nothing to assign or approve: it goes through
     the same two steps as a worker's logged task (log, then rank) in one go, so the task closes with its points. */
  /* The owner wants a repeating task done again in the same period. The earlier approval stops counting; points already given stay. */
  again: id => {
    const i = S.items.get(id), [now] = PERIOD[i.repeat] || ['this period'];
    form(`Do this again: ${i.title}`, [
      { type: 'note', label: `${WRK()} will need to do this again ${now}, and it follows the usual rules: if it is not done by the end of the period it becomes overdue. Points already given for it stay as they are; change them under Points if you want to.` },
      { name: 'comment', label: 'Comment for ' + WRK() + ' (optional): why it needs doing again', type: 'textarea' }
    ], f => emit('item.again', { taskId: id, comment: f.comment.trim() }), 'Do this again');
  },
  /* Not needed this period: it does not go overdue, and the next period starts afresh. */
  skip: id => { const i = S.items.get(id), [now] = PERIOD[i.repeat] || ['this period']; if (confirm(`Skip "${i.title}" ${now}? It will not be needed ${now} and will not go overdue. It is needed again from the next period. You can change your mind with Required again.`)) emit('item.skip', { itemId: id }); },
  unskip: id => emit('item.unskip', { itemId: id }),
  /* A task was not done in time: pick penalties, then say how long any restrictions last. */
  missed: id => {
    const i = S.items.get(id), list = fines();
    if (!list.length) return alert('Add some penalties first, on the Penalties tab. Then you can pick them here.');
    const tasksOf = f => (f.taskIds || []).map(t => S.items.get(t)).filter(t => t && !t.archived);
    const label = f => `${f.title} (${fineWhat(f)})`;
    form(`Missed: ${i.title}`, [
      { type: 'note', label: `Choose one or more penalties for not doing this in time. Points come off ${WRK()}'s balance, any restrictions start now, and any tasks are given to ${WRK()} as mandatory. You can set how long each restriction lasts next. A restriction from a penalty that gives tasks lasts until you confirm the tasks are done.` },
      { name: 'picked', label: 'Penalties to apply', type: 'checks', value: [], options: list.map(f => [f.id, label(f)]) },
      { name: 'note', label: 'Note (optional, ' + WRK() + ' will see it)' }
    ], (f, el, close) => {
      const chosen = list.filter(x => f.picked.includes(x.id));
      if (!chosen.length) { alert('Tick at least one penalty.'); return false; }
      const note = f.note.trim(), why = x => `Penalty: ${x.title} \u2013 missed task: ${i.title}${note ? ` (${note})` : ''}`;
      const jobFor = new Map(), given = [];   // one mandatory job per task, even if two chosen penalties give the same one
      const waits = new Map(chosen.map(x => [x.id, tasksOf(x).map(t => { if (!jobFor.has(t.id)) { jobFor.set(t.id, uid()); given.push([x, t]); } return jobFor.get(t.id); })]));
      const linkedOf = r => chosen.filter(x => (x.restrIds || []).includes(r.id)).flatMap(x => waits.get(x.id));   // jobs this restriction waits on
      const tpls = [...new Map(chosen.flatMap(x => fineRestrs(x)).map(r => [r.id, r])).values()], timed = tpls.filter(r => !linkedOf(r).length);
      const finish = (secsOf, comment, closeNow, g) => {
        const start = new Date();
        placeRestrictions(tpls.map(t => { const jobs = linkedOf(t), secs = jobs.length ? 0 : secsOf(t); return { title: t.title, details: t.details, note: comment, start, end: secs > 0 ? new Date(+start + secs * 1000) : '', oneOff: false, noEarn: !!t.noEarn, noBuy: !!t.noBuy, untilJobs: jobs }; }), closeNow,
          () => {
            for (const x of chosen) if (x.points > 0) emit('adjust', { amount: -x.points, reason: why(x) });
            for (const [x, t] of given) emit('job.offer', { jobId: jobFor.get(t.id), title: t.title, points: g && g.earn === 'normal' ? L.price(S, t, today()).points : 0, period: 'once', note: [`Given as part of a penalty: ${x.title}.`, t.details, comment].filter(Boolean).join('\n\n'), due: g ? g.due : '', mandatory: true, penalty: 0 });
          });
      };
      close();
      if (!timed.length && !given.length) return finish(() => 0, '', undefined, null);
      form(`${given.length ? 'Details' : 'How long?'} ${i.title}`, [
        { type: 'note', label: [timed.length ? 'These restrictions start now. Each box is pre-filled with its saved length. Change it, or enter 0 to keep it until you lift it.' : '', given.length ? `${WRK()} is given ${given.map(([, t]) => t.title).join(', ')} as mandatory.` + (tpls.length - timed.length ? ' Restrictions from those penalties last until you confirm the tasks are done.' : '') : ''].filter(Boolean).join(' ') },
        ...timed.map(t => ({ name: 'd_' + t.id, label: `${t.title} lasts (e.g. 2d 6h, 0 = until you lift it)`, value: L.fmtDuration(t.secs || 0) })),
        ...(given.length ? [{ name: 'due', label: 'Deadline for the task' + (given.length > 1 ? 's' : '') + ' (optional)', type: 'datetime-local' },
          { name: 'earn', label: 'Points ' + WRK() + ' earns for the task' + (given.length > 1 ? 's' : ''), type: 'select', value: 'none', options: [['none', 'None: it is part of the penalty'], ['normal', 'The usual points for the task' + (given.length > 1 ? 's' : '')]] }] : []),
        { name: 'comment', label: 'Comment for ' + WRK() + ' (optional, shown with the restrictions and tasks)', type: 'textarea', value: note }
      ], (g, el2, close2) => {
        const lens = new Map();
        for (const t of timed) { const v = g['d_' + t.id].trim(), secs = v === '' ? 0 : L.parseDuration(v); if (secs === null) { alert(DUR_HELP); return false; } lens.set(t.id, secs); }
        if (given.length && !dueOk(g.due)) return false;
        finish(t => lens.get(t.id), g.comment.trim(), close2, g);
      }, 'Apply');
    }, 'Next');
  },
  logDone: id => {
    const i = S.items.get(id), jobId = uid(), points = L.price(S, i, today()).points;
    gradeForm({ title: i.title, points, fixedTitle: true }, f => {
      if (!L.taskFree(S, i, new Date()) && i.repeat !== 'adhoc') return alert('That task is already taken for this period.');
      decide({ id: uid(), at: new Date().toISOString(), type: 'job.log', d: { jobId, taskId: id, title: i.title, points, period: L.periodKey(i.repeat, new Date()), note: 'Logged by ' + OWN() } }, true);
      emit('job.grade', { jobId, ...f });
    });
  },
  terms: id => {
    const j = S.jobs.get(id);
    form(`Deadline: ${j.title}`, termFields(j), f => {
      if ((f.due !== j.due || +f.penalty > j.penalty) && !dueOk(f.due)) return false;
      if (!penaltyOk(f)) return false;
      emit('job.terms', { jobId: id, due: f.due, mandatory: f.mandatory === 'yes', penalty: +f.penalty || 0 });
    });
  },
  accept: id => {
    const j = S.jobs.get(id), it = j && S.items.get(j.taskId), live = it ? L.bonusesFor(S, it, today()).filter(o => !(j.bonuses || []).some(b => b.id === o.id)) : [];
    if (!live.length) return ask('job.accept', { jobId: id });
    form(`Start: ${j.title}`, [
      { type: 'note', label: `Tick any bonus options you want to try for extra points. You still get the task points with none ticked, and ${OWN()} confirms how much of each was done when ranking it.` },
      { name: 'bonuses', label: 'Bonus options (tick any)', type: 'checks', value: [], options: live.map(o => [o.id, `${o.title}: +${pts(o.points)} extra${o.note ? '. ' + o.note : ''}`]) }
    ], f => { const ids = f.bonuses || []; ask('job.accept', { jobId: id, ...(ids.length ? { bonusIds: ids, bonusId: ids[0] } : {}) }); }, 'Start task');
  },
  take: id => {
    const i = S.items.get(id), live = L.bonusesFor(S, i, today()), points = L.price(S, i, today()).points;
    const go = bonusIds => ask('job.accept', { jobId: uid(), taskId: id, points, period: L.periodKey(i.repeat, new Date()), ...(bonusIds.length ? { bonusIds, bonusId: bonusIds[0] } : {}) });
    if (!live.length) return go([]);
    form(`Start: ${i.title}`, [
      { type: 'note', label: `The task earns ${pts(points)}. Tick any bonus options you want to try, one or several, for extra points. You still get the task points with none ticked. Each bonus counts for as much of it as ${OWN()} confirms was done when ranking it.` },
      { name: 'bonuses', label: 'Bonus options (tick any)', type: 'checks', value: [], options: live.map(o => [o.id, `${o.title}: +${pts(o.points)} extra${o.note ? '. ' + o.note : ''}`]) }
    ], f => { go(f.bonuses || []); }, 'Start task');
  },
  /* A task the owner gave: the worker can add any open bonus options to it, so the owner sees the extra work when ranking. */
  addBonus: id => {
    const j = S.jobs.get(id), it = j && S.items.get(j.taskId); if (!it) return;
    const have = new Set((j.bonuses || []).map(b => b.id)), live = L.bonusesFor(S, it, today()).filter(o => !have.has(o.id));
    if (!live.length) return alert('There are no more bonus options open for this task.');
    form(`Add bonuses: ${j.title}`, [
      { type: 'note', label: `Tick any bonus options you are also doing. ${OWN()} confirms how much of each was done when ranking the task.` },
      { name: 'bonuses', label: 'Bonus options (tick any)', type: 'checks', value: [], options: live.map(o => [o.id, `${o.title}: +${pts(o.points)} extra${o.note ? '. ' + o.note : ''}`]) }
    ], f => { if (!(f.bonuses || []).length) { alert('Tick at least one bonus option.'); return false; } ask('job.bonus', { jobId: id, bonusIds: f.bonuses }); }, 'Add');
  },
  loanSetup: () => {
    const t = S.loanSetup;
    form('Loans', [
      { type: 'note', label: `${WRK()} can ask for one loan at a time and pays it back whenever they like. You approve or decline each request; your phone records the interest each day at 8am, added to what is owed. A change here applies to new loans only.` },
      { name: 'on', label: 'Allow loans', type: 'select', value: t.on ? 'yes' : 'no', options: [['yes', 'Yes'], ['no', 'No']] },
      { name: 'kind', label: 'Daily interest', type: 'select', value: t.kind, options: [['fixed', 'A fixed number of points'], ['percent', 'A percentage of what is owed (rounded up)']] },
      { name: 'value', label: 'Points, or percentage (decimals allowed; 0 = no interest)', type: 'number', step: 'any', value: t.value || 0, required: true }
    ], f => {
      const v = Number(f.value);
      if (!(v >= 0) || (f.kind === 'fixed' && !Number.isInteger(v)) || (f.kind === 'percent' && v > 100)) { alert(f.kind === 'fixed' ? 'Enter the daily points as a whole number, 0 or more.' : 'Enter the percentage from 0 to 100.'); return false; }
      emit('loan.setup', { on: f.on === 'yes', kind: f.kind, value: v });
    }, 'Save');
  },
  loanAsk: () => {
    form('Ask for a loan', [
      { type: 'note', label: `${OWN()} approves or declines it. ${loanTermsText(S.loanSetup)}, starting at the next 8am after it is approved. You can pay back any amount at any time, and you cannot ask for another loan until this one is paid off.` },
      { name: 'amount', label: 'Points to borrow', type: 'number', required: true },
      { name: 'note', label: 'What is it for? (optional)', type: 'textarea' }
    ], f => { const amt = Number(f.amount); if (!Number.isInteger(amt) || amt < 1) { alert('Enter a whole number of points, 1 or more.'); return false; } ask('loan.request', { loanId: uid(), amount: amt, note: f.note.trim() }); }, 'Ask');
  },
  loanRepay: id => {
    const l = S.loans.get(id); if (!l) return;
    const most = Math.min(l.balance, Math.max(0, S.balance));
    if (most < 1) return alert('You have no points to pay back with just now.');
    form('Pay back', [
      { type: 'note', label: `You owe ${pts(l.balance)} and have ${pts(S.balance)}. Paying it all clears the loan.` },
      { name: 'amount', label: 'Points to pay back', type: 'number', value: most, required: true }
    ], f => { const amt = Number(f.amount); if (!Number.isInteger(amt) || amt < 1 || amt > most) { alert(`Enter a whole number from 1 to ${most}.`); return false; } ask('loan.repay', { loanId: id, amount: amt }); }, 'Pay back');
  },
  reqLoan: id => {
    const r = queued(id); if (!r) return;
    form('Change the loan amount', [{ name: 'amount', label: 'Points to lend', type: 'number', value: r.d.amount, required: true }, { name: 'reason', label: 'Message (optional)', type: 'textarea' }],
      f => { const amt = Number(f.amount); if (!Number.isInteger(amt) || amt < 1) { alert('Enter a whole number of points, 1 or more.'); return false; } decide(r, true, { d: { amount: amt }, reason: f.reason }); }, 'Approve');
  },
  saveTypeNew: () => saveTypeForm(),
  saveTypeEdit: id => saveTypeForm(S.saveTypes.get(id)),
  saveTypeToggle: id => { const t = S.saveTypes.get(id); if (t) emit('save.type', { ...t, on: !t.on }); },
  saveTypeDel: id => { const t = S.saveTypes.get(id); if (t && confirm(`Delete the account type "${t.title}"? No new accounts can be opened. Accounts already open carry on with its settings until they close.`)) emit('save.typedel', { id }); },
  saveClose: id => { const a = S.savings.get(id); if (a && confirm(`Close ${saveName(a)} now? Its ${pts(a.balance)} go back to ${WRK()}'s main balance straight away.`)) emit('save.close', { accountId: id }); },
  saveUntil: id => {
    const a = S.savings.get(id); if (!a) return;
    form(`Return date: ${saveName(a)}`, [
      { type: 'note', label: `Nothing can be taken out before this date and time, and everything goes back to the main balance then. Leave it blank to let ${WRK()} take points out at any time. A time already past returns the points now.` },
      { name: 'until', label: 'Return date and time', type: 'datetime-local', value: a.lockUntil ? localInput(a.lockUntil) : '' }
    ], f => { emit('save.until', { accountId: id, until: f.until ? new Date(f.until).toISOString() : '' }); }, 'Save');
  },
  saveOpen: () => {
    const types = saveTypes().filter(t => t.on);
    if (!types.length) return alert('There are no savings accounts to open just now.');
    form('Open a savings account', [
      { type: 'note', label: `Points you pay in cannot be spent until they come back to your main balance. You have ${pts(S.balance)}.` },
      { name: 'type', label: 'Account', type: 'radios', options: types.map(t => [t.id, t.title, '', [t.details, saveTerms(t)].filter(Boolean).join(' \u00b7 ')]) },
      { name: 'amount', label: 'Points to pay in now', type: 'number', required: true }
    ], f => {
      const t = S.saveTypes.get(f.type), amt = Number(f.amount), r = { id: 'chk', at: new Date().toISOString(), type: 'save.open', d: { accountId: uid(), typeId: f.type, amount: amt } };
      if (!t) { alert('Choose an account.'); return false; }
      if (!Number.isInteger(amt) || amt < Math.max(1, t.min)) { alert(`Pay in at least ${pts(Math.max(1, t.min))}, as a whole number.`); return false; }
      if (t.max > 0 && amt > t.max) { alert(`This account takes at most ${pts(t.max)}.`); return false; }
      if (amt > S.balance) { alert(`You only have ${pts(S.balance)} to pay in.`); return false; }
      if (!L.can(S, r)) { alert('That cannot be done just now.'); return false; }
      ask('save.open', r.d);
    }, 'Open');
  },
  saveIn: id => {
    const a = S.savings.get(id), t = a && S.saveTypes.get(a.typeId); if (!a) return;
    const room = t && t.max > 0 ? Math.max(0, t.max - a.balance - Math.max(0, a.pending)) : null;
    form(`Pay in: ${saveName(a)}`, [
      { type: 'note', label: `You have ${pts(S.balance)}.${room !== null ? ` It can take ${pts(room)} more.` : ''}${a.lockUntil ? ` Paying in does not change the date your points come back (${when(a.lockUntil)}).` : ''}` },
      { name: 'amount', label: 'Points to pay in', type: 'number', required: true }
    ], f => {
      const amt = Number(f.amount);
      if (!Number.isInteger(amt) || amt < 1) { alert('Enter a whole number of points, 1 or more.'); return false; }
      if (amt > S.balance) { alert(`You only have ${pts(S.balance)}.`); return false; }
      if (room !== null && amt > room) { alert(`It can only take ${pts(room)} more.`); return false; }
      ask('save.in', { accountId: id, amount: amt });
    }, 'Pay in');
  },
  saveOut: id => {
    const a = S.savings.get(id), t = a && S.saveTypes.get(a.typeId); if (!a) return;
    form(`Take out: ${saveName(a)}`, [
      { type: 'note', label: `It holds ${pts(a.balance)}.${t && t.min > 0 ? ` A part withdrawal must leave at least ${pts(t.min)}; taking it all closes the account.` : ' Taking it all closes the account.'}` },
      { name: 'amount', label: 'Points to take out', type: 'number', value: a.balance, required: true }
    ], f => {
      const amt = Number(f.amount), min = (t && t.min) || 0;
      if (!Number.isInteger(amt) || amt < 1 || amt > a.balance) { alert(`Enter a whole number from 1 to ${a.balance}.`); return false; }
      if (amt < a.balance && a.balance - amt < min) { alert(`That would leave ${pts(a.balance - amt)}, below the minimum of ${pts(min)}. Take out less, or all of it.`); return false; }
      ask('save.out', { accountId: id, amount: amt });
    }, 'Take out');
  },
  discAdd: id => rewardDiscountForm(id),
  discEdit: id => rewardDiscountForm('', S.rdisc.get(id)),
  discToggle: id => { const o = S.rdisc.get(id); if (o) emit('rdisc.set', { ...o, on: !o.on }); },
  discDel: id => { const o = S.rdisc.get(id); if (o && confirm(`Delete the discount "${o.title}"? Purchases already asked for with it keep it.`)) emit('rdisc.del', { id }); },
  discReset: id => {
    const o = S.rdisc.get(id); if (!o) return;
    form(`Count: ${o.title}`, [
      { type: 'note', label: `It has been used ${o.used} of ${o.max} times. Set the count (0 starts again), or change the most allowed on Edit. Purchases waiting for a decision still count.` },
      { name: 'used', label: 'Times used', type: 'number', value: o.used, required: true }
    ], f => { if (!(Number.isInteger(+f.used) && +f.used >= 0)) { alert('Enter a whole number, 0 or more.'); return false; } emit('rdisc.reset', { id, used: +f.used }); }, 'Set');
  },
  bonusAdd: id => taskBonusForm(id),
  bonusEdit: id => taskBonusForm('', S.tbonus.get(id)),
  bonusToggle: id => { const o = S.tbonus.get(id); if (o) emit('tbonus.set', { ...o, on: !o.on }); },
  bonusDel: id => { const o = S.tbonus.get(id); if (o && confirm(`Delete the bonus "${o.title}"? Tasks already taken with it still keep it.`)) emit('tbonus.del', { id }); },
  bonusReset: id => {
    const o = S.tbonus.get(id); if (!o) return;
    form(`Count: ${o.title}`, [
      { type: 'note', label: `It has been used ${o.used} of ${o.max} times. Set the count (0 starts again), or change the most allowed on Edit. Tasks already taken with it still count while they are open.` },
      { name: 'used', label: 'Times used', type: 'number', value: o.used, required: true }
    ], f => { if (!(Number.isInteger(+f.used) && +f.used >= 0)) { alert('Enter a whole number, 0 or more.'); return false; } emit('tbonus.reset', { id, used: +f.used }); }, 'Set');
  },
  decline: id => ask('job.decline', { jobId: id }),
  drop: id => { if (confirm('Give up this task? ' + OWN() + ' has to approve it, and may add a penalty.')) ask('job.drop', { jobId: id }); },
  progress: id => {
    const j = S.jobs.get(id);
    form(`Progress: ${j.title}`, [
      { name: 'pct', label: 'How far along are you?', type: 'select', value: j.progress || 0, options: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(n => [n, n + '%']) },
      { name: 'note', label: 'Comment for ' + OWN() + ' (optional)', type: 'textarea' },
      { type: 'note', label: 'This only keeps ' + OWN() + ' up to date. When you have finished, use Mark done.' }
    ], f => ask('job.progress', { jobId: id, pct: +f.pct, note: f.note.trim() }), 'Send update');
  },
  withdraw: id => { if (confirm('Withdraw this task?')) emit('job.withdraw', { jobId: id }); },
  extend: id => form(`Request extension: ${S.jobs.get(id).title}`, [
    { name: 'due', label: 'New deadline you are asking for', type: 'datetime-local', required: true },
    { name: 'note', label: 'Why? (optional)', type: 'textarea' }
  ], f => {
    if (!dueOk(f.due)) return false;
    ask('job.extend', { jobId: id, due: f.due, note: f.note });
  }, 'Ask'),
  fail: id => { if (confirm('Mark this task as failed? ' + OWN() + ' has to approve it.')) ask('job.fail', { jobId: id }); },
  resend: id => resend(id),
  submit: id => {
    const item = S.items.get(S.jobs.get(id).taskId), many = !!item && item.repeat === 'adhoc';
    form('Mark as done', [...(many ? [timesField] : []), { name: 'note', label: 'Note for ' + OWN() + ' (optional)', type: 'textarea' }], f => {
      const n = many ? times(f) : 1;
      if (!n) return false;
      if (L.expired(S.jobs.get(id), new Date())) { alert('The deadline has passed. Ask for an extension first.'); setTimeout(render, 0); return; }
      ask('job.submit', { jobId: id, note: f.note, ...(n > 1 ? { n: 1, of: n } : {}) });
      for (let i = 2; i <= n; i++) ask('job.log', { jobId: uid(), taskId: item.id, title: item.title, points: L.price(S, item, today()).points, period: 'once', note: f.note, n: i, of: n });
    }, 'Submit');
  },
  log: () => {
    const free = items('task').filter(i => L.taskFree(S, i, new Date()));
    form('Log something you did', [
      { name: 'taskId', label: 'Task', type: 'select', options: [['', 'Something else'], ...free.map(i => [i.id, `${i.title} (${pts(L.price(S, i, today()).points)})`])] },
      { name: 'title', label: 'If something else, what was it?' },
      timesField,
      { name: 'note', label: 'Note (optional)', type: 'textarea' }
    ], f => {
      const i = S.items.get(f.taskId);
      if (!i && !f.title.trim()) { alert('Say what you did.'); return false; }
      const n = times(f);
      if (!n) return false;
      if (n > 1 && i && i.repeat !== 'adhoc') {
        const room = L.remaining(S, i, new Date());   // a task wanted several times a period can be logged up to that many times
        if (L.needs(i) < 2) { alert('Only ad hoc tasks, tasks wanted several times and "Something else" can be done more than once.'); return false; }
        if (n > room) { alert(`${i.title} is only needed ${room} more time${room === 1 ? '' : 's'} ${PERIOD[i.repeat][0]}.`); return false; }
      }
      for (let k = 1; k <= n; k++) ask('job.log', { jobId: uid(), taskId: i ? i.id : null, title: f.title.trim(), points: i ? L.price(S, i, today()).points : 0, period: i ? L.periodKey(i.repeat, new Date()) : '', note: f.note, ...(n > 1 ? { n: k, of: n } : {}) });
    }, 'Submit');
  },
  grade: id => gradeForm(S.jobs.get(id), f => emit('job.grade', { jobId: id, ...f })),
  redo: id => form('Send back to redo', [{ name: 'feedback', label: 'What needs fixing?', type: 'textarea', required: true }], f => emit('job.redo', { jobId: id, feedback: f.feedback }), 'Send back'),
  reject: id => form('Reject', [{ name: 'feedback', label: 'Reason', type: 'textarea', required: true }], f => emit('job.reject', { jobId: id, feedback: f.feedback }), 'Reject'),

  /* ----- owner decisions on worker requests ----- */
  reqApprove: id => {
    const r = queued(id);
    if (r.type === 'buy.agree' && !ownerOdOk(S.buys.get(r.d.buyId).cost)) return;
    if (r.type === 'buy.request') {
      if (!ownerOdOk(buyCostOf(r.d))) return;
      decide(r, true); return emit('buy.approve', { buyId: r.d.buyId });
    }
    if (r.type === 'job.extend' && !(new Date(r.d.due) > new Date())) return alert('The date asked for has already passed. Use Change date.');
    if (r.type === 'restr.lift' && !L.can(S, r)) return alert('That offer no longer works: the restriction has ended, there are not enough points, or the end time has passed. Use Amend or Turn down.');
    decide(r, true);
  },
  reqExtend: id => { const r = queued(id); form('Amend and approve', [{ name: 'due', label: 'New deadline', type: 'datetime-local', value: r.d.due, required: true }], f => { if (!dueOk(f.due)) return false; decide(r, true, { d: { due: f.due } }); }, 'Approve'); },
  reqReject: id => { const r = queued(id); form('Turn down request', [{ name: 'reason', label: 'Reason (optional)', type: 'textarea' }], f => decide(r, false, { reason: f.reason }), 'Turn down'); },
  reqPoints: id => { const r = queued(id); form('Amend and approve', [{ name: 'points', label: 'Points for this task', type: 'number', value: r.d.points, required: true }], f => decide(r, true, { d: { points: +f.points } }), 'Approve'); },
  reqPrice: id => {
    const r = queued(id);
    form('Amend request', [
      { name: 'title', label: 'Reward', value: r.d.title, required: true },
      { name: 'cost', label: 'Price in points (a new price goes to ' + WRK() + ' to accept)', type: 'number', value: buyCostOf(r.d), required: true },
      { name: 'reason', label: 'Message (optional)', type: 'textarea' }
    ], f => {
      const changed = +f.cost !== buyCostOf(r.d);
      if (!changed && !ownerOdOk(+f.cost)) return false;
      decide(r, true, { d: { title: f.title.trim() } });
      emit(changed ? 'buy.counter' : 'buy.approve', { buyId: r.d.buyId, cost: +f.cost, reason: f.reason });
    }, 'Confirm');
  },
  reqGrade: id => {
    const r = queued(id), log = r.type === 'job.log';
    const j = log ? { title: r.d.taskId ? S.items.get(r.d.taskId).title : r.d.title, points: r.d.points, fixedTitle: !!r.d.taskId } : S.jobs.get(r.d.jobId);
    gradeForm(j, (f, title) => { decide(r, true, log && title ? { d: { title } } : {}); emit('job.grade', { jobId: r.d.jobId, ...f }); }, log && !j.fixedTitle);
  },
  /* A broken rule: the owner builds the penalty freely, from points, any saved restrictions, a one-off restriction and any tasks.
     Saved penalties are shortcuts that tick the matching boxes; everything can still be changed before applying. */
  reqBreak: id => {
    const tasksOf = f => (f.taskIds || []).map(t => S.items.get(t)).filter(t => t && !t.archived);
    const r = queued(id), rule = S.rules.get(r.d.ruleId), fine = ruleLink(rule), saved = restrList(), all = fines();
    const el = form(`Rule broken: ${r.d.title}`, [
      { type: 'note', label: `${WRK()} says: ${r.d.details}${fine ? `\n\nPre-filled from what is linked to this rule (${fine.title}).` : ''}\n\nTick any mix of points, restrictions and tasks. Owning up can earn a reduction on the points.`, pre: true },
      ...(all.length ? [{ name: 'fines', label: 'Fill in from saved penalties (optional: ticking one fills in the boxes below, which you can still change)', type: 'checks', value: fine ? fine.fines.map(x => x.id) : [], options: all.map(f => [f.id, `${f.title} (${fineWhat(f)})`]) }] : []),
      { name: 'points', label: 'Points to deduct (0 for none)', type: 'number', value: fine ? fine.points : 0 },
      { name: 'discount', label: 'Reduction for owning up (%, 0 for none)', type: 'number', value: 0 },
      { name: 'restrs', label: 'Restrictions to apply (tick any)', type: 'checks', value: fine ? fineRestrs(fine).map(t => t.id) : [], options: saved.map(x => [x.id, restrLabel(x)]) },
      { name: 'title', label: 'One-off restriction as well (optional): name' },
      { name: 'details', label: 'What ' + WRK() + ' must do or not do (one-off)', type: 'textarea' },
      { name: 'duration', label: 'Restrictions last (e.g. 2d 6h; blank = each one\u2019s saved length, 0 = until you lift them)', type: 'text' },
      ...flagPair(),
      { name: 'tasks', label: 'Mandatory tasks to give (tick any)', type: 'checks', value: fine ? tasksOf(fine).map(t => t.id) : [], options: items('task').map(t => [t.id, t.title]) },
      { name: 'tdue', label: 'Deadline for those tasks (optional)', type: 'datetime-local' },
      { name: 'tearn', label: 'Points ' + WRK() + ' earns for those tasks', type: 'select', value: 'none', options: [['none', 'None: part of the penalty'], ['normal', 'The usual points']] },
      { name: 'tied', label: 'Restrictions last until you confirm those tasks are done', type: 'select', value: 'yes', options: [['yes', 'Yes (if any tasks are given)'], ['no', 'No, use the lengths above']] },
      { name: 'note', label: 'Comment for ' + WRK() + ' (optional)', type: 'textarea' }
    ], (f, el, close) => {
      const n = Number(f.points || 0), pc = Number(f.discount || 0), note = f.note.trim(), title = f.title.trim();
      const given = f.tasks.map(id => S.items.get(id)).filter(t => t && !t.archived), jobIds = given.map(() => uid()), tied = given.length > 0 && f.tied === 'yes';
      const tpls = f.restrs.map(id => S.restrList.get(id)).filter(t => t && !t.deleted);
      if (!Number.isInteger(n) || n < 0) { alert('Enter a whole number of points, 0 or more.'); return false; }
      if (!Number.isInteger(pc) || pc < 0 || pc > 100) { alert('Enter the reduction as a whole percentage from 0 to 100.'); return false; }
      if (!title && f.details.trim()) { alert('Enter a name for the one-off restriction, or clear its details.'); return false; }
      if (given.length && !dueOk(f.tdue)) return false;
      const secs = f.duration.trim() === '' ? null : L.parseDuration(f.duration);
      if (f.duration.trim() !== '' && secs === null) { alert(DUR_HELP); return false; }
      const take = Math.round(n * (100 - pc) / 100);   // the reduction comes off the points only; halves round up
      const s0 = new Date(), endOf = t => { const v = secs === null ? (t ? t.secs || 0 : 0) : secs; return v > 0 ? new Date(+s0 + v * 1000) : ''; };
      const list = tpls.map(t => ({ title: t.title, details: t.details, note, start: s0, end: endOf(t), oneOff: false, noEarn: flagOf(f.noEarn, t.noEarn), noBuy: flagOf(f.noBuy, t.noBuy) }));
      if (title) list.push({ title, details: f.details.trim(), note, start: s0, end: endOf(null), oneOff: true, noEarn: flagOf(f.noEarn, false), noBuy: flagOf(f.noBuy, false) });
      if (tied) for (const x of list) { x.end = ''; x.untilJobs = jobIds; }   // the restrictions wait for the tasks
      placeRestrictions(list, close, () => {
        decide(r, true);
        if (take > 0) emit('adjust', { amount: -take, reason: `Broke rule: ${r.d.title}${pc ? ` (told ${OWN()} themselves: ${n} pts less ${pc}% = ${take} pts)` : ''}${note ? ` (${note})` : ''}` });
        given.forEach((t, k) => emit('job.offer', { jobId: jobIds[k], title: t.title, points: f.tearn === 'normal' ? L.price(S, t, today()).points : 0, period: 'once', note: [`Given because a rule was broken: ${r.d.title}.`, t.details, note].filter(Boolean).join('\n\n'), due: f.tdue, mandatory: true, penalty: 0 }));
      });
    }, 'Apply');
    // the shortcuts: the ticked saved penalties fill in the points, restrictions and tasks
    const pick = el && el.querySelectorAll('[name=fines]');
    if (pick && pick.length) el.addEventListener('change', ev => {
      if (ev.target.name !== 'fines') return;
      const on = [...pick].filter(x => x.checked).map(x => S.fines.get(x.value)).filter(Boolean);
      el.querySelector('[name=points]').value = on.reduce((a, x) => a + (x.points || 0), 0);
      const rs = new Set(on.flatMap(x => fineRestrs(x).map(t => t.id))), ts = new Set(on.flatMap(x => tasksOf(x).map(t => t.id)));
      el.querySelectorAll('[name=restrs]').forEach(x => { x.checked = rs.has(x.value); });
      el.querySelectorAll('[name=tasks]').forEach(x => { x.checked = ts.has(x.value); });
    });
  },
  reqDrop: id => {
    const r = queued(id), j = S.jobs.get(r.d.jobId), saved = [...S.restrList.values()].filter(x => !x.deleted);
    form(`Gave up: ${j.title}`, [
      { type: 'note', label: WRK() + ' has given this task up. Approving closes it. Add a penalty below, or neither for none.' },
      { name: 'points', label: 'Points to deduct (0 for none)', type: 'number', value: 0 },
      { name: 'restrId', label: 'Restriction to apply', type: 'select', value: '', options: [['', 'None'], ...saved.map(x => [x.id, restrLabel(x)]), ['new', 'A one-off restriction (fill in below)']] },
      { name: 'title', label: 'One-off restriction name' },
      { name: 'details', label: 'What ' + WRK() + ' must do or not do (one-off)', type: 'textarea' },
      { name: 'duration', label: 'Restriction lasts (e.g. 2d 6h; blank = its saved length, 0 = until you lift it)', type: 'text' },
      ...flagPair(),
      { name: 'note', label: 'Note (optional, ' + WRK() + ' will see it)' }
    ], (f, el, close) => {
      const n = Number(f.points || 0), pick = f.restrId || '', note = f.note.trim();
      if (!Number.isInteger(n) || n < 0) { alert('Enter a whole number of points, 0 or more.'); return false; }
      let tpl = null, title = '', details = '';
      if (pick === 'new') { title = f.title.trim(); details = f.details.trim(); if (!title) { alert('Enter a name for the one-off restriction.'); return false; } }
      else if (pick) { tpl = S.restrList.get(pick); if (!tpl || tpl.deleted) { alert('That restriction has been deleted. Choose another.'); return false; } title = tpl.title; details = tpl.details; }
      const secs = f.duration.trim() === '' ? (tpl && tpl.secs) || 0 : L.parseDuration(f.duration);
      if (secs === null) { alert(DUR_HELP); return false; }
      const start = new Date();
      placeRestrictions(pick ? [{ title, details, note, start, end: secs > 0 ? new Date(+start + secs * 1000) : '', oneOff: pick === 'new', noEarn: flagOf(f.noEarn, tpl && tpl.noEarn), noBuy: flagOf(f.noBuy, tpl && tpl.noBuy) }] : [], close, () => {
        decide(r, true);
        if (n > 0) emit('adjust', { amount: -n, reason: `Gave up: ${j.title}${note ? ` (${note})` : ''}` });
      });
    }, 'Approve and apply');
  },
  reqRedo: id => { const r = queued(id); form('Send back to redo', [{ name: 'feedback', label: 'What needs fixing?', type: 'textarea', required: true }], f => { decide(r, true); emit('job.redo', { jobId: r.d.jobId, feedback: f.feedback }); }, 'Send back'); },
  reqItem: id => { const r = queued(id); itemForm(r.d.kind === 'reward' ? 'reward' : 'task', null, r.d, () => decide(r, true)); },
  suggest: () => {
    const el = form('Suggest something for the list', [
      { name: 'kind', label: 'Type', type: 'select', options: [['task', 'Task'], ['reward', 'Reward']] },
      { name: 'title', label: 'Name', required: true },
      { name: 'details', label: 'Details', type: 'textarea' },
      { name: 'points', label: 'Suggested points', type: 'number', required: true },
      { name: 'repeat', label: 'How often', type: 'select', value: 'once', options: repeatOptions('task') }
    ], f => ask('item.suggest', { kind: f.kind, title: f.title.trim(), details: f.details.trim(), points: +f.points, repeat: f.repeat }), 'Suggest');
    // tasks and rewards repeat in different ways
    el.elements.namedItem('kind').addEventListener('change', e => { el.elements.namedItem('repeat').innerHTML = repeatOptions(e.target.value).map(([v, l]) => `<option value="${v}">${l}</option>`).join(''); });
  },
  lock: () => { unlocked = false; render(); },
  reconcile: () => form('Reconcile with ' + OWN(), [
    { type: 'note', label: "This replaces your points, history, tasks and rewards with " + OWN() + "'s copy. Choose their latest file, " + ownerFileName() + '.' },
    { name: 'w', label: 'Requests not yet decided', type: 'select', options: [['keep', 'Keep those that still apply'], ['drop', 'Remove them all']] }
  ], f => { pickFile('reconcile-' + f.w); }, 'Choose file'),
  changePin: () => form('Change owner PIN', [{ name: 'old', label: 'Current PIN', type: 'password', digits: true, required: true }, ...newPinFields], (f, el, close) => {
    if (!checkNewPin(f)) return false;
    return pinOk(f.old).then(async ok => {
      if (!ok) return wrong(el, 'old', 'Wrong current PIN. It has not changed.');
      close(); await setPin(f.a); alert('PIN changed.');
    });
  }, 'Change PIN'),
  changePass: () => choosePassphrase('key', true),
  changeOwnerPass: () => choosePassphrase('owner', true),
  joinOwner: () => pickFile('owner'), joinOwnerPaste: () => pasteBox('owner'),
  recoveryCode: () => form('New recovery code', [{ name: 'pin', label: 'Your owner PIN', type: 'password', digits: true, required: true }], (f, el, close) => pinOk(f.pin).then(ok => { if (!ok) return wrong(el, 'pin', 'Wrong PIN.'); close(); setTimeout(newRecoveryCode, 0); }), 'Show new code'),
  forgotPin: () => {
    if (!db.recovery) return alert('No recovery code was set up on this phone. Without the PIN, the only way is to change it on another of your devices, save the owner file and load it here.');
    form('Reset owner PIN', [{ name: 'code', label: 'Recovery code', required: true }, ...newPinFields], (f, el, close) => {
      if (!checkNewPin(f)) return false;
      return pinHash(tidy(f.code), db.recovery.salt).then(async h => {
        if (h !== db.recovery.hash) return wrong(el, 'code', 'That recovery code is not right.');
        close();
        await setPin(f.a); unlocked = true; lastActive = Date.now(); render();
        alert('PIN reset. That code is now used up, so here is a new one.');
        newRecoveryCode();
      });
    }, 'Reset PIN');
  },
  unlock: () => form('Enter your PIN', [{ name: 'pin', label: 'PIN', type: 'password', digits: true, required: true }], (f, el, close) => {
    const want = currentPin();
    return pinHash(f.pin, want.salt).then(h => { if (h !== want.hash) return wrong(el, 'pin', 'Wrong PIN.'); close(); unlocked = true; lastActive = Date.now(); render(); });
  }, 'Unlock'),
  names: () => {
    const opts = Object.entries(L.COLOURS).map(([id, c]) => [id, c.name]), saveOpts = [['file', 'Save a file'], ['copy', 'Copy the changes as text']];
    const el = form('Names and colours', [
      { name: 'ownerName', label: 'Owner name (shown to ' + WRK() + ')', value: S.ownerName, required: true },
      { name: 'workerName', label: 'Worker name', value: S.workerName, required: true },
      ...(typeof srvState !== 'undefined' && srvState
        ? [{ type: 'note', label: `Type: ${S.profile || '(none)'}. It is tied to the server connection, so it can only be changed after you Disconnect.` }]
        : [{ name: 'profile', label: 'Type (optional): a name for this install, shown at the top and in saved file names', value: S.profile }]),
      { name: 'ownerColour', label: 'Colour for the owner screens (this phone)', type: 'select', value: S.ownerColour, options: opts },
      { name: 'workerColour', label: 'Colour for the worker screens', type: 'select', value: S.workerColour, options: opts },
      { name: 'ownerSave', label: 'Save button, without a server: on your phone', type: 'select', value: S.ownerSave, options: saveOpts },
      { name: 'workerSave', label: 'Save button, without a server: on ' + WRK() + "'s phone", type: 'select', value: S.workerSave, options: saveOpts },
      { type: 'note', label: "The save icon at the top of the screen saves to the server when one is connected. Without one it uses the choice above. Choosing a colour previews it. " + WRK() + "'s phone follows these choices after your next update." }
    ], f => {
      if (!f.ownerName.trim() || !f.workerName.trim()) return false;
      emit('setup', setupFields({ ownerName: f.ownerName.trim(), workerName: f.workerName.trim(), ownerColour: f.ownerColour, workerColour: f.workerColour, ownerSave: f.ownerSave, workerSave: f.workerSave, ...(f.profile !== undefined ? { profile: f.profile.trim().replace(/\s+/g, ' ').slice(0, 40) } : {}) }));
    });
    for (const k of ['ownerColour', 'workerColour']) el.elements.namedItem(k).onchange = e => applyTheme(e.target.value);
    $('#dlg').addEventListener('close', () => applyTheme(), { once: true });
  },
  workerPin: () => form(`${S.workerName}'s PIN`, [
    { type: 'note', label: S.workerPin ? 'A PIN is set. Set a new one here if it is forgotten.' : 'No PIN is set.' },
    { name: 'own', label: 'Your owner PIN', type: 'password', digits: true, required: true },
    { name: 'what', label: 'Action', type: 'select', options: [['set', 'Set a new PIN'], ['remove', 'Remove the PIN']] },
    { name: 'a', label: WRK() + "'s new PIN (6 or more digits)", type: 'password', digits: true },
    { name: 'b', label: 'Type it again', type: 'password', digits: true }
  ], (f, el, close) => {
    if (f.what === 'set' && !checkNewPin(f)) return false;
    return (async () => {
      if (!(await pinOk(f.own))) return wrong(el, 'own', 'Wrong owner PIN. Nothing has changed.');
      close();
      const salt = uid();
      emit('workerpin.set', f.what === 'set' ? { salt, hash: await pinHash(f.a, salt) } : {});
      alert(`Saved. Send an update so it takes effect on ${S.workerName}'s phone.`);
    })();
  }),

  /* A reward costs more than the worker has: list the tasks they could take on to earn the difference, and let them
     pick one. Taking it on is the same step as Start task. Points arrive once the owner has ranked the work. */
  earn: id => {
    if (!rewardsOpen()) return;
    const r = S.items.get(id), cost = lowestCost(r), short = cost - odRoom();
    if (short <= 0) { alert('You have enough points for that now.'); return render(); }
    const open = items('task').filter(t => L.taskFree(S, t, new Date())).map(t => ({ t, pts: L.price(S, t, today()).points }));
    if (!open.length) return alert('There are no tasks to take on right now.');
    // tasks that cover it on their own first (the smallest that does), then the rest, biggest first
    open.sort((a, b) => (b.pts >= short) - (a.pts >= short) || (b.pts >= short ? a.pts - b.pts : b.pts - a.pts) || a.t.title.localeCompare(b.t.title));
    form(`Earn points for ${r.title}`, [
      { type: 'note', label: `You need ${pts(short)} more (${r.title} costs ${pts(cost)}${L.discountsFor(S, r, today()).length ? ' with every discount' : ''}; you have ${pts(S.balance - S.reserved)} free). Points arrive once ${OWN()} has ranked the work, so it may take more than one task.` },
      { name: 'task', label: 'Choose a task to take on', type: 'radios', options: open.slice(0, 20).map(({ t, pts: p }) => [t.id, t.title, p >= short ? 'Enough on its own' : '', `+${pts(p)} \u00b7 ${freq(t) || 'One-off'}${t.secs ? ' \u00b7 timer ' + dur(t) : ''}${t.details ? ' \u00b7 ' + t.details.slice(0, 80) : ''}`]) }
    ], f => { if (!L.taskFree(S, S.items.get(f.task), new Date())) { alert('That task has just been taken.'); return false; } acts.take(f.task); }, 'Start task');
  },
  buy: id => {
    if (!rewardsOpen()) return;
    if (L.held(S, id, new Date())) { alert('That reward is unavailable for now.'); return render(); }
    const i = S.items.get(id), live = L.discountsFor(S, i, today());
    const go = ids => {
      const r = L.discountCost(S, i, ids, today()), cost = r.cost;
      const what = `Ask to buy "${i.title}" for ${pts(cost)}${r.list.length ? ` (${pts(r.base)} less ${r.list.map(x => `${x.title} ${pts(x.off)}`).join(' and ')})` : ''}?`;
      if (cost > freePts() ? workerOdOk(cost, what) : confirm(what)) ask('buy.request', { buyId: uid(), rewardId: id, title: i.title, cost, ...(r.list.length ? { discountIds: r.list.map(x => x.id) } : {}) });
    };
    if (!live.length) return go([]);
    const base = L.price(S, i, today()).points;
    form(`Buy: ${i.title}`, [
      { type: 'note', label: `It costs ${pts(base)}. Tick any discounts you want to use, one or several: they add together, and the price is worked out by ${OWN()}'s phone. With none ticked you pay ${pts(base)}.` },
      { name: 'discounts', label: 'Discounts (tick any)', type: 'checks', value: [], options: live.map(o => [o.id, `${o.title}: ${discText(o, base)}${o.note ? '. ' + o.note : ''}`]) }
    ], f => { go(f.discounts || []); }, 'Continue');
  },
  wish: () => rewardsOpen() && form('Request something else', [
    { name: 'title', label: 'What would you like?', required: true },
    { name: 'cost', label: `Points you offer (${pts(S.balance - S.reserved)} free${S.overdraft.limit ? `, plus up to ${pts(S.overdraft.limit)} overdraft` : ''})`, type: 'number', required: true }
  ], f => {
    if (+f.cost > freePts() && !workerOdOk(+f.cost, `Request "${f.title.trim()}" for ${pts(+f.cost)}?`)) return false;
    ask('buy.request', { buyId: uid(), title: f.title.trim(), cost: +f.cost });
  }, 'Request'),
  cancelBuy: id => ask('buy.cancel', { buyId: id }),
  approve: id => {
    const b = S.buys.get(id);
    if (!ownerOdOk(b.cost)) return;
    emit('buy.approve', { buyId: id });
  },
  declineBuy: id => form('Decline request', [{ name: 'reason', label: 'Reason (optional)', type: 'textarea' }], f => emit('buy.decline', { buyId: id, reason: f.reason }), 'Decline'),
  counter: id => form('Suggest a different price', [
    { name: 'cost', label: 'Your price in points', type: 'number', value: S.buys.get(id).cost, required: true },
    { name: 'reason', label: 'Message (optional)', type: 'textarea' }
  ], f => emit('buy.counter', { buyId: id, cost: +f.cost, reason: f.reason }), 'Suggest'),
  agree: id => {
    if (!rewardsOpen()) return;
    const b = S.buys.get(id);
    if (b.cost > S.balance - S.reserved && !workerOdOk(b.cost, `Accept the new price of ${pts(b.cost)} for "${b.title}"?`)) return;
    ask('buy.agree', { buyId: id });
  },
  reload: () => reloadApp(),
  overdraft: () => overdraftForm(),
  hardReload: () => location.reload(),
  seenNews: () => { db.news = []; save(); render(); },
  adjust: () => form('Add or deduct points', [
    { name: 'dir', label: 'Action', type: 'select', options: [[1, 'Add points'], [-1, 'Deduct points']] },
    { name: 'amount', label: 'How many', type: 'number', required: true },
    { name: 'reason', label: 'Reason', required: true }
  ], f => {
    if (!(+f.amount > 0) || !f.reason.trim()) { alert('Enter a number above zero and a reason.'); return false; }
    emit('adjust', { amount: +f.dir * +f.amount, reason: f.reason.trim() });
  }),
  sendUpdate: sendFile, copy: copyText,
  importFile: () => pickFile(), paste: () => pasteBox(),
  reset: () => { if (confirm('Erase everything on this phone? Save the owner file first if you are the owner.') && confirm('Are you sure? This cannot be undone.')) { localStorage.removeItem(KEY); localStorage.removeItem('task-track-server'); Crypt.forget().catch(() => {}); secret = null; db = null; tab = null; unlocked = false; render(); } },
  startOwner: () => form('Set up as owner', [
    { name: 'ownerName', label: 'Your name', required: true },
    { name: 'workerName', label: "Worker's name", required: true },
    { name: 'ptype', label: 'Type (optional): names this install, such as Smith house. Leave blank if you only run one' },
    { name: 'pin', label: 'Owner PIN (6 or more digits, keep it secret)', type: 'password', digits: true, required: true }
  ], f => {
    if (!/^\d{6,}$/.test(f.pin)) { alert('Use at least 6 digits.'); return false; }
    const salt = uid();
    pinHash(f.pin, salt).then(hash => {
      db = { role: 'owner', pairId: uid(), events: [], queue: [], sent: [], pin: { salt, hash } }; unlocked = true;
      emit('setup', { ownerName: f.ownerName, workerName: f.workerName, profile: f.ptype.trim().replace(/\s+/g, ' ').slice(0, 40) });
      setTimeout(newRecoveryCode, 0);
    });
  }, 'Start'),
  joinFile: () => pickFile('join'), joinPaste: () => pasteBox('join')
};

/* ---------- screens ---------- */
/* Repeating tasks: done, overdue or still to do for the current day, week (Monday to Sunday) or month. */
const cyc = i => L.cycle(S, i, new Date());
const PERIOD = { daily: ['today', 'yesterday'], weekly: ['this week', 'last week'], monthly: ['this month', 'last month'] };
function cycleNote(i, c) {
  if (!c) return '';
  const [now, before] = PERIOD[i.repeat], last = c.lastDone ? ` Last done ${when(c.lastDone)}.` : '';
  const many = c.times > 1, got = many ? ` ${c.count} of ${c.times}.` : '';
  const line = c.status === 'done' ? `<p class="offer"><b>Done ${now}.</b>${got}${last}</p>`
    : c.status === 'skipped' ? `<p class="offer"><b>Skipped ${now}.</b> ${db.role === 'owner' ? 'You marked it as not needed' : esc(OWN()) + ' marked it as not needed'} ${now}. It does not go overdue, and it is needed again from the next ${i.repeat === 'daily' ? 'day' : i.repeat === 'weekly' ? 'week' : 'month'}.${last}</p>`
    : c.status === 'overdue' ? `<p class="late"><b>Overdue.</b> ${many ? `Only ${c.prevCount} of ${c.times} done ${before}.${c.count ? ` ${c.count} of ${c.times} done ${now}.` : ''}` : `Not done ${before}.`}${last}</p>`
    : `<p class="due"><b>Still to do ${now}.</b>${many ? ` ${c.count} of ${c.times} done.` : ''}${last}</p>`;
  const again = c.again ? `<p class="pre remark"><b>${db.role === 'owner' ? 'You asked for this again' : esc(OWN()) + ' asked for this again'}${c.again.comment ? ':' : '.'}</b> ${esc(c.again.comment)}</p>` : '';
  return line + again;
}
/* The repeating tasks that are overdue, or still to do, and not already being worked on. */
const cycleLists = () => { const all = items('task').map(i => [i, cyc(i)]).filter(([, c]) => c && !c.active); return { overdue: all.filter(([, c]) => c.status === 'overdue'), todo: all.filter(([, c]) => c.status === 'todo'), skipped: all.filter(([, c]) => c.status === 'skipped') }; };
function cycleCard([i, c]) {
  const pr = L.price(S, i, today()), owner = db.role === 'owner', free = L.taskFree(S, i, new Date());
  const actions = owner ? (free ? btn('Assign', 'assign', i.id) + btn('Log as done', 'logDone', i.id, 'quiet') : '') + (c.status === 'overdue' ? btn('Missed', 'missed', i.id, 'quiet') : '') + (c.status === 'skipped' ? btn('Required again', 'unskip', i.id, 'quiet') : btn('Skip', 'skip', i.id, 'quiet')) : free ? btn('Start task', 'take', i.id) : '';
  return card(i.title, '+' + pts(pr.points), cycleNote(i, c) + p(i.details) + `<small>${freq(i)}</small>`, actions, c.status === 'overdue' ? 'overdue' : '');
}
/* The header clock: red with the number overdue, or yellow with the number still to do this period. It opens the task list, filtered. */
let taskFilter = '';   // '', 'upcoming' or 'overdue'
const dueCounts = () => { const l = cycleLists(); return { overdue: l.overdue.length, upcoming: l.todo.length }; };
const CLOCK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>';
function dueChip() {
  const c = dueCounts(), late = c.overdue > 0, n = late ? c.overdue : c.upcoming;
  if (!n) return '';
  return `<button type="button" class="due-chip ${late ? 'late' : 'soon'}" data-act="dueGo" data-id="${late ? 'overdue' : 'upcoming'}" aria-label="${n} task${n === 1 ? '' : 's'} ${late ? 'overdue' : 'still to do'}. Open the task list">${CLOCK}<b>${n}</b></button>`;
}
const taskMatches = i => { if (!taskFilter) return true; const c = cyc(i); if (!c || c.active) return false; return taskFilter === 'overdue' ? c.status === 'overdue' : c.status === 'todo'; };
const taskList = () => items('task').filter(taskMatches);
/* Add (itemId) or edit (o) a bonus on a task. Dates are optional: blank means no start or no end. */
function taskBonusForm(itemId, o) {
  const task = S.items.get(o ? o.itemId : itemId), x = o || {};
  form(o ? `Edit bonus: ${task.title}` : `New bonus: ${task.title}`, [
    { type: 'note', label: `${WRK()} can choose this when starting the task and earns the points on top of ${pts(task.points)} if you confirm the conditions were met. A task can have several bonuses.` },
    { name: 'title', label: 'Bonus name', value: x.title || '', required: true },
    { name: 'note', label: 'What else has to be done (the conditions)', type: 'textarea', value: x.note || '' },
    { name: 'points', label: 'Extra points', type: 'number', value: x.points, required: true },
    { name: 'from', label: 'First day (optional)', type: 'date', value: x.from || '' },
    { name: 'to', label: 'Last day (optional, blank = no end)', type: 'date', value: x.to || '' },
    { name: 'max', label: 'Most times it can be taken (0 = no limit)', type: 'number', value: x.max || 0, required: true }
  ], f => {
    if (!f.title.trim()) { alert('Give the bonus a name.'); return false; }
    if (!(+f.points > 0)) { alert('Enter the extra points, more than 0.'); return false; }
    if (f.from && f.to && f.to < f.from) { alert('The last day is before the first day.'); return false; }
    if (!(Number.isInteger(+f.max) && +f.max >= 0)) { alert('Enter a whole number of times, or 0 for no limit.'); return false; }
    emit('tbonus.set', { id: o ? o.id : uid(), itemId: o ? o.itemId : itemId, title: f.title.trim(), note: f.note.trim(), points: +f.points, from: f.from || '', to: f.to || '', max: +f.max, on: o ? o.on : true });
  }, o ? 'Save' : 'Add');
}
function taskFilterBar() {
  const c = dueCounts(), b = (id, label, n) => `<button type="button" class="${taskFilter === id ? '' : 'quiet'}" aria-pressed="${taskFilter === id}" data-act="taskFilter" data-id="${id}">${label} (${n})</button>`;
  return `<div class="stack filters" role="group" aria-label="Show only">${b('upcoming', 'Upcoming', c.upcoming)}${b('overdue', 'Overdue', c.overdue)}</div>`;
}
const taskEmpty = (none) => taskFilter ? `Nothing ${taskFilter === 'overdue' ? 'overdue' : 'still to do'}. Tap the highlighted button to show all tasks.` : none;
const cycleSections = () => { const l = cycleLists(); return section('Overdue tasks', l.overdue.map(cycleCard), 'Nothing overdue.') + section('Still to do', l.todo.map(cycleCard), 'Nothing outstanding.') + (db.role === 'owner' && l.skipped.length ? section('Skipped', l.skipped.map(cycleCard), '') : ''); };
function itemCard(i) {
  const pr = L.price(S, i, today()), o = pr.offer || pr.upcoming, owner = db.role === 'owner', task = i.kind === 'task';
  const repeat = freq(i);
  const raw = S.offers.get(i.id), left = L.offerLeft(S, i), spent = !!raw && !pr.offer && !pr.upcoming && raw.max > 0 && left === 0 && raw.from <= today() && today() <= raw.to;
  const word = task ? 'Bonus' : 'Discount', lim = o && o.max > 0 ? ` \u00b7 ${left} of ${o.max} left` : '';
  const offer = pr.offer ? `<p class="offer">${word} until ${nice(o.to)}${lim} (normally ${pts(i.points)})</p>` : (o && owner ? `<p class="offer">${word} of ${pts(o.points)} from ${nice(o.from)} to ${nice(o.to)}${lim}</p>`
    : (spent && owner ? `<p class="offer">${task ? `Bonus used up: all ${raw.max} taken` : `Discount finished: all ${raw.max} used`}. Back to ${pts(i.points)}.</p>` : ''));
  const free = task ? L.taskFree(S, i, new Date()) : L.rewardFree(S, i);
  const hold = task ? null : L.held(S, i.id, new Date());
  const away = hold ? `<p class="offer">Unavailable until ${when(hold.until)}</p>` : '';
  let actions;
  if (owner) actions = (task && free ? btn('Assign', 'assign', i.id) : '') + (task && (free || i.repeat === 'adhoc') ? btn('Log as done', 'logDone', i.id) : '') + (task && i.repeat !== 'adhoc' ? btn('Missed', 'missed', i.id, 'quiet') : '') + (task && (cyc(i) || {}).count > 0 ? btn('Do this again', 'again', i.id, 'quiet') : '') + (task && cyc(i) && !cyc(i).active && ['todo', 'overdue'].includes(cyc(i).status) ? btn('Skip', 'skip', i.id, 'quiet') : '') + (task && cyc(i) && cyc(i).status === 'skipped' ? btn('Required again', 'unskip', i.id, 'quiet') : '') + (task ? btn('Add bonus', 'bonusAdd', i.id, 'quiet') : btn('Add discount', 'discAdd', i.id, 'quiet')) + ((o || spent) ? btn(task ? 'End bonus' : 'End discount', 'endOffer', i.id, 'quiet') : '') + btn('Edit', 'edit', i.id, 'quiet') + (task ? btn('Duplicate', 'dupItem', i.id, 'quiet') : '') + btn('Remove', 'archive', i.id, 'quiet') + (task ? '' : btn(hold ? 'Change return time' : 'Make unavailable', 'hold', i.id, 'quiet') + (hold ? btn('Make available now', 'release', i.id, 'quiet') : ''));
  else if (hold) actions = '';
  else if (!free) actions = `<span class="empty">${task ? 'Already taken for now' : 'Already requested'}</span>`;
  else if (task) actions = btn('Start task', 'take', i.id);
  else { const low = lowestCost(i), short = low - odRoom(); actions = short > 0 ? `<span class="empty">${pts(short)} more needed${low < pr.points ? ' even with every discount' : ''}</span>` + btn('Find tasks to earn it', 'earn', i.id, 'quiet') : (low > freePts() ? '<span class="empty od-hint">Takes you into overdraft</span>' : '') + btn('Ask to buy', 'buy', i.id); }
  const bonusHtml = task ? bonusBlock(i, owner) : discBlock(i, owner), star = task ? L.bonusesFor(S, i, today()).length > 0 : (L.discountsFor(S, i, today()).length > 0 ? 'discount' : false);
  const length = i.minutes ? `<small>Timer: ${dur(i)}, ${i.mode === 'fixed' ? `starts at ${esc(i.fixedAt)}` : owner ? `${esc(S.workerName)} chooses when to start` : 'you choose when to start'}</small>` : '';
  return card(i.title, (task ? '+' : '') + pts(pr.points), away + offer + bonusHtml + (task ? cycleNote(i, cyc(i)) : '') + p(i.details) + `<small>${repeat}</small>` + length, actions, hold ? 'unavailable' : '', star);
}
/* Reward discount options: points off or a percentage off, ticked by the worker when asking to buy, added together. */
const discText = (o, base) => (o.kind === 'percent' ? `${o.value}% off (${pts(L.rdOff(o, base))})` : `${pts(o.value)} off`);
/* What a purchase request costs: when discounts are ticked, the cost this phone works out, never the one the other phone names. */
const buyCostOf = d => { const it = S.items.get(d.rewardId); return it && Array.isArray(d.discountIds) && d.discountIds.length ? L.discountCost(S, it, d.discountIds, L.day(new Date())).cost : +d.cost; };
const lowestCost = i => L.discountCost(S, i, L.discountsFor(S, i, today()).map(o => o.id), today()).cost;
function discState(o) {
  if (!o.on) return 'Off';
  if (L.rdLeft(S, o) === 0) return 'Used up';
  if (o.from && today() < o.from) return 'Not started';
  if (o.to && today() > o.to) return 'Ended';
  return 'Available';
}
function discBlock(i, owner) {
  const base = L.price(S, i, today()).points;
  if (!owner) {
    const live = L.discountsFor(S, i, today());
    return live.length ? `<details class="bonuses" open><summary>Discount options (${live.length})</summary>${live.map(o => `<div class="bonus-row"><p class="offer">${esc(o.title)}: ${esc(discText(o, base))}</p>${p(o.note)}<small>${esc(bonusWindow(o))}${o.max > 0 ? ` \u00b7 ${L.rdLeft(S, o)} of ${o.max} left` : ''}</small></div>`).join('')}</details><small>Tick any when you ask to buy; they add together.</small>` : '';
  }
  const all = L.discountAll(S, i.id);
  if (!all.length) return '';
  return `<details class="bonuses" data-item="${esc(i.id)}"${bonusOpen.has(i.id) ? ' open' : ''}><summary>Discounts (${all.length})</summary>${all.map(o => {
    const left = L.rdLeft(S, o);
    return `<div class="bonus-row"><p class="offer">${esc(o.title)}: ${esc(discText(o, base))} \u00b7 ${discState(o)}</p>${p(o.note)}<small>${esc(bonusWindow(o))}${o.max > 0 ? ` \u00b7 ${left} of ${o.max} left (${o.used} used)` : ' \u00b7 no limit'}</small>` +
      `<div class="stack">${btn('Edit', 'discEdit', o.id, 'quiet')}${btn(o.on ? 'Make unavailable' : 'Make available', 'discToggle', o.id, 'quiet')}${o.max > 0 ? btn('Reset count', 'discReset', o.id, 'quiet') : ''}${btn('Delete', 'discDel', o.id, 'quiet')}</div></div>`;
  }).join('')}</details>`;
}
/* Add (itemId) or edit (o) a discount option on a reward. Dates are optional: blank means no start or no end. */
function rewardDiscountForm(itemId, o) {
  const r = S.items.get(o ? o.itemId : itemId), x = o || {};
  form(o ? `Edit discount: ${r.title}` : `New discount: ${r.title}`, [
    { type: 'note', label: `${WRK()} can tick this when asking to buy ${r.title} (normally ${pts(r.points)}). Discounts add together, and the price never goes below 0. A reward can have several.` },
    { name: 'title', label: 'Discount name', value: x.title || '', required: true },
    { name: 'note', label: 'Details (optional)', type: 'textarea', value: x.note || '' },
    { name: 'kind', label: 'Takes off', type: 'select', value: x.kind || 'points', options: [['points', 'A number of points'], ['percent', 'A percentage of the price']] },
    { name: 'value', label: 'Amount (points, or percent from 1 to 100)', type: 'number', value: x.value, required: true },
    { name: 'from', label: 'First day (optional)', type: 'date', value: x.from || '' },
    { name: 'to', label: 'Last day (optional, blank = no end)', type: 'date', value: x.to || '' },
    { name: 'max', label: 'Most times it can be used (0 = no limit)', type: 'number', value: x.max || 0, required: true }
  ], f => {
    if (!f.title.trim()) { alert('Give the discount a name.'); return false; }
    if (!(Number.isInteger(+f.value) && +f.value > 0)) { alert('Enter a whole number more than 0.'); return false; }
    if (f.kind === 'percent' && +f.value > 100) { alert('A percentage can be at most 100.'); return false; }
    if (f.from && f.to && f.to < f.from) { alert('The last day is before the first day.'); return false; }
    if (!(Number.isInteger(+f.max) && +f.max >= 0)) { alert('Enter a whole number of times, or 0 for no limit.'); return false; }
    emit('rdisc.set', { id: o ? o.id : uid(), itemId: o ? o.itemId : itemId, title: f.title.trim(), note: f.note.trim(), kind: f.kind, value: +f.value, from: f.from || '', to: f.to || '', max: +f.max, on: o ? o.on : true });
  }, o ? 'Save' : 'Add');
}
/* Task bonuses on a card. The worker sees the ones open now, with their conditions; the owner sees every one with its controls. */
function bonusWindow(o) { return o.from && o.to ? `${nice(o.from)} to ${nice(o.to)}` : o.to ? `until ${nice(o.to)}` : o.from ? `from ${nice(o.from)}` : 'always available'; }
function bonusState(o) {
  if (!o.on) return 'Off';
  if (L.tbLeft(S, o) === 0) return 'Used up';
  if (o.from && today() < o.from) return 'Not started';
  if (o.to && today() > o.to) return 'Ended';
  return 'Available';
}
const bonusOpen = new Set();   // owner: which task cards have their bonuses expanded, kept across redraws
document.addEventListener('toggle', ev => { const d = ev.target; if (d && d.matches && d.matches('details.bonuses[data-item]')) { if (d.open) bonusOpen.add(d.dataset.item); else bonusOpen.delete(d.dataset.item); } }, true);
function bonusBlock(i, owner) {
  if (!owner) {
    const live = L.bonusesFor(S, i, today());
    return live.length ? `<details class="bonuses" open><summary>Bonus options (${live.length})</summary>${live.map(o => `<div class="bonus-row"><p class="offer">${esc(o.title)}: +${pts(o.points)} extra</p>${p(o.note)}<small>${esc(bonusWindow(o))}${o.max > 0 ? ` \u00b7 ${L.tbLeft(S, o)} of ${o.max} left` : ''}</small></div>`).join('')}</details>` : '';
  }
  const all = L.bonusAll(S, i.id);
  if (!all.length) return '';
  return `<details class="bonuses" data-item="${esc(i.id)}"${bonusOpen.has(i.id) ? ' open' : ''}><summary>Bonuses (${all.length})</summary>${all.map(o => {
    const left = L.tbLeft(S, o);
    return `<div class="bonus-row"><p class="offer">${esc(o.title)}: +${pts(o.points)} extra \u00b7 ${bonusState(o)}</p>${p(o.note)}<small>${esc(bonusWindow(o))}${o.max > 0 ? ` \u00b7 ${left} of ${o.max} left (${o.used} used)` : ' \u00b7 no limit'}</small>` +
      `<div class="stack">${btn('Edit', 'bonusEdit', o.id, 'quiet')}${btn(o.on ? 'Make unavailable' : 'Make available', 'bonusToggle', o.id, 'quiet')}${o.max > 0 ? btn('Reset count', 'bonusReset', o.id, 'quiet') : ''}${btn('Delete', 'bonusDel', o.id, 'quiet')}</div></div>`;
  }).join('')}</details>`;
}
/* A countdown for a task or reward with a duration. Both phones count down from the same start time. */
function timerLine(x) {
  if (!x.minutes) return '';
  const st = L.timerStatus(x, new Date()), end = L.timerEnd(x);
  if (st === 'running') return `<p class="due"><b class="count" data-until="${end.toISOString()}">${left(end)}</b> left on the ${dur(x)} timer</p>`;
  if (st === 'scheduled') return `<p class="due">${dur(x)} timer starts ${esc(when(x.timer.start))}</p>`;
  if (st === 'ended') return `<small>${dur(x)} timer finished ${esc(when(end))}</small>`;
  return `<small>${dur(x)} timer: ${x.mode === 'fixed' ? `starts at ${esc(x.fixedAt)} on the day` : 'not started yet'}</small>`;
}
/* Worker: a task they were given, with bonus options still open that they have not added. */
const canAddBonus = j => { const it = j.taskId && S.items.get(j.taskId); return !!it && L.bonusesFor(S, it, today()).some(o => !(j.bonuses || []).some(b => b.id === o.id)); };
const canStart = x => x.minutes > 0 && x.mode === 'worker' && !x.timer;
/* Owner: a timer that has not started (or is waiting for its fixed time) can be started now. */
const canBegin = x => x.minutes > 0 && ['idle', 'scheduled'].includes(L.timerStatus(x, new Date()));
const progressLine = j => {
  if (!j.updates || !j.updates.length || !['accepted', 'redo', 'submitted'].includes(j.status)) return '';
  const pct = Math.max(0, Math.min(100, +j.progress || 0));
  return `<div class="bar"><i style="width:${pct}%"></i></div><small>Progress ${pct}%</small>` + j.updates.slice(-3).reverse().map(u => p(`${nice(u.at)} \u00b7 ${+u.pct}%${u.note ? ': ' + u.note : ''}`)).join('');
};
function jobCard(j) {
  const owner = db.role === 'owner';
  const label = { offered: 'Requested', accepted: 'In progress', redo: 'Redo', submitted: 'Awaiting ranking', done: 'Ranked', rejected: 'Rejected', declined: 'Declined', dropped: 'Given up', withdrawn: 'Withdrawn', failed: 'Failed' }[j.status];
  let a = '';
  if (owner && j.status === 'submitted') a = btn('Rank', 'grade', j.id) + btn('Redo', 'redo', j.id, 'quiet') + btn('Reject', 'reject', j.id, 'quiet');
  else if (owner && OPEN.includes(j.status)) a = (['accepted', 'redo'].includes(j.status) && canBegin(j) ? btn(`Start ${dur(j)} timer now`, 'beginTimer', j.id) : '') + btn('Deadline / mandatory', 'terms', j.id, 'quiet') + btn('Withdraw', 'withdraw', j.id, 'quiet');
  else if (!owner && j.status === 'offered') a = btn('Start task', 'accept', j.id) + btn('Decline', 'decline', j.id, 'quiet');
  else if (!owner && L.expired(j, new Date())) a = j.extension ? `<span class="empty">Extension to ${esc(when(j.extension))} requested</span>` : btn('Request extension', 'extend', j.id) + btn('Mark as failed', 'fail', j.id, 'quiet');
  else if (!owner && ['accepted', 'redo'].includes(j.status)) a = btn('Mark done', 'submit', j.id) + btn('Update progress', 'progress', j.id, 'quiet') + (canStart(j) ? btn(`Start ${dur(j)} timer`, 'startTimer', j.id) : '') + (canAddBonus(j) ? btn('Add bonus options', 'addBonus', j.id, 'quiet') : '') + (j.mandatory ? '' : btn('Give up', 'drop', j.id, 'quiet'));
  if (owner && j.status === 'failed' && !j.penaltyDue && !j.resent) a = btn('Send again', 'resend', j.id, 'quiet');
  const value = j.status === 'done' ? `+${pts(j.award)}` : (j.points ? pts(j.points) : 'To be valued');
  const bonusNote = (j.bonuses || []).map(b => { const r = (j.bonusResults || {})[b.id]; return `<p class="offer">${STAR}Bonus: ${esc(b.title)} (+${pts(b.points)} extra${j.status === 'done' && r ? (r.pct > 0 ? `, ${r.pct}% earned: ${pts(r.award)}` : ', not earned') : ''})</p>${p(b.note)}`; }).join('');
  return card(j.title, value, (j.mandatory ? tag : '') + bonusNote + `<small>${label}${j.waiting ? ' (waiting for ' + OWN() + ')' : ''} · ${nice(j.at)}</small>` + dueLine(j, j.sentAt) + (['offered', 'accepted', 'redo', 'submitted'].includes(j.status) ? timerLine(j) : '') + progressLine(j) + p(j.note) + (j.feedback ? p('Feedback: ' + j.feedback) : ''), a, j.mandatory && !['done', 'rejected', 'withdrawn', 'failed'].includes(j.status) ? 'mandatory' : '');
}
function buyCard(b) {
  const owner = db.role === 'owner';
  const label = { pending: 'Awaiting approval', countered: 'New price suggested', approved: 'Approved', delivered: 'Approved', declined: 'Declined', cancelled: 'Cancelled' }[b.status];
  let a = '';
  if (owner && b.status === 'pending') a = btn('Approve', 'approve', b.id) + btn('Change price', 'counter', b.id, 'quiet') + btn('Decline', 'declineBuy', b.id, 'quiet');
  else if (!owner && b.status === 'countered' && !b.agreeing) a = (rewardsOff() ? '' : btn('Accept price', 'agree', b.id)) + btn('Cancel', 'cancelBuy', b.id, 'quiet');
  else if (!owner && b.status === 'pending') a = btn('Cancel', 'cancelBuy', b.id, 'quiet');
  else if (!owner && ['approved', 'delivered'].includes(b.status) && canStart(b)) a = btn(`Start ${dur(b)} timer`, 'startTimer', b.id);
  else if (owner && ['approved', 'delivered'].includes(b.status) && canBegin(b)) a = btn(`Start ${dur(b)} timer now`, 'beginTimer', b.id);
  return card(b.title, pts(b.cost), `<small>${label}${b.waiting ? ' (waiting for ' + OWN() + ')' : ''} · ${nice(b.at)}</small>` + ((b.discounts || []).length ? `<p class="offer">Discounts: ${b.discounts.map(x => `${esc(x.title)} (${pts(x.off)} off)`).join(', ')} (was ${pts(b.base)})</p>` : '') + (['approved', 'delivered'].includes(b.status) ? timerLine(b) : '') + p(b.reason), a);
}
/* Owner only: a line can be hidden from the list with the closed eye. That only hides the line, the points stay.
   "Show hidden" brings hidden lines back for a look, each with an open eye that unhides it. */
let showHidden = false;
/* Tab bar icons: plain line icons in the same style as the eye and bin. They carry no words; the label under each one does. */
const TAB_ICONS = {
  'Inbox': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
  'To do': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  'Tasks': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>',
  'Rewards': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>',
  'Rules': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  'Penalties': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  'Restrictions': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  'Points': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  'Settings': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
};
const SAVE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';
const EYE = { open: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  shut: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>' };
const eyeBtn = (id, hidden, kind = 'hist') => `<button type="button" class="quiet eye" data-act="${kind}${hidden ? 'Show' : 'Hide'}" data-id="${esc(id)}" aria-label="${hidden ? 'Unhide this entry' : 'Hide this entry from the history'}" title="${hidden ? 'Unhide' : 'Hide from the history'}">${hidden ? EYE.open : EYE.shut}</button>`;
const TRASH = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';
const trashBtn = (id, kind) => `<button type="button" class="quiet eye trash" data-act="${kind}Purge" data-id="${esc(id)}" aria-label="Delete this entry permanently" title="Delete for good">${TRASH}</button>`;
/* ----- Pick a random task (owner) ----- */
const REFRESH = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>';
let randomPick = null;   // the suggested task's id, while the suggestion is showing
/* Tasks that can be given right now: not taken, and not already done or skipped this period. */
const pickable = () => items('task').filter(i => { if (!L.taskFree(S, i, new Date())) return false; const c = cyc(i); return !c || !['done', 'skipped'].includes(c.status); });
function pickRandom() {
  const all = pickable(), others = all.filter(i => i.id !== randomPick), from = others.length ? others : all;
  if (!from.length) { randomPick = null; alert('No tasks can be given right now: they are all taken, done or skipped for now.'); return render(); }
  randomPick = from[Math.floor(Math.random() * from.length)].id; render();
}
function randomCard() {
  const i = randomPick && S.items.get(randomPick);
  if (!i || !pickable().some(x => x.id === i.id)) { randomPick = null; return ''; }
  const pr = L.price(S, i, today()), again = `<button type="button" class="quiet eye" data-act="randomNext" data-id="" aria-label="Suggest another task" title="Suggest another">${REFRESH}</button>`;
  return `<article class="random-pick"><div class="row"><h3><small>Random pick</small><br>${esc(i.title)}</h3><span class="pts"><b class="badge">+${esc(pts(pr.points))}</b>${again}</span></div>${p(i.details)}<small>${esc(freq(i))}</small><div class="actions">${btn('Assign now', 'randomAssign', i.id)}${btn('Close', 'randomClose', '', 'quiet')}</div></article>`;
}
function history() {
  const owner = db.role === 'owner', hid = owner ? S.hiddenHist : new Set(), all = S.ledger.slice().reverse();
  const count = all.filter(l => hid.has(l.id)).length;
  if (!count) showHidden = false;   // nothing left to show: the next hidden line starts out hidden
  const rows = all.filter(l => showHidden || !hid.has(l.id)).map(l => {
    const isHid = hid.has(l.id);
    const pts = `<b class="badge">${(l.amount > 0 ? '+' : '') + l.amount}</b>`;
    return `<article class="${isHid ? 'hid' : ''}"><div class="row"><h3>${esc(l.reason)}</h3><span class="pts">${pts}${owner ? eyeBtn(l.id, isHid, 'hist') : ''}</span></div><small>${nice(l.at)} · balance ${l.balance}${isHid ? ' · hidden' : ''}</small></article>`;
  });
  const toggle = owner && count ? `<div class="stack" style="margin-bottom:10px">${btn(showHidden ? `Hide the ${count} hidden again` : `Show hidden (${count})`, 'histToggle', '', 'quiet')}</div>` : '';
  return toggle ? [toggle, ...(rows.length ? rows : ['<p class="empty">Everything here is hidden.</p>'])] : rows;
}

function describe(r) {
  const count = r.d.of > 1 ? ` (${+r.d.n} of ${+r.d.of})` : '';
  const d = r.d, job = S.jobs.get(d.jobId), buy = S.buys.get(d.buyId), item = S.items.get(d.taskId);
  const task = (item && item.title) || (job && job.title) || d.title || queuedTitle(d.jobId) || 'a task';
  const reward = (buy && buy.title) || d.title || 'a reward';
  return { 'job.accept': `Take on: ${task}`, 'job.decline': `Decline: ${task}`, 'job.drop': `Give up: ${task}`, 'job.submit': `Done: ${task}`, 'job.extend': `More time: ${task}`, 'job.fail': `Failed: ${task}`, 'job.progress': `Progress: ${task}`, 'rule.break': `Broke a rule: ${d.title || 'a rule'}`, 'job.bonus': `Add bonus options: ${task}`,
    'loan.request': `Loan: ${pts(+d.amount || 0)}`, 'loan.repay': `Loan repayment: ${pts(+d.amount || 0)}`,
    'save.open': `Open savings: ${((S.saveTypes.get(d.typeId) || {}).title) || 'account'}, ${pts(+d.amount || 0)}`, 'save.in': `Pay into savings: ${pts(+d.amount || 0)}`, 'save.out': `Take out of savings: ${pts(+d.amount || 0)}`, 'job.log': `Done: ${task}`,
    'buy.request': `Buy: ${reward}`, 'buy.cancel': `Cancel: ${reward}`, 'buy.agree': `Accept new price: ${reward}`, 'item.suggest': `New ${d.kind === 'reward' ? 'reward' : 'task'}: ${d.title}`, 'item.start': `Start timer: ${(S.jobs.get(d.jobId) || S.buys.get(d.buyId) || {}).title || 'item'}`, 'restr.lift': `Lift early: ${(S.restrs.get(d.restrId) || {}).title || 'restriction'}` }[r.type] + count;
}
function queuedTitle(jobId) {
  const r = jobId && (db.queue || waiting()).find(q => q.d.jobId === jobId && q.d.taskId);
  const i = r && S.items.get(r.d.taskId);
  return i && i.title;
}
function requestCard(r, n) {
  const d = r.d, ok = L.can(S, r), job0 = S.jobs.get(d.jobId);
  const earlier = !ok && db.queue.slice(0, n).some(q => (d.jobId && q.d.jobId === d.jobId) || (d.buyId && q.d.buyId === d.buyId) || (d.taskId && q.d.taskId === d.taskId));
  const item = S.items.get(d.taskId || d.rewardId), now = item ? L.price(S, item, L.day(new Date(r.at))).points : null;
  let value = '', body = `<small>Asked ${nice(r.at)}</small>` + p(d.note), a;
  const dc = r.type === 'buy.request' && item && Array.isArray(d.discountIds) && d.discountIds.length ? L.discountCost(S, item, d.discountIds, L.day(new Date())) : null;
  if (r.type === 'buy.request') value = pts(dc ? dc.cost : +d.cost || 0);
  if (dc) body += `<p class="offer">Discounts: ${dc.list.map(x => `${esc(x.title)} (${pts(x.off)} off)`).join(', ') || 'none are open now'} (price ${pts(dc.base)})</p>`;
  if (r.type === 'loan.request') { value = pts(+d.amount || 0); body += p(`Wants to borrow ${pts(+d.amount || 0)}. ${loanTermsText(S.loanSetup)}. Interest starts at the next 8am after you approve.`); }
  else if (r.type === 'job.log' || r.type === 'item.suggest' || (r.type === 'job.accept' && d.taskId)) value = pts(+d.points || 0);
  if (value && now !== null && !dc && now !== +(d.cost ?? d.points)) body += `<p class="offer">Your list says ${pts(now)}. Check before approving.</p>`;
  if (ok && r.type === 'buy.request') body += odNotice(dc ? dc.cost : +d.cost || 0);
  if (ok && r.type === 'buy.agree' && S.buys.get(d.buyId)) body += odNotice(S.buys.get(d.buyId).cost);
  if (r.type === 'item.suggest') body += p(d.details) + p('How often: ' + (howOften[d.repeat] || 'One-off'));
  if (r.type === 'job.extend') body += p('Wants until ' + when(d.due));
  if (r.type === 'restr.lift') {
    const rr = S.restrs.get(d.restrId);
    body += p(rr ? `Restriction: ${rr.title}${rr.end ? ` (ends ${when(rr.end)})` : ''}` : '') + (+d.points > 0 ? p(`Offers ${pts(+d.points)} to lift it early.`) : p(`Offers this instead: ${d.alt} (until ${d.altEnd ? when(d.altEnd) : '?'})`));
  }
  if (earlier) a = '<span class="empty">Decide the earlier request first</span>';
  else if (!ok && r.type === 'job.submit' && L.expired(job0, r.at)) { body += p('Marked done after the deadline.'); a = btn('Turn down', 'reqReject', r.id, 'quiet'); }
  else if (!ok && /^buy\.(request|agree)$/.test(r.type) && (L.locked(S, r.at) || L.buyBlock(S, r.at))) { body += p(L.locked(S, r.at) ? 'Asked during penalty mode.' : `Asked while \u201c${L.buyBlock(S, r.at).title}\u201d stopped buying rewards.`); a = btn('Turn down', 'reqReject', r.id, 'quiet'); }
  else if (!ok && r.type === 'restr.lift') { body += p('The restriction has already ended, or the offer no longer works (for example, not enough points).'); a = btn('Turn down', 'reqReject', r.id, 'quiet'); }
  else if (!ok) { const h = r.type === 'buy.request' && L.held(S, d.rewardId, r.at); body += p(h ? `Asked while this reward was unavailable (until ${when(h.until)}).` : 'This no longer matches your list.'); a = btn('Dismiss', 'reqReject', r.id, 'quiet'); }
  else if (r.type === 'rule.break') { const rule = S.rules.get(d.ruleId), f = ruleLink(rule); body += `<p class="pre"><b>How:</b> ${esc(d.details)}</p>` + (f ? p(`Linked to this rule: ${f.title} (${fineWhat(f)})`) : ''); a = btn('Choose what applies', 'reqBreak', r.id) + btn('No penalty', 'reqApprove', r.id, 'quiet') + btn('Turn down', 'reqReject', r.id, 'quiet'); }
  else if (r.type === 'job.drop') a = btn('Approve', 'reqApprove', r.id) + btn('Approve with penalty', 'reqDrop', r.id) + btn('Turn down', 'reqReject', r.id, 'quiet');
  else if (r.type === 'job.submit') a = btn('Rank', 'reqGrade', r.id) + btn('Redo', 'reqRedo', r.id, 'quiet') + btn('Turn down', 'reqReject', r.id, 'quiet');
  else if (r.type === 'job.log') a = btn('Amend and rank', 'reqGrade', r.id) + btn('Turn down', 'reqReject', r.id, 'quiet');
  else if (r.type === 'job.extend') a = btn('Approve', 'reqApprove', r.id) + btn('Change date', 'reqExtend', r.id, 'quiet') + btn('Turn down', 'reqReject', r.id, 'quiet');
  else if (r.type === 'item.suggest') a = btn('Amend and add', 'reqItem', r.id) + btn('Turn down', 'reqReject', r.id, 'quiet');
  else if (r.type === 'restr.lift') a = btn('Approve', 'reqApprove', r.id) + btn('Amend', 'reqLift', r.id, 'quiet') + btn('Turn down', 'reqReject', r.id, 'quiet');
  else a = btn('Approve', 'reqApprove', r.id) + (r.type === 'buy.request' ? btn('Amend', 'reqPrice', r.id, 'quiet') : '') + (r.type === 'loan.request' ? btn('Change amount', 'reqLoan', r.id, 'quiet') : '') + (r.type === 'job.accept' && d.taskId ? btn('Amend', 'reqPoints', r.id, 'quiet') : '') + btn('Turn down', 'reqReject', r.id, 'quiet');
  const job = S.jobs.get(d.jobId);
  if (job && job.mandatory) body = tag + body;
  if (job && r.type === 'job.submit') body += dueLine(job, r.at) + (job.due ? p('Marked done ' + when(r.at)) : '');
  return card(describe(r), value, body, a, job && job.mandatory ? 'mandatory' : '');
}
const refused = () => S.refused.slice(-8).reverse().map(x => card(x.what, '', `<small>Turned down · ${nice(x.at)}</small>` + p(x.reason)));
const suggestions = () => waiting().filter(r => r.type === 'item.suggest').map(r => card(describe(r), pts(+r.d.points || 0), `<small>${howOften[r.d.repeat] || 'One-off'} · waiting for ${OWN()}</small>`));
/* ---------- Worker Rulebook ---------- */
const queries = {}; // search text, per tab
const searchBox = what => `<input type="search" id="find" placeholder="Search ${what}" aria-label="Search ${what}" value="${esc(queries[tab])}" autocomplete="off" autocorrect="off">`;
const groupsOf = list => [...new Set(list.map(x => x.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en-GB'));
/* A searchable list under group headings; anything without a group comes last. */
function grouped(title, things, cardOf, empty, what) {
  if (!things.length) return section(title, [], empty);
  const names = groupsOf(things), rest = things.filter(x => !x.group);
  const block = (name, list) => `<section class="grp">${name ? `<h4>${esc(name)}</h4>` : ''}${list.map(x => `<div class="hit" data-text="${esc([x.title, x.details, x.group || (names.length ? 'other' : '')].join(' ').toLowerCase())}">${cardOf(x)}</div>`).join('')}</section>`;
  return `<h2>${title}</h2>${searchBox(what)}${names.map(n => block(n, things.filter(x => x.group === n))).join('')}${rest.length ? block(names.length ? 'Other' : '', rest) : ''}<p class="empty" id="nomatch" hidden>Nothing matches your search.</p>`;
}
const groupFields = (list, current) => [
  { name: 'group', label: 'Group', type: 'select', value: current || '', options: [['', 'No group'], ...groupsOf(list).map(g => [g, g])] },
  { name: 'newGroup', label: 'Or start a new group (optional)' }
];
/* Reuse an existing group if only the capitals differ. */
const pickGroup = (f, list) => { const n = (f.newGroup || '').trim(); return n ? (groupsOf(list).find(g => g.toLowerCase() === n.toLowerCase()) || n) : f.group; };
const REPEATING_FOR_CUSTOM = ['daily', 'weekly', 'monthly'];
/* How often, in words: "Once a week", or "3 times a week" for a task wanted several times in each period. */
const freq = i => { const n = L.needs(i); return n > 1 ? `${n} times a ${{ daily: 'day', weekly: 'week', monthly: 'month' }[i.repeat]}` : howOften[i.repeat]; };
const howOften = { once: 'One-off', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', adhoc: 'Ad hoc', repeat: 'Buy again any time' };
const repeatOptions = kind => (kind === 'task' ? [['once', 'One-off'], ['daily', 'Once a day'], ['weekly', 'Once a week'], ['monthly', 'Once a month'], ['adhoc', 'Ad hoc (any number of times)']] : [['once', 'One-off'], ['repeat', 'Can be bought again']]);
/* Missed deadlines the owner still has to deal with. */
const penaltiesDue = () => [...S.jobs.values()].filter(j => j.penaltyDue || (L.expired(j, new Date()) && !db.queue.some(q => q.type === 'job.submit' && q.d.jobId === j.id && new Date(q.at) <= new Date(j.due))));
function penaltyCard(j) {
  const asked = db.queue.some(q => q.d.jobId === j.id && ['job.submit', 'job.extend', 'job.fail'].includes(q.type));
  const open = OPEN.includes(j.status), fine = j.penalty > 0 && j.fined === undefined;
  const info = asked ? `<p>${WRK()} has sent a request about this. Answer it below first.</p>`
    : fine ? `<p>Not yet deducted. ${WRK()} cannot see this.</p>` : '<p>Not completed in time.</p>';
  const a = asked ? '' : (fine ? btn('Deduct and close', 'penalty', j.id) + btn('Waive and close', 'waive', j.id, 'quiet') : btn('Close as failed', 'closeFailed', j.id))
    + (open ? btn('Give more time', 'terms', j.id, 'quiet') : '');
  return card(j.title, fine ? `−${pts(j.penalty)}` : '', tag + dueLine(j, j.sentAt) + info, a, 'mandatory');
}
const themes = () => [...S.themes.values()].filter(t => !t.deleted);
const rulesIn = id => [...S.rules.values()].filter(r => r.themeId === id && !r.deleted);
/* What the worker has already told the owner about a rule, newest first. */
function breakReports(r) {
  const list = (S.breaks || []).filter(b => b.ruleId === r.id).slice(-3).reverse();
  return list.map(b => `<p class="due">${b.waiting ? `You told ${esc(OWN())} on ${esc(when(b.at))}. Waiting for ${esc(OWN())} to decide.` : `You told ${esc(OWN())} on ${esc(when(b.at))}. ${esc(OWN())} has dealt with it.`}</p>`).join('');
}
function rulebook() {
  const owner = db.role === 'owner';
  const body = themes().map(t => `<section class="theme" data-theme-title="${esc(t.title.toLowerCase())}"><h2>${esc(t.title)}</h2>
    ${owner ? `<div class="actions">${btn('Add item', 'newRule', t.id)}${btn('Rename', 'editTheme', t.id, 'quiet')}${btn('Delete theme', 'delTheme', t.id, 'quiet')}</div>` : ''}
    ${rulesIn(t.id).map(r => `<article class="rule" data-text="${esc((r.title + ' ' + r.text).toLowerCase())}"><h3>${esc(r.title)}</h3><p class="pre">${esc(r.text)}</p>${owner ? ruleActions(r) : breakReports(r) + (r.warn || r.warnR ? `<p class="late">Break this and ${[r.warn ? 'lose ' + pts(r.warn) : '', r.warnR ? 'a restriction may apply' : ''].filter(Boolean).join(', and ')}</p>` : '') + `<div class="actions">${btn('Tell ' + OWN() + ' I broke this', 'ruleBreak', r.id, 'quiet')}</div>`}</article>`).join('') || '<p class="empty none">No items yet.</p>'}</section>`).join('');
  return `<h2 class="title">${esc(WRK())}'s Rulebook</h2>
    ${searchBox('rules')}
    ${owner ? `<div class="stack">${btn('New theme', 'newTheme')}</div>` : ''}
    ${body || `<p class="empty">${owner ? 'Add a theme, such as Cleaning or Safety, then add rules under it.' : 'No rules yet. They arrive with the next update from ' + OWN() + '.'}</p>`}
    <p class="empty" id="nomatch" hidden>Nothing matches your search.</p>`;
}
/* Filter in place so the keyboard stays up. Every word typed must appear. */
function filterRules() {
  const words = (queries[tab] || '').toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  document.querySelectorAll('.grp').forEach(sec => {
    sec.querySelectorAll('.hit').forEach(a => { a.hidden = !words.every(w => a.dataset.text.includes(w)); });
    sec.hidden = !sec.querySelector('.hit:not([hidden])');
    if (!sec.hidden) shown++;
  });
  document.querySelectorAll('.theme').forEach(sec => {
    let any = false;
    sec.querySelectorAll('.rule').forEach(a => {
      const hay = sec.dataset.themeTitle + ' ' + a.dataset.text;
      a.hidden = !words.every(w => hay.includes(w));
      if (!a.hidden) any = true;
    });
    sec.hidden = words.length > 0 && !any && !words.every(w => sec.dataset.themeTitle.includes(w));
    if (!sec.hidden) shown++;
  });
  const none = $('#nomatch');
  if (none) none.hidden = !words.length || shown > 0;
}
function themeForm(id) {
  const t = S.themes.get(id) || {};
  form(id ? 'Rename theme' : 'New theme', [{ name: 'title', label: 'Theme name', value: t.title, required: true }], f => {
    if (!f.title.trim()) return false;
    emit('theme.save', { id: id || uid(), title: f.title.trim() });
  });
}
function ruleForm(themeId, id) {
  const r = S.rules.get(id) || { themeId };
  form(id ? 'Edit item' : 'New item', [
    { name: 'themeId', label: 'Theme', type: 'select', value: r.themeId, options: themes().map(t => [t.id, t.title]) },
    { name: 'title', label: 'Title', value: r.title, required: true },
    { name: 'text', label: 'Rules and requirements (up to 5,000 characters)', type: 'textarea', value: r.text, required: true },
    { type: 'note', label: 'If this rule is broken (all optional, and only you see these). Tick any mix; they fill in the form when a break is reported or you tap Apply.' },
    ...(fines().length ? [{ name: 'fineIds', label: 'Saved penalties', type: 'checks', value: ruleFineIds(r).filter(id => { const x = S.fines.get(id); return x && !x.deleted; }), options: fines().map(f => [f.id, `${f.title} (${fineWhat(f)})`]) }] : []),
    ...(restrList().length ? [{ name: 'restrIds', label: 'Restrictions', type: 'checks', value: (r.restrIds || []).filter(id => S.restrList.get(id) && !S.restrList.get(id).deleted), options: restrList().map(x => [x.id, restrLabel(x)]) }] : []),
    ...(items('task').length ? [{ name: 'taskIds', label: 'Mandatory tasks', type: 'checks', value: (r.taskIds || []).filter(id => { const t = S.items.get(id); return t && !t.archived; }), options: items('task').map(t => [t.id, t.title]) }] : []),
    ...(fines().length || restrList().length || items('task').length ? [] : [{ type: 'note', label: 'To choose some, first add penalties, saved restrictions or tasks.' }])
  ], f => {
    if (!f.title.trim() || !f.text.trim()) return false;
    if (f.text.length > 5000) { alert('That is over 5,000 characters. Split it into two items.'); return false; }
    emit('rule.save', { id: id || uid(), themeId: f.themeId, title: f.title.trim(), text: f.text.trim(), ...ruleWarn({ fineIds: f.fineIds || [], restrIds: f.restrIds || [], taskIds: f.taskIds || [] }) });
  });
}

/* The penalty linked to a rule. Always null for the worker, who never receives the penalty list. */
const ruleFineIds = r => (r && Array.isArray(r.fineIds) && r.fineIds.length ? r.fineIds : r && r.fineId ? [r.fineId] : []);
/* Everything linked to a rule, as one penalty-shaped object: the penalties ticked (their points added up, their restrictions and tasks joined) plus any restrictions and tasks ticked directly. Null for the worker, and when nothing live is linked. */
const ruleLink = r => {
  if (!r || db.role !== 'owner') return null;
  const fs = ruleFineIds(r).map(id => S.fines.get(id)).filter(f => f && !f.deleted), uniq = a => [...new Set(a)];
  const restrIds = uniq([...fs.flatMap(f => f.restrIds || []), ...(r.restrIds || [])]).filter(id => { const t = S.restrList.get(id); return t && !t.deleted; });
  const taskIds = uniq([...fs.flatMap(f => f.taskIds || []), ...(r.taskIds || [])]).filter(id => { const t = S.items.get(id); return t && !t.archived; });
  const points = fs.reduce((n, f) => n + (f.points || 0), 0);
  if (!points && !restrIds.length && !taskIds.length) return null;
  const tpls = restrIds.map(id => S.restrList.get(id));
  return { id: '', title: fs.map(f => f.title).join(' + ') || tpls.map(t => t.title).join(' + ') || r.title, points, restrId: restrIds[0] || '', restrIds, taskIds, fines: fs };
};
/* What the worker is told: only the points and whether a restriction may apply. */
const ruleWarn = x => { const l = ruleLink({ ...x }); return { fineId: (x.fineIds || [])[0] || '', fineIds: x.fineIds || [], restrIds: x.restrIds || [], taskIds: x.taskIds || [], warn: l ? l.points : 0, warnR: !!(l && l.restrIds.length) }; };
function ruleActions(r) {
  const f = ruleLink(r);
  return `${f ? `<p class="due">If broken: ${esc(f.title)} (${esc(fineWhat(f))})</p>` : ''}<div class="actions">${f ? btn('Apply penalty', 'breach', r.id) : ''}${btn('Edit', 'editRule', r.id, 'quiet')}${btn('Delete', 'delRule', r.id, 'quiet')}</div>`;
}
/* The worker is told only the number of points. Bring it up to date before sharing,
   in case the linked penalty has since been changed or deleted. */
function syncWarnings() {
  for (const r of [...S.rules.values()].filter(x => !x.deleted)) {
    const w = ruleWarn({ fineIds: ruleFineIds(r), restrIds: r.restrIds || [], taskIds: r.taskIds || [] });
    if (r.warn !== w.warn || !!r.warnR !== w.warnR) emit('rule.save', { id: r.id, themeId: r.themeId, title: r.title, text: r.text, ...w });
  }
}
/* Take a penalty off the worker's points, after a confirming form. */
/* ----- Overdraft ----- */
const freePts = () => S.balance - (S.reserved || 0);
const odRoom = () => freePts() + (S.overdraft ? S.overdraft.limit : 0);   // what the worker may spend, overdraft included
const odOn = () => { const o = S.overdraft; return !!o && (o.limit > 0 || (o.kind !== 'none' && o.value > 0) || o.restrs.length > 0); };
const odChargeWords = o => o.kind === 'percent' && o.value ? `${o.value}% of the amount below zero (rounded up)` : o.kind === 'fixed' && o.value ? pts(o.value) : '';
/* What being below zero means, worked out for a balance of `after`. */
function odTerms(after) {
  const o = S.overdraft, c = L.odCharge(o, after), r = o.restrs.map(x => x.title);
  return [c ? `While below zero, ${odChargeWords(o)} comes off at 8am each day: at ${after} pts that is ${c.text}.` : 'No points come off each day.',
    r.length ? `These restrictions apply until the balance is back to 0 or more: ${r.join(', ')}.` : ''].filter(Boolean).join(' ');
}
/* Owner: may this purchase be approved? Asks first when it would take the balance below zero; refuses past the limit. */
function ownerOdOk(cost) {
  const after = S.balance - cost, lim = S.overdraft.limit;
  if (after >= 0) return true;
  if (after < -lim) { alert(lim ? `Approving would take ${WRK()} to ${after} pts, past the overdraft limit of \u2212${lim} pts. Turn it down, or amend the price.` : `Not enough points: balance ${S.balance}, cost ${cost}.`); return false; }
  return confirm(`Approving puts ${WRK()} into overdraft: ${S.balance} \u2192 ${after} pts.\n\n${odTerms(after)}\n\nApprove anyway? Cancel to leave it, then you can turn it down.`);
}
/* Worker: may they ask for this, and have they agreed to go below zero? */
function workerOdOk(cost, what) {
  const free = freePts(), after = free - cost;
  if (after >= 0) return true;
  if (cost > odRoom()) { alert(S.overdraft.limit ? `That is more than your free points (${free}) plus your overdraft (${S.overdraft.limit}).` : 'You do not have that many free points.'); return false; }
  return confirm(`${what}\n\nThis takes you into overdraft: your free points go from ${free} to ${after}.\n\n${odTerms(after)}\n\n${OWN()} can still turn it down. Send the request?`);
}
const odNotice = cost => { const after = S.balance - cost; if (after >= 0) return ''; const past = after < -S.overdraft.limit;
  return `<p class="late"><b>${past ? 'Past the overdraft limit.' : 'Overdraft.'}</b> Approving takes ${esc(WRK())} from ${S.balance} to ${after} pts${past ? `, below the limit of \u2212${S.overdraft.limit} pts. You can turn it down or amend the price` : ''}. ${esc(odTerms(after))}</p>`; };
function odSection() {
  const o = S.overdraft, owner = db.role === 'owner';
  if (!owner && !odOn()) return '';
  const now = S.balance < 0 ? (c => `<p class="late"><b>In overdraft now:</b> ${S.balance} pts.${c ? ` Next charge at 8am: ${esc(c.text)}.` : ''}</p>`)(L.odCharge(o, S.balance)) : '';
  const body = odOn() ? now + p(`Can go down to \u2212${o.limit} pts to buy rewards.`) + p(odChargeWords(o) ? `Each day at 8am while below zero, ${odChargeWords(o)} comes off.` : 'Nothing comes off each day.') +
      (o.restrs.length ? `<p>While below zero: ${o.restrs.map(x => esc(x.title)).join(', ')}. ${owner ? 'They end' : 'These end'} by themselves when the balance is back to 0 or more.</p>${restrPills({ noEarn: o.restrs.some(x => x.noEarn), noBuy: o.restrs.some(x => x.noBuy) })}` : '')
    : now + p(`Off: ${esc(WRK())} cannot go below zero to buy rewards.`);
  return section('Overdraft', [card('Overdraft', odOn() ? '\u2212' + pts(o.limit) : 'Off', body, owner ? btn('Set up overdraft', 'overdraft', '', 'quiet') : '')], '');
}
/* ---------- savings accounts ---------- */
const saveTypes = () => [...S.saveTypes.values()].filter(t => !t.deleted);
const saveRate = t => !t ? '' : !(t.value > 0) ? 'No interest' : t.kind === 'percent' ? `${t.value}% of the balance a day` : `${pts(t.value)} a day`;
const saveTerms = t => [saveRate(t) + ', paid in at 8am', t.min > 0 ? `at least ${pts(t.min)} in it` : '', t.max > 0 ? `up to ${pts(t.max)} paid in` : '', t.secs > 0 ? `locked for ${L.fmtDuration(t.secs)} from opening, then everything comes back by itself` : 'take points out at any time'].filter(Boolean).join(' \u00b7 ');
const saveName = a => `${a.title}${[...S.savings.values()].filter(x => x.typeId === a.typeId).length > 1 ? ' #' + a.n : ''}`;
const openAccounts = () => [...S.savings.values()].filter(a => !a.closedAt);
function savingsSection() {
  const owner = db.role === 'owner', types = saveTypes(), accts = openAccounts(), now = new Date();
  if (!owner && !accts.length && !types.some(t => t.on)) return '';
  const total = accts.reduce((n, a) => n + a.balance, 0);
  const acctCard = a => {
    const t = S.saveTypes.get(a.typeId), locked = L.saveLocked(a, now), next = L.saveInterest(t, a.balance);
    const back = a.lockUntil ? (locked ? `<p class="due">Points come back to spend on <b>${esc(when(a.lockUntil))}</b>. Nothing can be taken out before then.</p>` : `<p class="due">Due back now: the points return when ${esc(OWN())}'s phone records it.</p>`) : p('Points can be taken out at any time.');
    const body = (a.waiting ? `<p class="empty">Waiting for ${esc(OWN())}'s phone to take it.</p>` : '') + (a.pending ? `<p class="empty">Waiting: ${a.pending > 0 ? '+' : ''}${pts(a.pending)}</p>` : '') + back +
      p(saveTerms(t)) + (a.lastInterest && a.lastInterest.amount ? `<p>Last interest: +${pts(a.lastInterest.amount)}, recorded ${esc(nice(a.lastInterest.at))}</p>` : '') + (next && next.amount > 0 ? `<small>Expected at the next 8am: ${esc(next.text)}</small>` : '') + (a.earned ? `<small> \u00b7 interest so far: ${pts(a.earned)}</small>` : '') + `<small> \u00b7 opened ${esc(nice(a.openedAt))}</small>`;
    const acts = owner ? btn('Close and return points', 'saveClose', a.id, 'quiet') + btn('Change return date', 'saveUntil', a.id, 'quiet')
      : a.waiting ? '' : (t && t.on && !t.deleted && (!a.lockUntil || locked) ? btn('Pay in', 'saveIn', a.id) : '') + (!a.lockUntil ? btn('Take out', 'saveOut', a.id, 'quiet') : '');
    return card(saveName(a), pts(a.balance), body, acts);
  };
  const typeCard = t => card(t.title, t.on ? 'Open' : 'Not available', p(t.details) + p(saveTerms(t)) + `<small>${openAccounts().filter(a => a.typeId === t.id).length} open</small>`,
    btn('Edit', 'saveTypeEdit', t.id, 'quiet') + btn(t.on ? 'Make unavailable' : 'Make available', 'saveTypeToggle', t.id, 'quiet') + btn('Delete', 'saveTypeDel', t.id, 'quiet'));
  const head = `<p>${accts.length ? `In savings: <b>${pts(total)}</b> in ${accts.length} account${accts.length === 1 ? '' : 's'}. These points cannot be spent until they come back to the main balance.` : (owner ? `${esc(WRK())} has no savings accounts open.` : 'You have no savings accounts yet.')}</p>`;
  return `<h2>Savings</h2>` + head + accts.map(acctCard).join('') +
    (owner ? `<h2>Savings account types</h2>${types.map(typeCard).join('') || `<p class="empty">Add the kinds of account ${esc(WRK())} can open.</p>`}<div class="stack">${btn('New account type', 'saveTypeNew', '', 'quiet')}</div>`
      : (types.some(t => t.on) ? `<div class="stack">${btn('Open a savings account', 'saveOpen', '')}</div>` : ''));
}
/* ---------- loans ---------- */
const loanTermsText = t => (!t || !(t.value > 0) ? 'No interest' : t.kind === 'percent' ? `Interest: ${t.value}% of what is owed each day at 8am, rounded up` : `Interest: ${pts(t.value)} a day at 8am while anything is owed`);
function loanSection() {
  const owner = db.role === 'owner', set = S.loanSetup, loans = [...S.loans.values()], open = loans.find(l => !l.closedAt), now = new Date();
  if (!owner && !set.on && !open) return '';
  let cards = '';
  if (open && open.waiting) cards += card('Loan asked for', pts(open.pending), `<p class="empty">Waiting for ${esc(OWN())} to approve it.</p>`);
  else if (open) {
    const next = L.loanInterest(open, open.balance);
    cards += card('Loan', `${pts(open.balance)} owed`, (open.pending ? `<p class="empty">Waiting: ${pts(-open.pending)} paid back</p>` : '') +
      p(`Borrowed ${pts(open.amount)} on ${nice(open.startedAt)}. Paid back so far: ${pts(open.repaid)}. Interest so far: ${pts(open.interest)}.`) + p(loanTermsText(open) + (owner ? '' : '. These terms stay the same until it is paid off.')) +
      (open.lastInterest && open.lastInterest.amount ? `<p>Last interest: +${pts(open.lastInterest.amount)}, recorded ${esc(nice(open.lastInterest.at))}</p>` : '') + (next ? `<small>Expected at the next 8am: ${esc(next.text)}</small>` : ''),
      owner ? '' : btn('Pay back', 'loanRepay', open.id));
  }
  const setup = owner ? card('Loans', set.on ? 'On' : 'Off', p(set.on ? `${esc(WRK())} can ask for one loan at a time, for any amount; you approve or decline each one. ${loanTermsText(set)} for new loans.` : `${esc(WRK())} cannot ask for a loan.`) + p('A change applies to new loans only.'), btn('Set up loans', 'loanSetup', '', 'quiet')) : '';
  const ask = !owner && set.on && !open ? `<p>You can ask ${esc(OWN())} for a loan. ${esc(loanTermsText(set))}. You pay back what you like, when you like.</p><div class="stack">${btn('Ask for a loan', 'loanAsk', '')}</div>` : '';
  const past = loans.filter(l => l.closedAt).length;
  return `<h2>Loan</h2>` + cards + ask + setup + (past ? `<p class="empty">${past} loan${past === 1 ? '' : 's'} paid off.</p>` : '');
}
function saveTypeForm(t) {
  const x = t || {};
  form(t ? `Edit: ${t.title}` : 'New savings account type', [
    { type: 'note', label: `${WRK()} can open any number of accounts of this type. Interest is paid into each account at 8am every day; a change to it applies from the next 8am. A change to the minimum time applies to accounts opened after it.` },
    { name: 'title', label: 'Name', value: x.title || '', required: true },
    { name: 'details', label: 'Description (optional)', type: 'textarea', value: x.details || '' },
    { name: 'kind', label: 'Daily interest', type: 'select', value: x.kind || 'fixed', options: [['fixed', 'A fixed number of points'], ['percent', 'A percentage of the balance (rounded to the nearest point)']] },
    { name: 'value', label: 'Points, or percentage (decimals allowed, such as 0.5)', type: 'number', step: 'any', value: x.value || 0, required: true },
    { name: 'min', label: 'Minimum balance (0 = none): the first payment must be at least this, and a part withdrawal cannot leave less', type: 'number', value: x.min || 0, required: true },
    { name: 'max', label: 'Most that can be paid in, in total (0 = no limit)', type: 'number', value: x.max || 0, required: true },
    { name: 'lock', label: 'Minimum time before anything can be taken out (e.g. 2w; blank = none)', value: x.secs ? L.fmtDuration(x.secs) : '' }
  ], f => {
    const v = Number(f.value), min = Number(f.min), max = Number(f.max), secs = f.lock.trim() ? L.parseDuration(f.lock) : 0;
    if (!f.title.trim()) { alert('Give it a name.'); return false; }
    if (!(v >= 0) || (f.kind === 'fixed' && !Number.isInteger(v)) || (f.kind === 'percent' && v > 100)) { alert(f.kind === 'fixed' ? 'Enter the daily points as a whole number, 0 or more.' : 'Enter the percentage from 0 to 100.'); return false; }
    if (!Number.isInteger(min) || min < 0 || !Number.isInteger(max) || max < 0) { alert('Enter the minimum and maximum as whole numbers, 0 or more.'); return false; }
    if (max > 0 && min > max) { alert('The minimum is more than the maximum.'); return false; }
    if (secs === null || secs === undefined || Number.isNaN(secs)) { alert('Type the minimum time like 2w, 10d or 1w 3d, or leave it blank.'); return false; }
    emit('save.type', { id: t ? t.id : uid(), title: f.title.trim(), details: f.details.trim(), kind: f.kind, value: v, min, max, secs: secs || 0, on: t ? t.on : true });
  }, t ? 'Save' : 'Add');
}
function overdraftForm() {
  const o = S.overdraft, have = new Set(o.restrs.map(x => x.tplId));
  form('Overdraft', [
    { type: 'note', label: `Lets ${WRK()} buy rewards past zero, down to the limit. While the balance is below zero, the daily charge comes off at 8am and the restrictions you tick are active; they end by themselves when it is back to 0 or more. A change to the restrictions applies straight away if the balance is already below zero.` },
    { name: 'limit', label: 'Overdraft limit in points (0 = no overdraft)', type: 'number', value: o.limit, required: true },
    { name: 'kind', label: 'Daily charge at 8am while below zero', type: 'select', value: o.kind, options: [['none', 'None'], ['percent', 'A percentage of the amount below zero'], ['fixed', 'A fixed number of points']] },
    { name: 'value', label: 'Percentage or points for the charge', type: 'number', value: o.value || 0 },
    { name: 'restrs', label: 'Restrictions while below zero (optional)', type: 'checks', value: restrList().filter(r => have.has(r.id)).map(r => r.id), options: restrList().map(r => [r.id, restrLabel(r)]) }
  ], f => {
    const lim = Number(f.limit), v = Number(f.value || 0);
    if (!Number.isInteger(lim) || lim < 0) { alert('Enter the limit as a whole number of points, 0 or more.'); return false; }
    if (f.kind === 'percent' && !(Number.isInteger(v) && v >= 1 && v <= 100)) { alert('Enter the percentage as a whole number from 1 to 100.'); return false; }
    if (f.kind === 'fixed' && !(Number.isInteger(v) && v >= 1)) { alert('Enter the daily charge as a whole number of points, 1 or more.'); return false; }
    const chosen = restrList().filter(r => f.restrs.includes(r.id));
    emit('overdraft.set', { limit: lim, kind: f.kind, value: f.kind === 'none' ? 0 : v, restrs: chosen.map(r => ({ tplId: r.id, title: r.title, details: r.details, noEarn: !!r.noEarn, noBuy: !!r.noBuy })) });
  });
}
/* A penalty that also gives mandatory tasks: the tasks go to the worker, and any restrictions it applies last until the owner confirms the tasks are done. */
function applyTaskPenalty(x, rule, tasks) {
  const tpls = fineRestrs(x);
  if ((x.restrIds || []).length && !tpls.length) return alert('The restrictions for this penalty have been deleted. Edit the penalty to choose others.');
  const plural = tasks.length > 1, names = a => a.map(t => t.title).join(', ');
  form(`Apply: ${x.title}`, [
    { type: 'note', label: `${rule ? `Rule broken: ${rule.title}. ` : ''}${S.workerName} is given ${plural ? 'these mandatory tasks' : 'this mandatory task'}: ${names(tasks)}.${x.points ? ` ${pts(x.points)} will be deducted. Balance now: ${S.balance}.` : ''}${tpls.length ? ` ${names(tpls)} start${tpls.length > 1 ? '' : 's'} now and last until you confirm ${plural ? 'all the tasks are' : 'the task is'} done, whatever length ${tpls.length > 1 ? 'they were' : 'it was'} saved with.` : ''}` },
    { name: 'due', label: 'Deadline for the task' + (plural ? 's' : '') + ' (optional)', type: 'datetime-local' },
    { name: 'earn', label: 'Points ' + WRK() + ' earns for the task' + (plural ? 's' : ''), type: 'select', value: 'none', options: [['none', 'None: it is part of the penalty'], ['normal', 'The usual points for the task' + (plural ? 's' : '')]] },
    ...(tpls.length ? [
      { name: 'noEarn', label: 'Stop ' + WRK() + ' earning points while the restriction' + (tpls.length > 1 ? 's are' : ' is') + ' active', type: 'select', value: 'saved', options: [['saved', 'As saved'], ['yes', 'Yes, this time'], ['no', 'No, this time']] },
      { name: 'noBuy', label: 'Stop ' + WRK() + ' buying rewards while ' + (tpls.length > 1 ? 'they are' : 'it is') + ' active', type: 'select', value: 'saved', options: [['saved', 'As saved'], ['yes', 'Yes, this time'], ['no', 'No, this time']] }] : []),
    { name: 'note', label: 'Note for ' + WRK() + ' (optional)', type: 'textarea' }
  ], (f, el, close) => {
    if (!dueOk(f.due)) return false;
    const note = f.note.trim(), jobIds = tasks.map(() => uid());
    const before = () => {
      tasks.forEach((t, k) => emit('job.offer', { jobId: jobIds[k], title: t.title, points: f.earn === 'normal' ? L.price(S, t, today()).points : 0, period: 'once', note: [`Given as part of a penalty: ${x.title}.`, t.details, note].filter(Boolean).join('\n\n'), due: f.due, mandatory: true, penalty: 0 }));
      if (x.points) emit('adjust', { amount: -x.points, reason: `Penalty: ${x.title}${rule ? ` \u2013 rule: ${rule.title}` : ''}${note ? ` (${note})` : ''}` });
    };
    placeRestrictions(tpls.map(t => ({ title: t.title, details: t.details, note, start: new Date(), end: '', oneOff: false, noEarn: flagOf(f.noEarn, t.noEarn), noBuy: flagOf(f.noBuy, t.noBuy), untilJobs: jobIds })), close, before);
  }, 'Apply');
}
function applyPenalty(x, rule) {
  const tasks = (x.taskIds || []).map(id => S.items.get(id)).filter(t => t && !t.archived);
  if ((x.taskIds || []).length && !tasks.length && !x.points && !(x.restrIds || []).length) return alert('The tasks for this penalty have been removed. Edit the penalty to choose others.');
  if (tasks.length) return applyTaskPenalty(x, rule, tasks);
  if (x.restrIds && x.restrIds.length) {
    const tpls = fineRestrs(x);
    if (!tpls.length) return alert('The restrictions for this penalty have been deleted. Edit the penalty to choose others.');
    return tpls.length === 1 ? startRestriction(tpls[0], { rule, penalty: x }) : startRestrictions(tpls, { rule, penalty: x });
  }
  form(`Apply: ${x.title}`, [
    { type: 'note', label: `${rule ? `Rule broken: ${rule.title}. ` : ''}${pts(x.points)} will be deducted from ${S.workerName}. Balance now: ${S.balance}.` },
    { name: 'note', label: 'Note (optional, ' + WRK() + ' will see it)' }
  ], f => emit('adjust', { amount: -x.points, reason: `Penalty: ${x.title}${rule ? ` \u2013 rule: ${rule.title}` : ''}${f.note.trim() ? ` (${f.note.trim()})` : ''}` }), `Deduct ${pts(x.points)}`);
}

/* " (type: X)" for a file from a named install, so a wrong file is easy to spot. */
const typeNote = events => { try { const t = L.build(events).profile; return t ? ` (type: ${t})` : ''; } catch (e) { return ''; } };

/* The app's accent colour for this phone's mode. A preview id overrides it while the names dialog is open. */
function applyTheme(preview) {
  const id = preview || (db && S ? (db.role === 'owner' ? S.ownerColour : S.workerColour) : 'green'), c = L.COLOURS[id] || L.COLOURS.green;
  let el = document.getElementById('theme');
  if (!el) { el = document.createElement('style'); el.id = 'theme'; document.head.appendChild(el); }
  const css = `:root{--main:${c.light}}@media (prefers-color-scheme:dark){:root{--main:${c.dark}}}`;
  if (el.textContent !== css) el.textContent = css;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = window.matchMedia && matchMedia('(prefers-color-scheme:dark)').matches ? c.dark : c.light;
}
const banner = text => `<p class="banner" role="alert">${esc(text)}</p>`;
function penaltyModeForm() {
  const on = L.locked(S, new Date()), rs = restrList(), ts = items('task').filter(t => !t.archived);
  const fields = [
    { type: 'note', label: WRK() + ' cannot see or buy rewards until this time, or until you turn it off, and tasks done while it is on earn 0 points.' },
    { name: 'until', label: 'Ends at', type: 'datetime-local', required: true }];
  if (!on) {   // choices made when it starts; changing the end time later only asks for the time
    if (rs.length) fields.push({ name: 'restrs', label: 'Restrictions to apply (tick any)', type: 'checks', value: [], options: rs.map(x => [x.id, restrLabel(x)]) });
    if (ts.length) fields.push({ name: 'tasks', label: 'Mandatory tasks to give (tick any)', type: 'checks', value: [], options: ts.map(x => [x.id, x.title]) },
      { name: 'due', label: 'Deadline for the tasks (optional)', type: 'datetime-local' });
    fields.push({ name: 'note', label: 'Note for ' + WRK() + ' (optional)', type: 'textarea' });
  }
  form('Penalty mode', fields, (f, el, close) => {
    if (!(new Date(f.until) > new Date())) { alert('Choose a date and time in the future.'); return false; }
    const until = new Date(f.until).toISOString();
    if (on) return void emit('penalty.mode', { until });
    if (!dueOk(f.due)) return false;
    const tasks = (f.tasks || []).map(id => S.items.get(id)).filter(Boolean), tpls = (f.restrs || []).map(id => S.restrList.get(id)).filter(Boolean);
    const note = (f.note || '').trim(), jobIds = tasks.map(() => uid());
    const before = () => {
      emit('penalty.mode', { until, jobs: jobIds });
      tasks.forEach((t, k) => emit('job.offer', { jobId: jobIds[k], title: t.title, points: 0, period: 'once', note: ['Given because penalty mode was turned on.', t.details, note].filter(Boolean).join('\n\n'), due: f.due, mandatory: true, penalty: 0 }));
    };
    const start = new Date();
    placeRestrictions(tpls.map(t => ({ title: t.title, details: t.details, note, start, end: t.secs > 0 ? new Date(+start + t.secs * 1000) : '', oneOff: false, noEarn: !!t.noEarn, noBuy: !!t.noBuy })), close, before);
  }, 'Set');
}
/* Worker: false, with a message, if penalty mode started while their screen was open. */
/* Why the worker cannot buy rewards right now: penalty mode, or a running restriction that stops buying. Null if they can. */
function rewardsOff() {
  const now = new Date(), m = L.locked(S, now);
  if (m) return { text: `Rewards are unavailable until ${when(m.until)}, and tasks earn no points until then.` };
  const r = L.buyBlock(S, now); if (!r) return null;
  const end = L.restrEnd(r);
  return { text: `Rewards are unavailable while \u201c${r.title}\u201d is active${isFinite(end) ? ` (until ${when(new Date(end))})` : `, until ${OWN()} lifts it`}.` };
}
function rewardsOpen() {
  if (!rewardsOff()) return true;
  alert('Rewards are unavailable for now.'); render(); return false;
}

/* ---------- bonuses and tips (owner only): points given to the worker ---------- */
const bonuses = () => [...S.bonuses.values()].filter(x => !x.deleted);
function bonusSection() {
  const cards = bonuses().map(x => card(x.title, `+${pts(x.points)}`, '', btn('Give', 'giveBonus', x.id) + btn('Edit', 'editBonus', x.id, 'quiet') + btn('Delete', 'delBonus', x.id, 'quiet')));
  return section('Bonuses and tips', cards, 'Add rewards you give as extra points, such as "Great effort".') +
    `<div class="stack">${btn('New bonus', 'newBonus', '', 'quiet')}</div><p class="empty">${WRK()} never sees this list. When you give one, they see those points after your next update.</p>`;
}
function bonusForm(id) {
  const x = S.bonuses.get(id) || {};
  form(id ? 'Edit bonus' : 'New bonus', [
    { name: 'title', label: 'Bonus or tip', value: x.title, required: true },
    { name: 'points', label: 'Points to add', type: 'number', value: x.points, required: true }
  ], f => {
    const n = Number(f.points);
    if (!f.title.trim() || !Number.isInteger(n) || n < 1) { alert('Enter a name and a whole number of 1 or more.'); return false; }
    emit('bonus.save', { id: id || uid(), title: f.title.trim(), points: n });
  });
}

/* ---------- restrictions ---------- */
const restrList = () => [...S.restrList.values()].filter(x => !x.deleted);
/* A saved restriction's name with its usual length after it, so several lengths of the same one can be told apart: "No phone (2h)". */
const restrLabel = t => `${t.title}${t.secs > 0 ? ` (${L.fmtDuration(t.secs)})` : ''}`;
/* The two switches on a restriction. In a dialog each is Yes / No for this time only, starting from the saved setting. */
const flagField = (name, label, saved) => ({ name, label, type: 'select', value: 'saved', options: [['saved', `As saved (${saved ? 'yes' : 'no'})`], ['yes', 'Yes, this time'], ['no', 'No, this time']] });
const flagOf = (v, saved) => (v === 'yes' ? true : v === 'no' ? false : !!saved);
const flagFields = (tpl = {}) => [flagField('noEarn', 'Stop ' + WRK() + ' earning points while it is active', tpl.noEarn), flagField('noBuy', 'Stop ' + WRK() + ' buying rewards while it is active', tpl.noBuy)];
const yesNo = [['no', 'No'], ['yes', 'Yes']];
/* For dialogs where the restriction is chosen in the same form, so the saved setting is not known yet. */
const flagPair = () => [['noEarn', 'Stop ' + WRK() + ' earning points while it is active'], ['noBuy', 'Stop ' + WRK() + ' buying rewards while it is active']].map(([name, label]) => ({ name, label, type: 'select', value: 'saved', options: [['saved', 'As saved (a one-off has none)'], ['yes', 'Yes, this time'], ['no', 'No, this time']] }));
let showHiddenRestr = false;
/* Owner only. An ended restriction can be hidden from the history (eye) or deleted for good (trash can). */
function restrHistoryCard(r, hidden) {
  const end = r.endedAt && new Date(r.endedAt) < new Date(r.end || 8.64e15) ? r.endedAt : r.end;
  return `<article class="${hidden ? 'hid' : ''}"><div class="row"><h3>${esc(r.title)}</h3><span class="pts">${eyeBtn(r.id, hidden, 'restr')}${trashBtn(r.id, 'restr')}</span></div>${restrPills(r)}${p(r.details)}${restrNote(r)}<small>${r.lifted ? 'Lifted early' : r.taskDone ? 'Ended: the task was confirmed done' : r.odEnded ? 'Ended: the balance was back to 0 or more' : 'Ended'} · ${when(end)}${hidden ? ' · hidden' : ''}</small></article>`;
}
function restrHistory() {
  const all = restrs('ended').reverse(), hid = S.hiddenRestr, count = all.filter(r => hid.has(r.id)).length;
  if (!count) showHiddenRestr = false;
  if (!all.length) return '';
  const rows = all.filter(r => showHiddenRestr || !hid.has(r.id)).map(r => restrHistoryCard(r, hid.has(r.id)));
  const toggle = count ? `<div class="stack" style="margin-bottom:10px">${btn(showHiddenRestr ? `Hide the ${count} hidden again` : `Show hidden (${count})`, 'restrToggle', '', 'quiet')}</div>` : '';
  return section('History', [toggle, ...(rows.length ? rows : ['<p class="empty">Everything here is hidden.</p>'])].filter(Boolean), '');
}
/* Header pill: a padlock and how many restrictions are active right now. Tapping it opens the Restrictions tab.
   Both phones show it; scheduled ones that have not started are not counted. */
/* Header save icon (a floppy disk) with the number of changes not saved yet. Greyed out and not tappable when there is nothing to save.
   Tapping it saves the way this phone is set up to: to the server if connected, otherwise a file or copied text (the owner chooses, under Names and colours). */
const saveMode = () => (db.role === 'owner' ? S.ownerSave : S.workerSave);
/* Worker only, and not when the server syncs by itself: load the latest owner data, the same way the save icon is set to work
   (a file chosen from Files, or the copied text pasted). The file picker is a real file input under the icon, which iPhones need. */
const LOAD_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2"/><path d="M3 19l3-8a1 1 0 0 1 .95-.7H21a1 1 0 0 1 .95 1.3l-2.4 7a1 1 0 0 1-.95.7H3z"/></svg>';
/* Header load icon. Worker: load the owner's latest data. Owner: import the worker's changes. It follows how the
   worker's phone sends them (copied text or a file, set in Names and colours). Hidden when the server syncs by itself. */
function loadChip() {
  if (serverOn()) return '';
  // Which way the file comes in follows the sender: the owner's phone reads the worker's setting, the worker's phone reads the owner's.
  const owner = db.role === 'owner', copy = (owner ? S.workerSave : S.ownerSave) === 'copy';
  const label = owner ? `Import ${WRK()}'s changes ${copy ? 'from copied text' : 'from a file'}` : `Load ${OWN()}'s latest data ${copy ? 'from copied text' : 'from a file'}`;
  return copy ? `<button type="button" class="load-chip" data-act="paste" data-id="" aria-label="${esc(label)}" title="${esc(label)}">${LOAD_ICON}</button>`
    : `<label class="load-chip" title="${esc(label)}">${LOAD_ICON}<input type="file" data-pick="" aria-label="${esc(label)}"></label>`;
}
function saveChip() {
  const n = pendingCount(), how = serverOn() ? 'to the server' : saveMode() === 'copy' ? 'by copying the changes as text' : 'as a file';
  const label = n ? `${n} unsaved change${n === 1 ? '' : 's'}. Save ${how}` : 'Nothing to save';
  return `<button type="button" class="save-chip" data-act="saveNow" data-id="" aria-label="${label}" title="${label}"${n ? '' : ' disabled'}>${SAVE_ICON}${n ? `<b>${n}</b>` : ''}</button>`;
}
function restrChip() {
  const n = restrs('active').length;
  if (!n) return '';
  return `<button type="button" class="restr-chip" data-act="tab" data-id="Restrictions" aria-label="${n} restriction${n === 1 ? '' : 's'} active. Open Restrictions">${TAB_ICONS.Restrictions.replace('width="22" height="22"', 'width="18" height="18"')}<b>${n}</b></button>`;
}
const restrs = status => [...S.restrs.values()].filter(r => L.restrStatus(r, new Date()) === status).sort((a, b) => a.start.localeCompare(b.start));
/* Durations are typed and shown as "3w 4d 12h 30m" (w weeks, d days, h hours, m minutes, s seconds). */
const DUR_HELP = 'Enter a length of time such as 90m, 1h 30m or 3w 4d 12h 30m (w weeks, d days, h hours, m minutes, s seconds, up to a year).';
const dur = x => L.fmtDuration(Math.round((x.minutes || 0) * 60));
const left = until => {
  const s = Math.max(0, Math.floor((new Date(until) - Date.now()) / 1000));
  return L.fmtDuration(s >= 86400 ? s - s % 60 : s) || '0s';   // seconds only matter in the last day
};
const localInput = iso => { if (!iso) return ''; const d = new Date(iso), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
/* A restriction that is on because the balance is below zero, and ends by itself when it is back to 0 or more. */
const odNote = r => r.overdraft ? `<p class="late"><b>Overdraft.</b> ${db.role === 'owner' ? `Active because ${esc(WRK())}'s balance is below zero.` : 'Active because your balance is below zero.'} It ends by itself when the balance is back to 0 or more.</p>` : '';
const restrNote = r => r.note ? `<p class="pre remark"><b>${db.role === 'owner' ? `Your comment to ${esc(WRK())}` : `Comment from ${esc(OWN())}`}:</b> ${esc(r.note)}</p>` : '';
const remaining = r => r.overdraft && !r.end ? '' : (r.untilJobs && r.untilJobs.length && !r.end) ? (t => `<p class="due">No end time: it stays active until ${db.role === 'owner' ? 'you confirm' : esc(OWN()) + ' confirms'} ${t.length ? 'this as done: ' + esc(t.join(', ')) : 'the task as done'}.</p>`)(r.untilJobs.map(id => S.jobs.get(id)).filter(j => j && j.status !== 'done').map(j => j.title)) : r.end ? `<p class="due"><b class="count" data-until="${esc(r.end)}">${left(r.end)}</b> left (until ${esc(when(r.end))})</p>` : '<p class="due">No end time: it lasts until ' + OWN() + ' lifts it.</p>';
/* Red pills for what a restriction also stops: earning points, buying rewards. */
const restrPills = r => (r.noEarn || r.noBuy) ? `<p class="pills">${r.noEarn ? '<span class="pill-red">No points earned</span>' : ''}${r.noBuy ? '<span class="pill-red">No rewards</span>' : ''}</p>` : '';
function restrCard(r) {
  const owner = db.role === 'owner', st = L.restrStatus(r, new Date());
  let body = restrPills(r) + odNote(r) + p(r.details) + restrNote(r), a = '', cls = '', badge = '';
  if (st === 'active') {
    body += remaining(r) + `<small>Started ${when(r.start)}</small>`;
    if (owner) a = (r.overdraft ? '' : btn('Edit', 'editRestr', r.id, 'quiet')) + btn('End now', 'endRestr', r.id);
    else {
      cls = 'mandatory';
      body = '<span class="tag">RESTRICTION</span>' + body;
      if (r.waiting && r.lift) body += p(`You have asked ${OWN()} to lift this early (${r.lift.points ? pts(r.lift.points) : `offering: ${r.lift.alt}`}). Waiting for ${OWN()}.`);
      else {
        if (r.denied) body += `<p class="late">${OWN()} turned down your request to lift this early${r.denied.reason ? ': ' + esc(r.denied.reason) : '.'}</p>`;
        a = r.overdraft ? '' : btn('Ask to lift early', 'liftAsk', r.id, 'quiet');
      }
    }
  } else if (st === 'upcoming') {
    body += `<p class="due">Starts ${esc(when(r.start))}${r.end ? `, ends ${esc(when(r.end))}` : ', no end time'}.</p><small>Only you can see this until it starts.</small>`;
    a = btn('Edit', 'editRestr', r.id, 'quiet') + btn('Cancel it', 'endRestr', r.id, 'quiet');
    badge = 'Scheduled';
  } else body += `<small>${r.lifted ? 'Lifted early' : r.taskDone ? 'Ended: the task was confirmed done' : r.odEnded ? 'Ended: the balance was back to 0 or more' : 'Ended'} · ${when(r.endedAt && new Date(r.endedAt) < new Date(r.end || 8.64e15) ? r.endedAt : r.end)}</small>`;
  return card(r.title, badge, body, a, cls);
}
function restrictionsScreen() {
  const cardOf = x => card(x.title, x.secs ? L.fmtDuration(x.secs) : 'Until lifted', restrPills(x) + p(x.details), btn('Start', 'startRestr', x.id) + btn('Edit', 'editRestrTpl', x.id, 'quiet') + btn('Duplicate', 'dupRestrTpl', x.id, 'quiet') + btn('Delete', 'delRestrTpl', x.id, 'quiet'));
  return `<div class="stack">${btn('One-off restriction', 'oneOffRestr')}${btn('New saved restriction', 'newRestrTpl', '', 'quiet')}</div>` +
    section('Active now', restrs('active').map(restrCard), 'None active.') +
    section('Scheduled (only you can see these)', restrs('upcoming').map(restrCard), 'None scheduled.') +
    grouped('Saved restrictions', restrList(), cardOf, 'Save the restrictions you use often, such as "No phone this evening". Link one to a penalty on the Penalties tab.', 'restrictions') +
    restrHistory() +
    `<p class="empty">A restriction takes no points. ${esc(S.workerName)} sees it once it has started, with the time left, and cannot dismiss it. They can ask you to lift it early, offering points or something else instead. Send an update after starting or ending one.</p>`;
}
function workerRestrictions() {
  return section('Restrictions', restrs('active').map(restrCard), 'No restrictions right now.') +
    '<p class="empty">Restrictions are set by ' + OWN() + ' and end by themselves, or when ' + OWN() + ' lifts them. If you would like one lifted early, ask ' + OWN() + ' and offer points or something else instead.</p>';
}
function restrTplForm(id, preset) {
  const x = preset || S.restrList.get(id) || {};
  form(id ? 'Edit saved restriction' : 'New saved restriction', [
    { name: 'title', label: 'Restriction', value: x.title, required: true },
    { name: 'details', label: 'What ' + WRK() + ' must do or not do', type: 'textarea', value: x.details },
    { name: 'duration', label: 'Usually lasts (e.g. 2d 6h; blank = until you lift it)', type: 'text', value: L.fmtDuration(x.secs || 0) },
    { name: 'noEarn', label: 'While it is active, ' + WRK() + ' earns no points from tasks', type: 'select', value: x.noEarn ? 'yes' : 'no', options: yesNo },
    { name: 'noBuy', label: 'While it is active, ' + WRK() + ' cannot buy rewards', type: 'select', value: x.noBuy ? 'yes' : 'no', options: yesNo },
    ...groupFields(restrList(), x.group)
  ], f => {
    const secs = L.parseDuration(f.duration);
    if (!f.title.trim()) { alert('Enter a name.'); return false; }
    if (secs === null) { alert(DUR_HELP + ' Or leave it blank for until you lift it.'); return false; }
    emit('restr.save', { id: id || uid(), title: f.title.trim(), details: f.details.trim(), secs, hours: Math.ceil(secs / 3600), noEarn: f.noEarn === 'yes', noBuy: f.noBuy === 'yes', group: pickGroup(f, restrList()) });
  });
}
/* Start a restriction now or later: from the saved list, from a penalty, or as a one-off. */
/* Start several saved restrictions together (a penalty with more than one). Each keeps its own details and saved length. */
/* Start restrictions that begin now. If one with the same name is already active, the owner chooses: replace it (end it now and
   start the new one) or extend it by the length being added. Nothing is applied until they choose; Cancel applies nothing.
   `list` items: { title, details, note, start: Date, end: Date | '', oneOff }. `before` runs just ahead of the events (points, decisions). */
function placeRestrictions(list, close, before) {
  const now = new Date(), same = r => r.title.trim().toLowerCase();
  const clash = list.map(x => +x.start > +now + 60000 ? null : [...S.restrs.values()].find(r => same(r) === x.title.trim().toLowerCase() && L.restrStatus(r, now) === 'active') || null);
  const iso = d => (d ? new Date(d).toISOString() : '');
  const run = how => {
    if (before) before();
    list.forEach((x, k) => {
      const old = clash[k], pick = old ? how[k] : 'new';
      if (pick === 'keep') return;
      if (pick === 'extend') {   // the same restriction, with its end moved on by the length being added
        const linked = [...(old.untilJobs || []), ...(x.untilJobs || [])], end = linked.length || !old.end || !x.end ? '' : new Date(+new Date(old.end) + (+x.end - +x.start));
        return emit('restr.set', { id: old.id, title: old.title, details: old.details, note: x.note || old.note, start: old.start, end: iso(end), oneOff: old.oneOff, replaces: old.replaces, noEarn: !!(old.noEarn || x.noEarn), noBuy: !!(old.noBuy || x.noBuy), untilJobs: linked });
      }
      if (pick === 'replace') emit('restr.end', { id: old.id });
      emit('restr.set', { id: uid(), title: x.title, details: x.details, note: x.note, start: iso(x.start), end: iso(x.end), oneOff: !!x.oneOff, noEarn: !!x.noEarn, noBuy: !!x.noBuy, untilJobs: x.untilJobs || [] });
    });
  };
  if (!clash.some(Boolean)) return run([]);
  if (close) close();
  const fields = [{ type: 'note', label: `${clash.filter(Boolean).length === 1 ? 'This restriction is' : 'These restrictions are'} already active. Choose what to do with each. Nothing is applied until you tap Apply.` }];
  clash.forEach((old, k) => {
    if (!old) return;
    const x = list[k], add = x.end ? L.fmtDuration(Math.round((+x.end - +x.start) / 1000)) : '';
    const ext = !old.end ? ['keep', `Leave it as it is (it already lasts until you lift it)`]
      : !x.end ? ['extend', `Extend it: make it last until you lift it`]
      : ['extend', `Extend it: add ${add} (now ends ${when(old.end)}, then ${when(new Date(+new Date(old.end) + (+x.end - +x.start)))})`];
    fields.push({ name: 'how' + k, label: `${old.title}: already active, ends ${old.end ? when(old.end) : 'when you lift it'}`, type: 'select', value: ext[0], options: [ext, ['replace', `Replace it: end it now and start the new one${x.end ? ` (${add} from now)` : ' (until you lift it)'}`]] });
  });
  form('Already active', fields, f => { run(list.map((_, k) => f['how' + k])); }, 'Apply');
}
/* A penalty's points, if it has any, come off when its restrictions are applied. */
const finePoints = ctx => ctx && ctx.penalty && ctx.penalty.points > 0 ? `${pts(ctx.penalty.points)} will also be deducted (balance now ${S.balance}).` : 'No points are deducted.';
const fineDeduct = ctx => (ctx && ctx.penalty && ctx.penalty.points > 0) ? () => emit('adjust', { amount: -ctx.penalty.points, reason: `Penalty: ${ctx.penalty.title}${ctx.rule ? ` \u2013 rule: ${ctx.rule.title}` : ''}` }) : undefined;
function startRestrictions(tpls, ctx) {
  form(`Apply: ${ctx.penalty.title}`, [
    { type: 'note', label: `${ctx.rule ? `Rule broken: ${ctx.rule.title}. ` : ''}${finePoints(ctx)} ${S.workerName} sees all ${tpls.length} restrictions and the time left on each: ${tpls.map(t => t.title).join(', ')}.` },
    { name: 'start', label: 'Starts at (leave blank to start now)', type: 'datetime-local' },
    { name: 'noEarn', label: 'Stop ' + WRK() + ' earning points while they are active', type: 'select', value: 'saved', options: [['saved', 'As saved for each'], ['yes', 'Yes, all of them, this time'], ['no', 'No, none of them, this time']] },
    { name: 'noBuy', label: 'Stop ' + WRK() + ' buying rewards while they are active', type: 'select', value: 'saved', options: [['saved', 'As saved for each'], ['yes', 'Yes, all of them, this time'], ['no', 'No, none of them, this time']] },
    { name: 'note', label: 'Comment for ' + WRK() + ' (optional, shown with each restriction)', type: 'textarea' }
  ], (f, el, close) => {
    if (f.start && new Date(f.start) < new Date(Date.now() - 60000)) { alert('That start time has passed. Leave it blank to start now.'); return false; }
    const start = f.start ? new Date(f.start) : new Date(), note = f.note.trim();
    placeRestrictions(tpls.map(t => ({ title: t.title, details: t.details, note, start, end: t.secs > 0 ? new Date(+start + t.secs * 1000) : '', oneOff: false, noEarn: flagOf(f.noEarn, t.noEarn), noBuy: flagOf(f.noBuy, t.noBuy) })), close, fineDeduct(ctx));
  }, `Start ${tpls.length} restrictions`);
}
function startRestriction(tpl, ctx = {}) {
  form(ctx.oneOff ? 'One-off restriction' : `Start: ${tpl.title}`, [
    ...(ctx.oneOff ? [{ name: 'title', label: 'Restriction', required: true }] : []),
    { name: 'details', label: 'What ' + WRK() + ' must do or not do' + (ctx.oneOff ? '' : ' (you can add to this)'), type: 'textarea', value: ctx.oneOff ? '' : tpl.details },
    { type: 'note', label: ctx.penalty ? `${ctx.rule ? `Rule broken: ${ctx.rule.title}. ` : ''}${finePoints(ctx)} ${S.workerName} sees the restriction and the time left.` : `${S.workerName} sees it once it has started, with the time left. Scheduled ones stay hidden from them until then.` },
    { name: 'start', label: 'Starts at (leave blank to start now)', type: 'datetime-local' },
    { name: 'duration', label: 'Lasts for (e.g. 2d 6h; blank = until you lift it)', type: 'text', value: L.fmtDuration(tpl.secs || 0) },
    { name: 'end', label: 'Or ends at (optional, replaces the length)', type: 'datetime-local' },
    ...flagFields(tpl),
    { name: 'note', label: 'Comment for ' + WRK() + ' (optional, shown with the restriction)', type: 'textarea' }
  ], (f, el, close) => {
    const title = ctx.oneOff ? f.title.trim() : tpl.title, secs = L.parseDuration(f.duration);
    if (!title) { alert('Enter a name for the restriction.'); return false; }
    if (secs === null) { alert(DUR_HELP + ' Or leave it blank for until you lift it.'); return false; }
    if (f.start && new Date(f.start) < new Date(Date.now() - 60000)) { alert('That start time has passed. Leave it blank to start now.'); return false; }
    const start = f.start ? new Date(f.start) : new Date();
    let end = '';
    if (f.end) { end = new Date(f.end); if (!(end > start)) { alert('The end time must be after it starts.'); return false; } }
    else if (secs > 0) end = new Date(+start + secs * 1000);
    placeRestrictions([{ title, details: f.details.trim(), note: f.note.trim(), start, end, oneOff: !!ctx.oneOff, noEarn: flagOf(f.noEarn, tpl.noEarn), noBuy: flagOf(f.noBuy, tpl.noBuy) }], close, fineDeduct(ctx));
  }, 'Start');
}
function editRestriction(id) {
  const r = S.restrs.get(id), up = L.restrStatus(r, new Date()) === 'upcoming';
  form(`Edit: ${r.title}`, [
    { name: 'title', label: 'Restriction', value: r.title, required: true },
    { name: 'details', label: 'What ' + WRK() + ' must do or not do', type: 'textarea', value: r.details },
    { name: 'note', label: 'Comment for ' + WRK() + ' (optional)', type: 'textarea', value: r.note },
    ...(up ? [{ name: 'start', label: 'Starts at', type: 'datetime-local', value: localInput(r.start), required: true }] : [{ type: 'note', label: `Started ${when(r.start)}.` }]),
    { name: 'end', label: 'Ends at (leave blank for no end time)', type: 'datetime-local', value: localInput(r.end) },
    { name: 'noEarn', label: 'While it is active, ' + WRK() + ' earns no points from tasks', type: 'select', value: r.noEarn ? 'yes' : 'no', options: yesNo },
    { name: 'noBuy', label: 'While it is active, ' + WRK() + ' cannot buy rewards', type: 'select', value: r.noBuy ? 'yes' : 'no', options: yesNo }
  ], f => {
    const start = up ? new Date(f.start) : new Date(r.start), end = f.end ? new Date(f.end) : '';
    if (!f.title.trim()) { alert('Enter a name.'); return false; }
    if (up && !(start > new Date(Date.now() - 60000))) { alert('The start time must be in the future.'); return false; }
    if (end && !(end > (up ? start : new Date()))) { alert('The end time must be in the future, after it starts.'); return false; }
    emit('restr.set', { id, title: f.title.trim(), details: f.details.trim(), note: f.note.trim(), start: start.toISOString(), end: end ? end.toISOString() : '', oneOff: r.oneOff, replaces: r.replaces, noEarn: f.noEarn === 'yes', noBuy: f.noBuy === 'yes' });
  });
}
/* The worker asks for a restriction to be lifted early, offering points or an alternative. */
const liftFields = (v = {}) => [
  { name: 'how', label: 'Offer', type: 'select', value: v.alt ? 'alt' : 'points', options: [['points', 'Points'], ['alt', 'A different restriction instead']] },
  { name: 'points', label: 'Points to offer', type: 'number', value: v.points || '' },
  { name: 'alt', label: 'Restriction offered instead', type: 'textarea', value: v.alt || '' },
  { name: 'altEnd', label: 'The restriction offered instead ends at', type: 'datetime-local', value: localInput(v.altEnd) }
];
const liftPatch = f => f.how === 'points'
  ? { points: Number(f.points || 0), alt: '', altEnd: '' }
  : { points: 0, alt: f.alt.trim(), altEnd: f.altEnd ? new Date(f.altEnd).toISOString() : '' };
function liftAsk(id) {
  const r = S.restrs.get(id);
  form(`Ask to lift early: ${r.title}`, [
    { type: 'note', label: `Offer points (you have ${S.balance - (S.reserved || 0)} available) or something else instead. ${OWN()} decides, and may change your offer.` },
    ...liftFields(), { name: 'note', label: 'Message (optional)', type: 'textarea' }
  ], f => {
    const d = { restrId: id, liftId: uid(), ...liftPatch(f), note: f.note };
    if (!L.can(S, { id: 'x', type: 'restr.lift', at: new Date().toISOString(), d })) { alert(f.how === 'points' ? 'Enter a whole number of points, 1 or more, that you have available.' : 'Describe the restriction you offer, and give an end time in the future.'); return false; }
    ask('restr.lift', d);
  }, 'Ask');
}
function reqLift(id) {
  const r = queued(id);
  form('Amend and approve', [{ type: 'note', label: `Lifting early: ${(S.restrs.get(r.d.restrId) || {}).title || ''}. You can change what is offered before approving.` }, ...liftFields(r.d)], f => {
    const patch = liftPatch(f);
    if (!L.can(S, { ...r, d: { ...r.d, ...patch } })) { alert('That offer does not work: check the points (not more than the balance), or the text and a future end time.'); return false; }
    decide(r, true, { d: patch });
  }, 'Approve');
}
/* Owner: a scheduled restriction that has now started is shared with the worker, so record it as a change. */
function releaseDue() {
  if (!db || db.role !== 'owner' || !S) return;
  for (const r of [...S.restrs.values()]) if (!r.released && L.restrStatus(r, new Date()) === 'active') emit('restr.go', { id: r.id });
}

/* ---------- penalties (owner only) ---------- */
const fines = () => [...S.fines.values()].filter(f => !f.deleted);
const fineRestrs = f => ((f && f.restrIds) || []).map(id => S.restrList.get(id)).filter(r => r && !r.deleted);
/* What a penalty does, in a few words: "\u22125 pts + No phone (2h) + task: Wash the car". */
const fineWhat = f => [f.points > 0 ? '\u2212' + pts(f.points) : '', (f.restrIds || []).length ? (fineRestrs(f).map(restrLabel).join(', ') || 'a deleted restriction') : '',
  (f.taskIds || []).length ? 'task: ' + (f.taskIds.map(id => S.items.get(id)).filter(t => t && !t.archived).map(t => t.title).join(', ') || 'a removed task') : ''].filter(Boolean).join(' + ');
function penaltiesScreen() {
  const cardOf = f => card(f.title, f.points > 0 ? `\u2212${pts(f.points)}` : f.restrId ? (f.restrIds.length > 1 ? `${f.restrIds.length} restrictions` : 'Restriction') : 'Task', (f.points > 0 && (f.restrId || (f.taskIds || []).length) ? `<small>Deducts ${pts(f.points)}</small>` : '') + (f.restrId ? `<small>Applies: ${f.restrIds.map(id => esc(S.restrList.get(id) ? restrLabel(S.restrList.get(id)) : 'a deleted restriction')).join(', ')}</small>` : '') + ((f.taskIds || []).length ? `<small>Mandatory ${f.taskIds.length > 1 ? 'tasks' : 'task'}: ${f.taskIds.map(id => esc(S.items.get(id) && !S.items.get(id).archived ? S.items.get(id).title : 'a removed task')).join(', ')}${f.restrId ? ' (restrictions last until you confirm done)' : ''}</small>` : ''), btn('Apply', 'applyFine', f.id) + btn('Edit', 'editFine', f.id, 'quiet') + btn('Duplicate', 'dupFine', f.id, 'quiet') + btn('Delete', 'delFine', f.id, 'quiet'));
  const on = L.locked(S, new Date());
  const mode = `<h2>Penalty mode</h2>${on ? banner(`ON until ${when(on.until)}. ${S.workerName} cannot use rewards and earns no points.`) : ''}
    <button type="button" role="switch" aria-checked="${!!on}" class="switch" data-act="penaltyMode" data-id=""><span>Penalty mode</span><b>${on ? 'On' : 'Off'}</b></button>
    ${on ? `<div class="stack">${btn('Change end time', 'penaltyUntil', '', 'quiet')}</div>` : ''}
    <p class="empty">Blocks all rewards for ${esc(WRK())} until the time you set, and tasks done while it is on earn 0 points. When you turn it on you can also apply restrictions and give mandatory tasks. Once every one of those tasks is done you are asked whether to turn it off. Send an update when you turn it on or off.</p>`;
  return mode + `<div class="stack">${btn('New penalty', 'newFine')}</div>` + grouped('Common penalties', fines(), cardOf, 'Add the penalties you use often, such as "Late to start" or "Left a mess".', 'penalties') +
    '<p class="empty">' + WRK() + ' never sees this list. When you apply one, they see that deduction after your next update.</p>';
}
/* A copy starts as a new, unsaved form with the same settings and a name ending (copy), so it can be changed before saving. */
const copyName = t => `${t} (copy)`;
function fineForm(id, preset) {
  const x = preset || S.fines.get(id) || {};
  form(id ? 'Edit penalty' : 'New penalty', [
    { name: 'title', label: 'Penalty', value: x.title, required: true },
    { type: 'note', label: 'Use any mix of the three below: points, restrictions and mandatory tasks. At least one is needed.' },
    { name: 'points', label: 'Points to deduct (0 for none)', type: 'number', value: x.points || 0 },
    { name: 'restrIds', label: 'Restrictions to apply (optional)', type: 'checks', value: x.restrIds || [], options: restrList().map(r => [r.id, restrLabel(r)]) },
    { name: 'taskIds', label: 'Mandatory tasks to give (optional). Any restrictions then last until you confirm the tasks are done', type: 'checks', value: x.taskIds || [], options: items('task').map(t => [t.id, t.title]) },
    ...groupFields(fines(), x.group)
  ], f => {
    const n = Number(f.points || 0);
    if (!f.title.trim()) { alert('Enter a name.'); return false; }
    if (!Number.isInteger(n) || n < 0) { alert('Enter the points as a whole number, 0 or more.'); return false; }
    const ids = f.restrIds.filter(id => restrList().some(r => r.id === id)), tasks = f.taskIds.filter(t => items('task').some(i => i.id === t));
    if (!n && !ids.length && !tasks.length) { alert('Choose at least one: points to deduct, a restriction or a task.'); return false; }
    emit('fine.save', { id: id || uid(), title: f.title.trim(), points: n, restrId: ids[0] || '', restrIds: ids, taskIds: tasks, group: pickGroup(f, fines()) });
  });
}

function syncScreen() {
  const n = unsent();
  const owner = db.role === 'owner';
  return `${typeof serverSection === 'function' ? serverSection() : ''}<h2>${typeof srvState !== 'undefined' && srvState ? 'Swap files (backup)' : 'Swap updates'}</h2><p>${n ? `<b>${owner ? 'Changes not yet saved to the owner file.' : `${n} change${n === 1 ? '' : 's'} not yet sent.`}</b>` : 'Nothing waiting to be sent.'}${db.lastSent ? ` Last saved ${nice(db.lastSent)}.` : ''}</p>
  <p>${owner ? 'Using two devices? Use one at a time: <b>update from the owner file before you start</b>, and save it when you finish. Choose Save to Files > shared folder > Replace.'
    : `Save to Files > shared folder > replace your old file. To receive, pick <b>${esc(ownerFileName())}</b>.`}</p>
  <div class="stack">${btn(owner ? 'Save owner file' : 'Save worker file', 'sendUpdate')}${fileBtn(owner ? 'Sync owner changes from another device' : 'Import owner data')}${owner ? fileBtn('Import worker changes') : ''}${btn(owner ? 'Copy owner data as text' : 'Copy worker changes as text', 'copy', '', 'quiet')}${btn(owner ? 'Paste worker changes text' : 'Paste owner data text', 'paste', '', 'quiet')}</div>
  ${db.role === 'owner' ? `<h2>Names and passwords</h2><div class="stack">${btn('Edit names and colours', 'names', '', 'quiet')}${btn('Change owner PIN', 'changePin', '', 'quiet')}${btn(`${S.workerName}'s PIN`, 'workerPin', '', 'quiet')}${btn('Change shared passphrase', 'changePass', '', 'quiet')}${btn('Change owner private passphrase', 'changeOwnerPass', '', 'quiet')}${btn('New recovery code', 'recoveryCode', '', 'quiet')}</div>` : ''}
  ${db.role === 'worker' ? `<h2>Out of step?</h2><div class="stack">${btn('Reconcile with ' + OWN(), 'reconcile', '', 'quiet')}</div>` : ''}
  <h2>Sounds</h2><p>Play a sound on this phone when a timer, restriction or penalty mode starts or finishes. It only plays while the app is open and the phone is not on silent.</p>
  <button type="button" role="switch" aria-checked="${soundPref()}" class="switch" data-act="sound" data-id=""><span>Timer sounds</span><b>${soundPref() ? 'On' : 'Off'}</b></button>
  <div class="stack">${btn('Play start sound', 'soundTest', 'start', 'quiet')}${btn('Play finished sound', 'soundTest', 'done', 'quiet')}</div>
  <h2>Icon badge</h2><p>Shows a number on the app icon. While you have changes on this phone that you have not saved or sent yet, it shows how many (the same count as the red number on the Settings tab). Otherwise it shows tasks in progress plus reward timers that are running (a task with a timer counts once). Close the app with unsaved changes and the icon keeps reminding you. It needs the app on your Home Screen, iOS 16.4 or later, and permission for notifications. It updates while the app is open and keeps its last number after you close it: a web app cannot update it, or sound an alert, while it is closed.</p>
  <button type="button" role="switch" aria-checked="${badgePref()}" class="switch" data-act="badge" data-id=""><span>Icon badge</span><b>${badgePref() ? 'On' : 'Off'}</b></button>
  <h2>App version</h2><p>${appVersion ? `Version ${appVersion}. ` : ''}Checks for a newer version and restarts the app. Your data is kept.</p><div class="stack">${btn('Reload app', 'reload', '', 'quiet')}</div>
  ${whatsNew()}
  <h2>This phone</h2><p>${db.role === 'owner' ? 'Your record is on this device and in the owner file. Keep a copy of that file somewhere else now and then.' : OWN() + ' holds the master record. Nothing you ask for counts until they approve it.'}</p><div class="stack">${currentPin() ? btn('Lock now', 'lock', '', 'quiet') : ''}${btn('Erase this phone', 'reset', '', 'danger')}</div>`;
}
/* ---------- What's new (Settings screen) ----------
   Newest first. Each entry says who it is for: 'both', 'owner' or 'worker'. An entry about something only the owner can see
   (the penalties list, bonuses, scheduled restrictions, hiding history) MUST be 'owner', or it would tell the worker it exists.
   Add a release here, with the same number as VERSION in sw.js, whenever an app file changes. tests/whatsnew.js checks both. */
const NOTES = () => [
  { v: 92, title: 'Several discounts on a reward', items: [
    ['new', 'owner', 'On a reward, Add discount gives it a discount option: a name, details, points off or a percentage off, optional first and last days, and the most times it can be used (0 = no limit). A reward can have several, each switched on or off, edited, deleted or reset on its own. ' + WRK() + ' can tick any number when asking to buy and they add together (never below 0); your phone works out the price. A discount counts as used once you approve the purchase, and is held against its limit while one waits. A price you change by hand uses none of them. The old single Discount button is replaced; one you already set keeps working.'],
    ['new', 'worker', 'A reward with discount options shows a small star. When you ask to buy it, tick any discounts you want to use: they add together, and ' + OWN() + '\'s phone works out the price you pay. The Rewards list shows what each one takes off, when it is available and how many uses are left.'],
  ] },
  { v: 91, title: 'Loans', items: [
    ['new', 'owner', 'Turn on loans on the Points tab and set the daily interest (fixed points, or a percentage of what is owed, rounded up). ' + WRK() + ' asks for an amount; you approve it, change the amount or decline it in the Inbox. Your phone records the interest each day at 8am; a change to the set-up applies to new loans only.'],
    ['new', 'worker', 'You can ask ' + OWN() + ' for a loan on the Points tab, one at a time. Once approved the points are added to your balance. Interest is added to what you owe each day at 8am from the next morning, and you can pay back any amount whenever you like.'],
  ] },
  { v: 90, title: 'Savings accounts', items: [
    ['new', 'owner', 'Set up savings account types on the Points tab: daily interest (fixed points or a percentage of the balance, paid in at 8am), a minimum balance, the most that can be paid in, and an optional minimum time before anything can be taken out. Edit, switch off or delete a type at any time; interest changes apply from the next 8am. You can close any account, returning its points at once, or change its return date.'],
    ['new', 'worker', 'Open savings accounts on the Points tab. Points you pay in earn interest for each day at 8am, recorded by ' + OWN() + '\'s phone, and cannot be spent until they come back to your main balance. Each account shows its balance, its terms, the last interest paid and, if it has a minimum time, the date your points come back.'],
  ] },
  { v: 89, title: 'Several bonus options, rated by how much was done', items: [
    ['new', 'worker', 'When you start a task you can tick several bonus options, not just one. On a task ' + OWN() + ' gave you, tap Add bonus options to add any that are open, so the extra work is seen when it is ranked.'],
    ['new', 'owner', 'When you rank a task taken with bonus options, each one has its own percentage (100%, 90%, 75%, 50%, 25% or 0%), and that share of its extra points is added on its own history line. ' + WRK() + ' can also add open bonus options to a task you gave, and your phone accepts those by itself.'],
  ] },
  { v: 88, title: 'Bonus options on tasks', items: [
    ['new', 'owner', 'A task can now have several bonuses (Add bonus on its card). Each has a name, the extra conditions, extra points, optional first and last days, a limit and its own on/off switch, and a small star shows on tasks with a bonus open. Make one unavailable or available, edit or delete it, and reset its count once the limit is reached. When you rank a task taken with a bonus you say whether its conditions were met, and the extra points are added on their own line.'],
    ['change', 'owner', 'This replaces the single task Bonus button. A task bonus you set earlier keeps working until it ends.'],
    ['new', 'worker', 'Tasks with a star have bonus options. When you start one you can choose the standard task or a bonus, with its extra conditions and points. The extra points only count if ' + OWN() + ' confirms the conditions were met when ranking it.'],
  ] },
  { v: 87, title: 'Start a timer on demand', items: [
    ['new', 'owner', 'A task or reward with a timer now has a Start timer now button on its card for you, whether it starts when ' + WRK() + ' chooses or at a fixed time. Send an update so ' + WRK() + ' sees it running.'],
    ['new', 'worker', 'Your timer can now also be started by ' + OWN() + ', as well as by you or at its fixed time. It counts down as usual once it begins.'],
  ] },
  { v: 86, title: 'Penalty mode earns no points', items: [
    ['new', 'both', 'Tasks done while penalty mode is on now earn 0 points, as well as rewards being unavailable. A task finished before it started still earns as usual.'],
    ['new', 'owner', 'Turning penalty mode on now lets you tick restrictions to apply and mandatory tasks to give. When every one of those tasks is ranked as done, you are asked whether to switch penalty mode off.'],
  ] },
  { v: 85, title: 'Security tidy-up', items: [
    ['fix', 'both', 'Behind-the-scenes hardening: new kinds of record now stay private by default, and the page is told to refuse extra base addresses, plug-ins and native form posts.'],
  ] },
  { v: 84, title: 'Safer names', items: [
    ['fix', 'both', 'Names and the install type can no longer carry markup: the characters < > and " are dropped when a name is read, so a name can never change how a screen is drawn.'],
  ] },
  { v: 83, title: 'Rules: tick what applies when broken', items: [
    ['change', 'owner', 'The rule form no longer has a dropdown of penalties. It now shows checklists: tick any saved penalties, any saved restrictions and any mandatory tasks to apply if the rule is broken, in any mix. Apply penalty on the rule, and the form for a reported break, are filled in from what you tick, and you can still change it there. ' + WRK() + ' is still told only how many points it costs and that a restriction may apply, and no longer receives the links themselves.'],
  ] },
  { v: 82, title: 'Load icon matches how data is saved', items: [
    ['fix', 'both', 'The load icon on ' + WRK() + "'s phone now follows how " + OWN() + ' saves: it asks for the file when ' + OWN() + ' saves files, and uses copied text only when ' + OWN() + ' copies text.'],
  ] },
  { v: 81, title: 'Broken rules: choose freely', items: [
    ['change', 'owner', 'Choose what applies, for a broken rule, is now freeform: tick any of your saved restrictions and any tasks, set the points, and add a one-off restriction if you like. Your saved penalties appear as tick boxes at the top: ticking one fills in its points, restrictions and tasks (the linked one is ticked to start with), and everything can still be changed before you apply it. One length box covers all the restrictions; blank keeps each one\u2019s saved length.']] },
  { v: 80, title: 'Penalties in any combination', items: [
    ['change', 'owner', 'A penalty can now do any mix of three things: deduct points, apply restrictions and give mandatory tasks. The either/or choice has gone; set the points to 0 for none, and tick any restrictions and tasks. Applying it, from the Penalties tab, the Missed button or a broken rule, does all of them together.'],
    ['change', 'worker', 'A rule can now warn that breaking it costs points and that a restriction may apply, both at once.']] },
  { v: 79, title: 'Task bonus limits and pasting', items: [
    ['fix', 'both', 'Paste boxes now fill themselves in with ' + WRK() + "'s changes as well as " + OWN() + "'s data, and leave out any words around the update, as when it is copied out of a message. Before, only " + OWN() + "'s data was recognised."],
    ['change', 'both', 'A special offer on a task is now called a Bonus. It can have a limit on how many times it is taken at the bonus price; after that the task is back to its normal points. A task taken at the bonus price keeps it.'],
    ['new', 'owner', 'Bonus on a task has a most-times limit (0 = no limit), counted from approved tasks done at the bonus price, with ones taken and still open held against it. Ad hoc tasks no longer show Missed.'],
    ['new', 'owner', 'A folder icon at the top imports ' + WRK() + "'s changes: it opens the paste box (filled in from the clipboard) or the file picker, whichever " + WRK() + "'s phone is set to use. It is hidden with server sync."],
    ['new', 'owner', 'Pick random task, on the Tasks tab, suggests a task that can be given now. The circular arrows suggest another; Assign now gives it as mandatory by default, so it goes straight to in progress.']] },
  { v: 78, title: 'Overdraft', items: [
    ['new', 'owner', 'Overdraft, on the Points tab: let ' + WRK() + ' buy rewards past zero, down to a limit you set. While the balance is below zero, a daily charge comes off at 8am (a fixed number of points, or a percentage of the amount below zero, rounded up), and the restrictions you choose are active. They end by themselves when the balance is back to 0 or more.'],
    ['new', 'owner', 'A purchase that would take the balance below zero is flagged in the Inbox with the new balance, the daily charge and the restrictions, and approving it asks you first. One past the limit cannot be approved: turn it down or amend the price.'],
    ['new', 'both', 'A red Overdraft pill shows by the points at the top while the balance is below zero. Restrictions that are on because of it say so on their card.'],
    ['new', 'worker', 'When ' + OWN() + ' allows an overdraft, you can ask for a reward that takes you below zero. Before it is sent you are told your new balance, the daily charge and any restrictions that will apply. The terms are on the Points tab.']] },
  { v: 77, title: 'Skipped tasks, restriction pills and penalty tasks', items: [
    ['new', 'both', 'A repeating task can be skipped for the current period. It is not needed that period, so it does not go overdue, and it is needed again from the next one. ' + OWN() + ' can change their mind with Required again.'],
    ['new', 'owner', 'Skip is on a still-to-do or overdue task, in the Inbox and on the Tasks tab. Skipped tasks are listed in the Inbox with Required again. Doing a task again (Do this again) also cancels its skip.'],
    ['new', 'owner', 'Saved restrictions and the restrictions history now show the red No points earned and No rewards pills, as the active ones do.'],
    ['new', 'owner', 'A penalty can also give mandatory tasks, with or without points or restrictions. Any restrictions it applies last until you confirm every one of the tasks as done, whatever length they were saved with, then they end by themselves. It works from the Penalties tab, the Missed button, and a broken rule you approve. A task given this way earns no points unless you choose the usual points.'],
    ['new', 'worker', 'A restriction that came with tasks says it stays active until ' + OWN() + ' confirms the tasks are done, and ends by itself when they are.']] },
  { v: 76, title: 'Discounts with a limit', items: [
    ['change', 'owner', 'On a reward, the Offer button is now called Discount (and End discount). Tasks keep Offer.'],
    ['new', 'owner', 'A discount can have a most-purchases limit. Once that many purchases have been made at the discount price it ends by itself and the reward goes back to its normal price. Enter 0 for no limit. Setting the discount again starts the count again.'],
    ['new', 'worker', 'A reward on discount shows how many purchases are left at the discount price, when ' + OWN() + ' has set a limit. It returns to the normal price after the last one.']] },
  { v: 75, title: 'Start pages, Duplicate and Load', items: [
    ['change', 'both', 'The app now opens on the To do tab for ' + WRK() + ' and on the Inbox for ' + OWN() + '. The button to begin a task is now called Start task, including on a task that has been assigned.'],
    ['new', 'owner', 'Tasks, penalties and saved restrictions have a Duplicate button. It opens the form filled in with the same settings and a name ending (copy), so you can change what differs and save it as a new one. Cancel saves nothing.'],
    ['new', 'worker', 'A folder icon at the top, left of the save icon, loads the latest data from ' + OWN() + ': from a file or from copied text, whichever the save icon is set to use. It is hidden when the server syncs by itself.']] },
  { v: 74, title: 'Restrictions that stop points or rewards', items: [
    ['new', 'owner', 'A restriction can now have two switches: no points earned from tasks while it is active, and no buying rewards while it is active. Set them on a saved restriction, or choose Yes or No for just one time when you start it (a one-off starts with both off). Work done while a no-points restriction is active earns 0 points when you rank it, whatever you enter, and the rank form says so. A restriction that stops buying works like penalty mode for rewards, until it ends or you lift it. You can change either switch on a running restriction with Edit.'],
    ['change', 'owner', 'Penalty cards now list the restrictions they apply, each with its usual length in brackets, for example No phone (2h). The same lengths show wherever you pick saved restrictions, so different lengths of one restriction can be told apart.'],
    ['new', 'worker', 'A restriction that also stops you earning points or buying rewards shows red pills on its card: No points earned and No rewards. While it is active, tasks you do earn 0 points, and Rewards shows a red message saying when you can buy again.']] },
  { v: 73, title: 'Restriction already active', items: [
    ['new', 'owner', 'When you start a restriction that is already active (the same name), you now choose: Extend it by the length being added, or Replace it, which ends the current one and starts the new one. If the current one already lasts until you lift it, you can leave it as it is. This applies wherever you start restrictions: a saved or one-off restriction, a penalty, Missed, a broken rule and a given-up task. Nothing is applied, and no points move, until you choose, and Cancel changes nothing. One that starts later is not asked about.']] },
  { v: 72, title: 'Custom: several times in a period', items: [
    ['new', 'owner', 'How often on a task now has Custom. Choose it, then say how many times the task is needed (1 to 99) and whether that is in each day, week (Monday to Sunday) or month, for example 3 times a week. It is done for the period once that many have been approved.'],
    ['new', 'both', 'A task that is needed several times in a period shows how many are done, for example 1 of 3 done, and its label says 3 times a week. It is overdue if the last period did not get all of them and this one is not complete yet. It can be taken on one at a time until all are approved, and ' + WRK() + ' can log it several times in one go, up to the number still needed.'],
    ['change', 'owner', 'Do this again on a task needed several times takes off only the latest approval, so the count goes down by one.']] },
  { v: 71, title: 'Clock in the header', items: [
    ['new', 'both', 'A clock now shows at the top, left of the padlock, whenever a repeating task is overdue (red) or, if none is overdue, still to do this period (yellow). The number is how many. Tap it to open Tasks already filtered to those tasks.'],
    ['new', 'both', 'The Tasks screen has Upcoming and Overdue buttons above the list. Tap one to show only the matching tasks and tap it again to show everything. Upcoming means wanted this period, not done yet and not overdue.']] },
  { v: 70, title: 'Overdue and still to do', items: [
    ['new', 'both', 'Daily, weekly and monthly tasks now remember when they were last approved as done. A weekly task is wanted once between Monday and Sunday, a monthly one once in a calendar month. Each task card says Done, Overdue or Still to do, and the To do screen (and the Inbox for the person who sets the tasks) has an Overdue tasks list and a Still to do list. A task is overdue when it was not done in the period before and has not been done since.'],
    ['new', 'owner', 'A task that has been done this period has a Do this again button. It makes the task count as not done, so ' + WRK() + ' needs to do it again in the same period, and it becomes overdue by the usual rules if it is not. Add a comment to say why. Points already given stay, so change them under Points if you want to.'],
    ['new', 'worker', 'When ' + OWN() + ' asks for a task to be done again, its card says so, with the comment ' + OWN() + ' wrote, and it goes back into Still to do or Overdue.']] },
  { v: 69, title: 'Save icon defaults', items: [['change', 'owner', 'Without a server, the save icon on ' + WRK() + "'s phone now copies the changes as text by default, and yours still saves a file. A choice you already made in Edit names and colours is kept, and you can change either one there."], ['change', 'worker', 'Without a server, the save icon at the top now copies your changes as text by default, ready to paste to ' + OWN() + '. ' + OWN() + ' can change this.']] },
  { v: 68, title: 'Missed tasks', items: [['new', 'owner', 'Each task on your Tasks list has a Missed button, for when it was not done in time. Tick one or more of your penalties and add a note. Points come off straight away, and if a penalty applies restrictions you then set how long each lasts (pre-filled with its saved length; 0 means until you lift it). Send an update so ' + WRK() + ' sees the result.']] },
  { v: 67, title: 'Settings, and a type for each install', items: [
    ['change', 'both', 'The Sync tab is now called Settings and has a cog icon. Everything that was there is still there.'],
    ['new', 'owner', 'Give an install a type, a name such as Smith house, in Settings > Edit names and colours (or when you first set up). It is blank by default. It shows in a coloured pill in the middle of the top bar, goes into the names of the files you save (task-track-owner-smith-house.txt), and is saved with your data. ' + WRK() + "'s phone shows it too, and the saved worker file carries it in its name. Running several owners and workers on one server? A phone connects to its own type, so each keeps its own data. Ask for a code for a type on the server with invite --type."],
    ['new', 'worker', 'The top of the screen can show a name for this install, chosen by ' + OWN() + ' (for example Smith house). It is also in the name of the file you save, so files from different installs are not mixed up.']] },
  { v: 66, title: 'Penalties with several restrictions', items: [['new', 'owner', 'A penalty can now apply more than one restriction. In New penalty or Edit, choose Apply a restriction and tick as many saved restrictions as you like. Applying it starts them all together, each with its own saved length, and you can add one comment for ' + WRK() + '. A rule linked to such a penalty fills in the first restriction and ticks the rest when ' + WRK() + ' tells you it was broken. Penalties made before this update keep their single restriction.']] },
  { v: 65, title: 'Restrictions pill is red', items: [['change', 'both', 'The padlock in the header that shows active restrictions is now bright red with a white icon and number, with a white outline, so it stands out clearly on any app colour.']] },
  { v: 64, title: 'Wrong PIN keeps the box open', items: [['fix', 'both', 'Typing a wrong PIN or passphrase no longer closes its box. A message says it was wrong, the box is cleared with the cursor back in it, and you can type it again. Tap Cancel to close the box.']] },
  { v: 63, title: 'Tell about a broken rule', items: [['new', 'worker', 'Each rule in the Rulebook now has a button to tell ' + OWN() + ' that you broke it. Say how it happened. Nothing changes until ' + OWN() + ' has looked at it and decided. Owning up yourself can mean a smaller penalty, but that is up to ' + OWN() + '. The rule shows when you have told ' + OWN() + '.'], ['new', 'owner', WRK() + ' can now tell you that a rule was broken, with details of how, from the Rulebook. It arrives in your Inbox: choose points, a restriction or both, with the linked penalty filled in for you, and a percentage reduction for owning up. You can also approve it with no penalty or turn it down. The points deducted and the reduction are shown to ' + WRK() + ' in their history.']] },
  { v: 62, title: 'Links to pick your page', items: [['new', 'both', 'The first screen, before a phone is set up, now has a link to each role page, with its icon. Open your own page first, then tap Share > Add to Home Screen, and the icon on your Home Screen matches. The links are not shown once the app is on the Home Screen.']] },
  { v: 61, title: 'A Home Screen icon for each role', items: [['new', 'owner', 'The app can now have its own Home Screen icon for your role: a white padlock on red. Open the app address with ?as=owner on the end in Safari, then tap Share > Add to Home Screen. An icon you have already added keeps its old picture, because iPhones cannot change it. To swap it you would have to remove the app and set it up again, which erases the data on this phone, so save your owner file first.'], ['new', 'worker', 'The app can now have its own Home Screen icon for your role: a green tick on a white star, on blue. Open the app address with ?as=worker on the end in Safari, then tap Share > Add to Home Screen. An icon you have already added keeps its old picture, because iPhones cannot change it. To swap it you would have to remove the app and set it up again, which erases the data on this phone.']] },
  { v: 60, title: 'Simpler badge and header', items: [['change', 'both', 'The number on the Home Screen icon now shows only your unsaved changes while there are any, instead of adding them to tasks in progress and running timers. Once everything is saved it goes back to counting tasks in progress and timers.'], ['change', 'worker', 'The red banner about active restrictions on the other tabs has gone, because the padlock in the header already shows how many are active. Tap it to open Restrictions.']] },
  { v: 59, title: 'Comments on restrictions', items: [['new', 'owner', 'When you start a restriction you can now add a comment for ' + WRK() + ' as well as the details of what they must do. For a saved restriction the details are filled in and you can add to them. You can also edit the comment while it runs, and it also works when approving a give-up with a restriction.'], ['new', 'worker', 'A restriction can now come with a comment from ' + OWN() + ', shown under what you must do.']] },
  { v: 58, title: 'Unavailable rewards are grey', items: [['new', 'both', 'A reward that is unavailable for now is shown as a grey card, so it stands out from the ones that can be bought.']] },
  { v: 57, title: 'Save icon in the header', items: [
    ['new', 'worker', 'A floppy-disk icon at the top of every screen, left of the restrictions icon, shows how many changes are not saved yet. It is greyed out when there is nothing to save. Tap it to send them to ' + OWN() + ': to the server if you are connected, otherwise the way ' + OWN() + ' has chosen for your phone (a file, or the changes copied as text).'],
    ['new', 'owner', 'A floppy-disk icon at the top of every screen, left of the restrictions icon, shows how many changes are not saved yet and is greyed out when there are none. Tap it to save to the server if you are connected, otherwise as a file or as copied text. Under Names and colours you choose which, separately for your phone and ' + WRK() + "'s."]] },
  { v: 56, title: 'Restrictions in the header', items: [['new', 'both', 'When a restriction is active, a padlock with the number of active restrictions appears at the top of every screen. Tap it to go straight to the Restrictions tab.']] },
  { v: 55, title: 'Earn the points for a reward', items: [['new', 'worker', 'A reward you cannot afford yet now has a Find tasks to earn it button. It lists the tasks you could take on, with the ones that cover the shortfall on their own first. Pick one and Accept task starts it.'], ['new', 'owner', WRK() + ' now has a Find tasks to earn it button on rewards they cannot afford yet. It lists the available tasks and lets them take one on from there. It works like Accept task.']] },
  { v: 54, title: 'Icon badge shows unsaved changes', items: [['new', 'both', 'The number on the Home Screen icon now also counts changes on this phone that have not been saved or sent yet, the same as the red number on the Settings tab. It clears once you save, send or sync. It needs the Icon badge setting to be on.']] },
  { v: 53, title: 'Log a task as done', items: [['new', 'owner', 'Each task on your list has a Log as done button for work ' + WRK() + ' has already done. You rank it straight away, the points are added and the task closes, with no assigning or approving first. ' + WRK() + ' sees it in their history after your next update.']] },
  { v: 52, title: 'Icons on the tab bar', items: [['new', 'both', 'Each tab along the bottom now has an icon above its name, and the count badges sit on the icons.']] },
  { v: 51, title: 'Paste boxes fill themselves in', items: [['new', 'both', 'When you open a paste box and your clipboard already holds an update, the box is filled in for you. Other copied text is never pasted in. Your iPhone may ask you to allow the paste.']] },
  { v: 50, title: 'Lengths of time', items: [
    ['change', 'both', 'Every length of time is now typed with units: w weeks, d days, h hours, m minutes, s seconds. For example 3w 4d 12h 30m, 90m or 45s. Countdowns use the same style.'],
    ['new', 'owner', 'Timers and restrictions can now last up to a year. Lengths you saved before carry over unchanged.']] },
  { v: 49, title: "What's new", items: [
    ['new', 'both', 'This list on the Settings screen summarises each release. The latest is marked New until you tap a release.']] },
  { v: 48, title: 'Starting, progress and ranking', items: [
    ['new', 'owner', `Taking on a task no longer waits for you. Your phone records it when it imports ${WRK()}'s changes, always at your own price. Only finishing and giving up need approval.`],
    ['new', 'worker', `Taking on a task starts it straight away. Only finishing and giving up need ${OWN()}'s approval.`],
    ['new', 'worker', 'Update progress on a task in progress: say how far along you are and add a comment. It shows as a bar on the task card.'],
    ['new', 'owner', `${WRK()} can update progress on a task in progress with a comment. You see a bar and the latest comments on the task card, with nothing to approve.`],
    ['new', 'owner', 'Approving a give-up can deduct points, apply a saved or one-off restriction, or both.'],
    ['change', 'both', 'Grading is now called ranking.']] },
  { v: 47, title: 'Names everywhere', items: [
    ['change', 'both', `The names ${OWN()} chose are now used on both phones wherever a person is meant: headings, messages and buttons.`]] },
  { v: 46, title: 'Restrictions history and file buttons', items: [
    ['new', 'owner', 'The restrictions history lists every ended restriction. Hide one with the closed eye, or delete it for good with the bin. Points never change.'],
    ['fix', 'both', 'Import buttons could do nothing on iPhone if the screen redrew while the file chooser was open. Fixed.']] },
  { v: 0, title: 'Sync and sign-in', items: [
    ['new', 'both', 'Automatic sync through your own server while the app is open. Everything is encrypted before it leaves the phone.'],
    ['new', 'both', 'Sign-in lasts 3 days and renews itself each day. A phone that has been away reconnects with a new one-hour code (Settings > Reconnect).'],
    ['new', 'owner', 'A second owner phone can be added from the owner file. Use one at a time, and update it before you start.'],
    ['new', 'worker', `Any number of phones. Reconcile with ${OWN()} replaces this phone's data with the latest, whenever you need it.`],
    ['new', 'both', 'Reload app switches to a new version in one tap, and says when one is ready.'],
    ['change', 'both', 'The Sync buttons are named in matching pairs on both phones.'],
    ['fix', 'owner', 'Saving a backup file by hand no longer hides changes the server has not received yet.']] },
  { v: 0, title: 'Alerts and sounds', items: [
    ['new', 'both', 'Optional start and finish tones for timers and restrictions, set separately on each phone.'],
    ['new', 'both', 'An icon badge counts tasks in progress and running timers.'],
    ['new', 'both', 'Alerts when the app is closed, sent through your own server. The text never names a task.']] },
  { v: 0, title: 'Tasks and rewards', items: [
    ['new', 'both', 'Ad hoc tasks can be done any number of times, and each time is ranked on its own.'],
    ['new', 'owner', 'One-off tasks with details and an optional deadline, sent without saving them.'],
    ['new', 'both', `Deadlines, and mandatory tasks shown in red. After the deadline a task needs an extension or to be marked failed, and ${OWN()} decides.`],
    ['new', 'both', `Tasks and rewards can have a duration with a countdown, started by ${WRK()} or at a fixed time of day.`],
    ['new', 'both', 'Groups and search on the task and reward lists.'],
    ['new', 'worker', 'Suggestions for the list can say how often a task repeats.'],
    ['new', 'owner', 'A reward can be paused until a date and time, then comes back by itself.'],
    ['change', 'both', `Approving a purchase completes it, and ${WRK()} is told the next time they update.`]] },
  { v: 0, title: 'Rules and restrictions', items: [
    ['new', 'both', 'The Rulebook: themes with rules and requirements, searchable. A rule can warn how many points breaking it costs.'],
    ['new', 'both', 'Restrictions take no points, show the time left, and can be lifted early by offering points or something else.'],
    ['new', 'both', 'Penalty mode locks the rewards until a set time, with a red banner.'],
    ['new', 'owner', 'Penalties and bonuses are private lists. Missed deadlines raise a penalty only you see until you confirm it.'],
    ['new', 'owner', 'Restrictions can be scheduled for later, and stay hidden until they start.']] },
  { v: 0, title: 'Everyday use', items: [
    ['new', 'owner', 'Hide lines in the points history with the closed eye. Points never change, and Show hidden brings them back.'],
    ['new', 'owner', 'Choose both names and colours, and change any PIN, passphrase or recovery code.'],
    ['new', 'both', 'PIN boxes show the number keypad, and the app stays unlocked until it has been idle for 5 minutes.']] }
];
const noteKinds = { new: 'New', fix: 'Fix', change: 'Changed' };
const openNotes = new Set();
const seenRelease = () => { try { return +localStorage.getItem('task-track-seen') || 0; } catch (e) { return 0; } };
function whatsNew() {
  const mine = NOTES().map(n => ({ ...n, items: n.items.filter(i => i[1] === 'both' || i[1] === db.role) })).filter(n => n.items.length);
  const latest = Math.max(0, ...mine.map(n => n.v)), fresh = latest > seenRelease();
  return `<h2>What's new</h2>` + mine.map((n, i) => {
    const key = String(n.v || n.title), open = openNotes.has(key) || (i === 0 && !openNotes.has('closed:' + key));
    return `<details class="notes" data-rel="${esc(key)}" ${open ? 'open' : ''}><summary>${n.v ? `Version ${n.v} \u00b7 ` : ''}${esc(n.title)}${i === 0 && fresh ? ' <b class="chip new">New</b>' : ''}</summary><ul>${n.items.map(x => `<li><b class="chip ${x[0]}">${noteKinds[x[0]]}</b> ${esc(x[2])}</li>`).join('')}</ul></details>`;
  }).join('');
}
// remember what is open across redraws (the Settings screen redraws often)
document.addEventListener('toggle', e => {
  const d = e.target; if (!d.classList || !d.classList.contains('notes')) return;
  const key = d.dataset.rel; if (d.open) { openNotes.add(key); openNotes.delete('closed:' + key); } else { openNotes.delete(key); openNotes.add('closed:' + key); }
}, true);
// tapping a release heading counts as having looked: the New marker goes until a newer release arrives
document.addEventListener('click', e => {
  if (!e.target.closest || !e.target.closest('details.notes > summary')) return;
  try { const v = Math.max(0, ...NOTES().map(n => n.v)); if (v > seenRelease()) localStorage.setItem('task-track-seen', String(v)); } catch (x) { /* storage may be blocked */ }
}, true);
const screens = {
  owner: {
    Inbox: () => ((t => (t.length ? section('Timers', t.map(x => (S.jobs.has(x.id) ? jobCard(x) : buyCard(x))), '') : ''))([...S.jobs.values(), ...S.buys.values()].filter(x => ['running', 'scheduled'].includes(L.timerStatus(x, new Date()))))) + (penaltiesDue().length ? section('Missed deadlines', penaltiesDue().map(penaltyCard), '') : '') + section('Waiting for your approval', db.queue.map(requestCard), 'No requests.') + section('To rank', jobs('submitted').map(jobCard), 'Nothing to rank.') + section('Purchases', buys('pending').map(buyCard), 'None.') + cycleSections() + section('Waiting on ' + WRK(), [...jobs('offered', 'accepted', 'redo').map(jobCard), ...buys('countered').map(buyCard)], 'None.') + section('Closed', [...jobs('done', 'failed', 'rejected', 'declined', 'dropped', 'withdrawn').slice(0, 15).map(jobCard), ...buys('approved', 'delivered', 'declined', 'cancelled').slice(0, 10).map(buyCard)], 'Nothing yet.'),
    Tasks: () => `<div class="stack">${btn('One-off task', 'quickTask')}${btn('Pick random task', 'randomTask', '', 'quiet')}${btn('New task', 'newTask', '', 'quiet')}</div>` + randomCard() + taskFilterBar() + grouped('Task list', taskList(), itemCard, taskEmpty('Add your first task.'), 'tasks'),
    Rewards: () => `<div class="stack">${btn('New reward', 'newReward')}</div>` + grouped('Reward list', items('reward'), itemCard, 'Add your first reward.', 'rewards') + bonusSection(),
    Rules: rulebook,
    Penalties: penaltiesScreen,
    Restrictions: restrictionsScreen,
    Points: () => `<div class="stack">${btn('Add or deduct points', 'adjust')}</div>` + odSection() + savingsSection() + loanSection() + section('History', history(), 'No points yet.'),
    Settings: syncScreen
  },
  worker: {
    Rules: rulebook,
    'To do': () => `<div class="stack">${btn('Log something I did', 'log')}</div>` + section('Mandatory', urgent(jobs(...OPEN).filter(j => j.mandatory)).map(jobCard), 'Nothing mandatory.') + cycleSections() + section('Requests for you', urgent(jobs('offered').filter(j => !j.mandatory)).map(jobCard), 'No new requests.') + section('In progress', urgent(jobs('accepted', 'redo').filter(j => !j.mandatory)).map(jobCard), 'Nothing on the go.') + section('Awaiting ranking', jobs('submitted').map(jobCard), 'Nothing waiting.') + section('Recently closed', jobs('done', 'failed', 'rejected', 'declined', 'dropped', 'withdrawn').slice(0, 15).map(jobCard), 'Nothing yet.') + section('Turned down', refused(), 'Nothing.'),
    Tasks: () => `<div class="stack">${btn('Suggest a task or reward', 'suggest')}</div>` + section('My suggestions', suggestions(), 'None waiting.') + taskFilterBar() + grouped('Available tasks', taskList(), itemCard, taskEmpty('No tasks yet.'), 'tasks'),
    Rewards: () => (news().length ? section('New since your last sync', news().map(buyCard), '') + `<div class="stack">${btn('OK, got it', 'seenNews', '', 'quiet')}</div>` : '') + (rewardsOff() ? banner(rewardsOff().text) : `<div class="stack">${btn('Request something else', 'wish')}</div>` + grouped('Rewards', items('reward'), itemCard, 'No rewards yet.', 'rewards')) + section('My requests', buys('pending', 'countered', 'approved', 'delivered', 'declined', 'cancelled').slice(0, 20).map(buyCard), 'None yet.'),
    Restrictions: workerRestrictions,
    Points: () => loanSection() + savingsSection() + odSection() + section('History', history(), 'No points yet.'),
    Settings: syncScreen
  }
};

/* The start page's links to the two role pages, so the right icon is picked before Add to Home Screen. Not shown once the app is already on the Home Screen. */
function homeLinks() {
  let standalone = false; try { standalone = !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)); } catch (e) {}
  if (standalone) return '';
  const m = /[?&]as=(owner|worker)(&|$)/.exec(location.search), here = m ? m[1] : '';
  const link = (role, label, what) => `<a class="homelink" href="./?as=${role}"${here === role ? ' aria-current="page"' : ''}><img src="icon-${role}-180.png" alt="" width="48" height="48"><span><b>${label}</b><small>${here === role ? 'You are on this page. Now Share, then Add to Home Screen.' : what}</small></span></a>`;
  return `<section class="homelinks"><h2>Adding this to your Home Screen?</h2><p>Open your own page first, so the icon matches, then tap Share and Add to Home Screen. Skip this if it is already there.</p>${link('owner', 'Owner page', 'Padlock on red')}${link('worker', 'Worker page', 'Tick on a star, on blue')}</section>`;
}
/* Once the role is known, the page offers the matching Home Screen icon and remembers it, so adding the app to the Home Screen from Safari gets the right one. */
let iconRole = '';
function roleIcons() {
  if (!db || (db.role !== 'owner' && db.role !== 'worker') || iconRole === db.role) return;
  iconRole = db.role;
  try { localStorage.setItem('task-track-as', iconRole); } catch (e) {}
  const m = document.querySelector('link[rel=manifest]'), a = document.querySelector('link[rel=apple-touch-icon]');
  if (m) m.href = 'manifest-' + iconRole + '.webmanifest'; if (a) a.href = 'icon-' + iconRole + '-180.png';
}
function render() {
  if (busy) { renderPending = true; return; }   // a picker is open: draw again when it is done
  if (db && db.role === 'owner' && unlocked !== false && settleSavings(false)) save();
  roleIcons();
  if (!db) {
    applyTheme();
    $('header').innerHTML = '<h1>Task Track</h1>';
    $('nav').innerHTML = '';
    $('main').innerHTML = `<p>Tasks earn points, points buy rewards. Who uses this phone?</p>${homeLinks()}
      <h2>Owner</h2><div class="stack">${btn('Set up as owner', 'startOwner')}</div>
      <p>Already set up on another device? Save the owner file there, then:</p><div class="stack">${fileBtn('Add this owner device', 'owner', 'quiet')}${btn('Paste owner file text', 'joinOwnerPaste', '', 'quiet')}</div>
      <h2>Using a server?</h2><div class="stack">${btn('Connect to server', 'connect', '', 'quiet')}</div>
      <h2>Worker</h2><p>Get the first update from the owner, then:</p><div class="stack">${fileBtn('Import owner\'s file', 'join')}${btn('Paste owner\'s text', 'joinPaste', '', 'quiet')}</div>`;
    return;
  }
  S = db.role === 'owner' ? L.build(db.events, db.queue) : L.preview(db.events, waiting());
  restrSig = sigNow();
  applyTheme();
  if (currentPin() && !unlocked) {
    const owner = db.role === 'owner';
    $('header').innerHTML = '<h1>Task Track</h1>';
    $('nav').innerHTML = '';
    $('main').innerHTML = `<p>${owner ? "This is the owner's phone." : 'Enter your PIN to continue.'}</p><div class="stack">${btn('Unlock', 'unlock')}${owner
      ? btn('Forgot PIN', 'forgotPin', '', 'quiet')
      : `</div><p>Forgotten it? Ask the owner to set a new one, then import their update.</p><div class="stack">${fileBtn("Import owner's file", '', 'quiet')}${btn("Paste owner's text", 'paste', '', 'quiet')}`}</div>`;
    return;
  }
  const views = screens[db.role];
  if (!views[tab]) tab = views[db.role === 'worker' ? 'To do' : 'Inbox'] ? (db.role === 'worker' ? 'To do' : 'Inbox') : Object.keys(views)[0];   // the worker opens on To do, the owner on the Inbox
  $('header').innerHTML = `<div><small>${esc(db.role === 'owner' ? `${S.ownerName} · ${S.workerName}'s points` : `${S.workerName}'s points`)}</small><div class="balrow"><h1>${S.balance}</h1>${S.balance < 0 ? '<span class="od-pill" role="status">Overdraft</span>' : ''}</div></div><div class="mid">${TYPE() ? `<span class="type-pill" title="Type">${esc(TYPE())}</span>` : ''}</div><div class="hr"><div class="chips">${loadChip()}${saveChip()}${dueChip()}${restrChip()}</div>${S.reserved ? `<small>${S.reserved} awaiting approval</small>` : ''}</div>`;
  const live = restrs('active').length;
  $('main').innerHTML = (typeof signedOutBanner === 'function' ? signedOutBanner() : '') + views[tab]();
  filterRules();
  const n = pendingCount();
  const must = jobs(...OPEN).filter(j => j.mandatory).length;
  const fines = db.role === 'owner' ? penaltiesDue().length + db.queue.length : 0; // things waiting in the Inbox
  const navEl = $('nav'), keepLeft = navEl.scrollLeft;
  const badge = { Settings: n, 'To do': must, Restrictions: live, Rewards: news().length, Inbox: fines };
  navEl.innerHTML = Object.keys(views).map(k => `<button type="button" data-act="tab" data-id="${k}" class="${k === tab ? 'on' : ''}"><span class="ic">${TAB_ICONS[k] || ''}${badge[k] ? `<i>${badge[k]}</i>` : ''}</span><span>${k}</span></button>`).join('');
  // many tabs: the row scrolls sideways; keep its position and make sure the open tab is in view
  navEl.scrollLeft = keepLeft;
  const on = navEl.querySelector('.on');
  if (on && on.offsetLeft < navEl.scrollLeft) navEl.scrollLeft = on.offsetLeft - 8;
  else if (on && on.offsetLeft + on.offsetWidth > navEl.scrollLeft + navEl.clientWidth) navEl.scrollLeft = on.offsetLeft + on.offsetWidth - navEl.clientWidth + 8;
}

document.addEventListener('input', e => { if (e.target.id === 'find') { queries[tab] = e.target.value; filterRules(); } });
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act](b.dataset.id); });
/* Once the PIN is entered the app stays unlocked until it has been idle for 5 minutes.
   Leaving the app counts as idle time, so coming back after 5 minutes asks for the PIN again. */
/* ---------- sounds (per phone, off by default) ----------
   Two short tones made in the browser: one when something starts, one when it ends. Phones only allow
   sound after a tap, so the first tap anywhere prepares it. */
const soundPref = () => { try { return localStorage.getItem('task-track-sound') === '1'; } catch (e) { return false; } };
const setSoundPref = on => { try { localStorage.setItem('task-track-sound', on ? '1' : '0'); } catch (e) { alert('This phone would not save the setting.'); } };
const SOUNDS = { start: [[660, 0.12], [880, 0.2]], done: [[880, 0.15], [660, 0.15], [440, 0.35]] };
let audioCtx = null;
function audioReady() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); return audioCtx; } catch (e) { return null; }
}
function playSound(kind, force) {
  if (!force && !soundPref()) return;
  const ctx = audioReady(); if (!ctx) return;
  let t = ctx.currentTime;
  for (const [freq, len] of SOUNDS[kind]) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + len + 0.02); t += len;
  }
}
document.addEventListener('pointerdown', () => { if (soundPref()) audioReady(); }, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { badgeLast = -1; updateBadge(); });
/* What is running, waiting or finished, for tasks, rewards, restrictions and penalty mode. */
function soundStates() {
  const m = new Map(), now = new Date(), word = { running: 'on', active: 'on', ended: 'end', scheduled: 'wait', upcoming: 'wait', idle: 'wait' };
  for (const x of [...S.jobs.values(), ...S.buys.values()]) if (x.minutes) m.set('t' + x.id, word[L.timerStatus(x, now)]);
  for (const r of S.restrs.values()) m.set('r' + r.id, word[L.restrStatus(r, now)]);
  for (const k of S.lockdowns) m.set('m' + k.from, now >= new Date(k.until) ? 'end' : now >= new Date(k.from) ? 'on' : 'wait');
  return m;
}
/* ---------- icon badge, and alerts when the app is on screen no more ---------- */
const badgePref = () => { try { return localStorage.getItem('task-track-badge') === '1'; } catch (e) { return false; } };
const setBadgePref = on => { try { localStorage.setItem('task-track-badge', on ? '1' : '0'); } catch (e) { alert('This phone would not save the setting.'); } };
// Tasks in progress, plus reward timers running, plus changes on this phone that have not been saved or sent yet (the same figure as the red count on the Settings tab).
// Unsaved changes take over the badge while there are any; otherwise it counts tasks in progress and running reward timers.
const badgeCount = () => pendingCount() || jobs('accepted', 'redo').length + [...S.buys.values()].filter(b => L.timerStatus(b, new Date()) === 'running').length;
let badgeLast = -1;
function updateBadge() {
  if (!db || !S || !badgePref() || !('setAppBadge' in navigator)) return;
  const n = badgeCount();
  if (n === badgeLast) return;
  badgeLast = n;
  try { (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch (e) {}
}
/* Only works while the page is still alive (for example just after leaving it): iPhones stop web apps soon after. */
function notifyAway(kind) {
  if (typeof pushPref === 'function' && pushPref()) return;   // the server's alert covers it
  if (!badgePref() || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
  navigator.serviceWorker.ready.then(r => r.showNotification('Task Track', { body: kind === 'start' ? 'A timer or restriction has started.' : 'A timer or restriction has finished.', tag: 'tt-' + kind })).catch(() => {});
}
let soundPrev = null;
function checkSounds() {
  if (!db || !S) return;
  const now = soundStates();
  if (soundPrev) for (const [k, st] of now) {
    const was = soundPrev.get(k);
    if (st === 'on' && was !== 'on') { playSound('start'); notifyAway('start'); }
    else if (st === 'end' && was === 'on') { playSound('done'); notifyAway('done'); }
  }
  soundPrev = now;
}

/* Countdowns tick every second; a screen refresh happens when a restriction starts or ends. */
let restrSig = '';
const sigNow = () => (db && S ? 'p' + pendingCount() + ' ' + [...S.restrs.values()].map(r => r.id + L.restrStatus(r, new Date())).join() + [...S.jobs.values(), ...S.buys.values()].filter(x => x.minutes).map(x => x.id + L.timerStatus(x, new Date())).join() : '');
setInterval(() => {
  if (!db || !S) return;
  document.querySelectorAll('[data-until]').forEach(el => { el.textContent = left(el.dataset.until); });
  releaseDue();
  checkSounds();
  updateBadge();
  if (sigNow() !== restrSig && !$('#dlg').open && !document.hidden) render();
}, 1000);
const IDLE_MS = 5 * 60 * 1000;
let lastActive = Date.now();
function lockIfIdle() {
  if (busy) { lastActive = Date.now(); return; } // a share sheet or file picker is open
  if (db && unlocked && currentPin() && Date.now() - lastActive >= IDLE_MS) { unlocked = false; $('#dlg').close(); render(); }
}
['pointerdown', 'keydown', 'input', 'scroll', 'touchstart'].forEach(t => document.addEventListener(t, () => { lockIfIdle(); if (unlocked) lastActive = Date.now(); }, { capture: true, passive: true }));
setInterval(lockIfIdle, 10000);
document.addEventListener('visibilitychange', () => { lockIfIdle(); if (!document.hidden && !$('#dlg').open) render(); });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
setInterval(() => { if (db && !document.hidden && !$('#dlg').open && tab !== 'Rules' && document.activeElement.id !== 'find') render(); }, 30000);
/* If anything goes wrong, say so on screen instead of leaving a blank page. */
function showError(msg) {
  if (document.getElementById('fatal')) return;
  const b = document.createElement('div'); b.id = 'fatal'; b.setAttribute('role', 'alert');
  b.innerHTML = `<b>Something went wrong.</b> <span>${esc(String(msg).slice(0, 200))}</span> ${btn('Reload', 'hardReload')}`;
  document.body.prepend(b);
}
window.addEventListener('error', e => showError(e.message));
window.addEventListener('unhandledrejection', e => showError(e.reason && e.reason.message || e.reason));
/* Updates. A new version installs in the background; "Reload app" switches to it. */
function showUpdate() {
  if (document.getElementById('update')) return;
  const b = document.createElement('div');
  b.id = 'update';
  b.innerHTML = `<span>A new version is ready.</span>${btn('Reload app', 'reload')}`;
  document.body.appendChild(b);
}
const readVersion = () => window.caches && caches.keys().then(k => {
  appVersion = Math.max(0, ...k.map(n => +(/^task-track-(\d+)$/.exec(n) || [])[1] || 0)) || '';
});
if ('serviceWorker' in navigator) {
  let had = !!navigator.serviceWorker.controller; // the very first install is not an update
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) showUpdate(); had = true; });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    return navigator.serviceWorker.ready.then(readVersion).then(() => { if (!$('#dlg').open) render(); });
  }).catch(() => {});
}
async function reloadApp() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return location.reload();
    const running = appVersion;
    await reg.update();
    const next = reg.installing || reg.waiting;
    if (next) await new Promise((done, fail) => {
      const check = () => { if (next.state === 'activated') done(); else if (next.state === 'redundant') fail(new Error('install failed')); };
      next.addEventListener('statechange', check); check();
      setTimeout(() => fail(new Error('timed out')), 30000);
    });
    await readVersion();
    if (!next && !document.getElementById('update') && appVersion === running) return alert(`You have the latest version${appVersion ? ` (${appVersion})` : ''}.`);
    location.reload();
  } catch (e) { alert('Could not get the latest version. Check your internet connection and try again. Your data is unchanged.'); }
}
render();
