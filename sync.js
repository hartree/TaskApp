/* Server sync (optional). Both phones talk to your own Task Track server, which stores only the
   encrypted files. Everything is encrypted by the app before it leaves the phone, so the
   server never sees tasks, points or passphrases. The shared-folder file swap still works alongside. */
const SRV_KEY = 'task-track-server';
let srvState = null;
try { srvState = JSON.parse(localStorage.getItem(SRV_KEY)); } catch (e) { srvState = null; }
const srvKeep = () => { try { srvState ? localStorage.setItem(SRV_KEY, JSON.stringify(srvState)) : localStorage.removeItem(SRV_KEY); } catch (e) {} };
const net = { busy: false, again: false, timer: null, at: null, problem: '', conflict: false, older: false };

function noteLoaded() { if (srvState && net.expect != null) { srvState.ownerVersion = net.expect; net.expect = null; if (db && db.role === 'owner') srvState.pushedMark = db.savedMark; srvKeep(); } }
const cleanUrl = u => {
  u = String(u || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+/.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) return '';
  return u;
};
/* Sign-in: the server's token for this phone lasts 3 days. Once it is a day old the app swaps it for a new one
   (/api/token). The server keeps the old one working until the new one is first used, so a lost reply is harmless.
   A phone that stays closed for more than 3 days is signed out, and needs a new invite code (Reconnect). */
const TOKEN_REFRESH_MS = 24 * 3600e3;
let refreshing = null, refreshTried = 0;
const tokenStale = () => !!srvState && !srvState.signedOut && !!srvState.token && Date.now() - (srvState.got || 0) >= TOKEN_REFRESH_MS;
async function refreshToken() {
  if (refreshing) return refreshing;
  const mine = srvState; refreshTried = Date.now();
  refreshing = (async () => {
    try {
      const res = await fetch(mine.url + '/api/token', { method: 'POST', cache: 'no-store', headers: { Authorization: 'Bearer ' + mine.token } });
      let data = null; try { data = await res.json(); } catch (e) { data = null; }
      if (srvState !== mine) return;
      if (res.status === 200 && data && data.token) { mine.token = data.token; mine.got = Date.now(); mine.expires = data.expires; srvKeep(); }
      else if (res.status === 401) markSignedOut(data);
    } catch (e) { /* offline: the current token still works, so try again later */ }
    finally { refreshing = null; }
  })();
  return refreshing;
}
function markSignedOut(data) {
  if (!srvState || srvState.signedOut) return;
  srvState.signedOut = data && data.code === 'expired' ? 'expired' : 'removed'; srvKeep();
  net.problem = signedOutText(); if (typeof render === 'function') render();
}
const signedOutText = () => srvState && srvState.signedOut === 'expired'
  ? 'This phone was not opened for 3 days, so its sign-in ran out. Your data is safe. Tap Reconnect and enter a new code.'
  : 'This phone was removed from the server, or the server was reset. Tap Reconnect and enter a new code, or Disconnect.';
async function api(method, path, body, headers = {}, auth = srvState) {
  const mine = auth === srvState && !!auth;
  if (mine && tokenStale() && !refreshing && Date.now() - refreshTried > 3600e3 / 4) await refreshToken();
  else if (mine && refreshing) await refreshing;
  const send = token => fetch(auth.url + path, { method, cache: 'no-store', body, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers } });
  const sent = auth.token;
  let res = await send(sent);
  // a request that left just before a refresh finished can meet a server that has already moved on: use the new token once
  if (res.status === 401 && mine && srvState && srvState.token && srvState.token !== sent) res = await send(srvState.token);
  let data = null; try { data = await res.json(); } catch (e) { data = null; }
  if (res.status === 401 && mine && path !== '/api/token') markSignedOut(data);
  return { status: res.status, data };
}
/* Run an import without its pop-up messages; the first useful one is shown briefly instead. */
async function quietly(fn) {
  const real = window.alert, said = []; window.alert = m => said.push(String(m)); autoSync = true;
  try { await fn(); await new Promise(r => setTimeout(r, 60)); } finally { window.alert = real; autoSync = false; }
  const note = said.find(m => !/^(No new|Already up to date)/.test(m));
  if (note) toast(note.split('\n')[0]);
}
function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(t.timer); t.timer = setTimeout(() => { t.hidden = true; }, 5000);
}
const friendly = e => (e && e.name === 'TypeError') ? "Can't reach the server. Changes are kept and will sync when it is back." : String((e && e.message) || e);
/* Changes the server has not got yet. Separate from "saved to a file", so exporting a backup file never hides them. */
const dirtyOwner = () => !!db && db.role === 'owner' && !!srvState && mark() !== srvState.pushedMark;

async function connectServer(url, code, name) {
  url = cleanUrl(url);
  if (!url) return alert('Enter the server address, starting with https://');
  let r;
  try { r = await api('POST', '/api/redeem', JSON.stringify({ code, name, profile: TYPE() }), { 'Content-Type': 'application/json' }, { url }); }
  catch (e) { return alert("Can't reach that address. Check it and your internet connection."); }
  if (r.status !== 200) return alert(r.data && r.data.error || 'The server refused that code.');
  if (db && db.role !== r.data.role) return alert(`That code is for the ${r.data.role}, but this phone is set up as the ${db.role}. Nothing was changed.`);
  srvState = { url, token: r.data.token, device: r.data.device, role: r.data.role, got: Date.now(), expires: r.data.expires, name: String(name || '').slice(0, 40), ownerVersion: 0, workerVersions: {}, profile: String(r.data.profile || '') };
  srvKeep(); net.conflict = false; net.problem = '';
  // a phone with no type takes the install's type from the server code; the owner's record then carries it
  if (db && db.role === 'owner' && !TYPE() && r.data.profile) emit('setup', setupFields({ profile: r.data.profile }));
  toast('Connected to the server.');
  syncNow(true); render();
}

/* A phone whose sign-in ran out (or that was removed) gets a new one from a fresh invite code. The old token goes
   with the code, so the server can recognise the same phone and keep its place, its file and its alerts. */
async function reconnectServer(code) {
  const old = srvState; if (!old) return;
  let r;
  try { r = await api('POST', '/api/redeem', JSON.stringify({ code, name: old.name || '', token: old.token, profile: TYPE() }), { 'Content-Type': 'application/json' }, { url: old.url }); }
  catch (e) { return alert("Can't reach the server. Check your internet connection and try again."); }
  if (r.status !== 200) return alert(r.data && r.data.error || 'The server refused that code.');
  if (r.data.role !== old.role) return alert(`That code is for the ${r.data.role}, but this phone is the ${old.role}. Nothing was changed.`);
  srvState = { ...old, token: r.data.token, device: r.data.device, got: Date.now(), expires: r.data.expires, signedOut: null };
  srvKeep(); net.problem = ''; net.conflict = false; refreshTried = 0;
  if (r.data.device !== old.device && typeof pushNet !== 'undefined') pushNet.sig = '';   // a new device id: alerts must be registered again
  toast('Reconnected to the server.');
  syncNow(true); if (typeof pushPref === 'function' && pushPref()) pushUpload(true); render();
}
const signedOutBanner = () => (srvState && srvState.signedOut ? banner(srvState.signedOut === 'expired' ? 'Server sign-in ran out. Open Settings and tap Reconnect.' : 'This phone was removed from the server. Open Settings and tap Reconnect.') : '');

async function pullOwnerFile(manual) {
  const have = srvState.ownerVersion;
  const r = await api('GET', `/api/owner?since=${have}`);
  if (!srvState || srvState.ownerVersion !== have) return;   // changed while waiting (for example "Replace server data"): the next sync starts afresh
  if (r.status === 304) return;
  if (r.status === 401) throw new Error(signedOutText());
  if (r.status !== 200) throw new Error((r.data && r.data.error) || 'Server error');
  const { version, text } = r.data;
  if (!text) { srvState.ownerVersion = 0; srvState.pushedMark = null; srvKeep(); return; }   // the server is empty (new or reset): this phone sends its data
  if (version < have) { net.older = true; throw new Error('The server has older data than this phone. Was it restored from a backup?'); }
  if (db && db.role === 'owner') {
    if (dirtyOwner()) { net.conflict = true; throw new Error('The server has newer changes, and so does this phone. Tap "Use the server\'s version" to take the server\'s.'); }
    net.conflict = false;
  } else if (db && db.role === 'worker') {
    const box = JSON.parse(text), env = JSON.parse(box.shared);
    if (secret && secret.salt !== env.salt && !manual) throw new Error(OWN() + ' changed the shared passphrase. Tap Sync now and enter it.');
  } else {                                                                     // first load on a new phone: asks for the passphrase(s)
    if ($('#dlg').open || (!manual && net.asked === version)) return;
    net.asked = version;
  }
  net.expect = version;                                  // recorded once the file has really been loaded, even after passphrase prompts
  await quietly(() => receive(text, db ? undefined : (srvState.role === 'owner' ? 'owner' : 'join')));
  if (db) { srvState.ownerVersion = version; srvKeep(); }
}
async function pullWorkerFiles() {
  if (!db || db.role !== 'owner' || !secret) return;
  const r = await api('GET', '/api/worker');
  if (r.status !== 200) return;
  for (const f of r.data.files) {
    if (f.version <= (srvState.workerVersions[f.device] || 0)) continue;
    let env; try { env = JSON.parse(f.text); } catch (e) { continue; }
    if (env.salt !== secret.salt) { net.problem = `${f.name} uses a different shared passphrase.`; continue; }
    await quietly(() => receive(f.text));
    srvState.workerVersions[f.device] = f.version; srvKeep();
  }
}
async function pushOwnerFile(manual) {
  if (!db || db.role !== 'owner' || !dirtyOwner() || net.conflict) return;
  if (!secret || !ownerSecret) { if (manual) ready(); else net.problem = 'Set your passphrases to start syncing (Settings > Save owner file).'; return; }
  const out = await ownerFile();
  const r = await api('PUT', '/api/owner', out.text, { 'If-Match': String(srvState.ownerVersion), 'Content-Type': 'text/plain' });
  if (r.status === 200) { out.done(); srvState.ownerVersion = r.data.version; srvState.pushedMark = db.savedMark; srvKeep(); return; }
  if (r.status === 409) { net.conflict = true; throw new Error('Another owner device saved newer data. Tap "Use the server\'s version" to take it.'); }
  throw new Error((r.data && r.data.error) || 'Could not save to the server.');
}
async function pushWorkerRequests() {
  if (!db || db.role !== 'worker' || !secret || unsent() === 0) return;
  const out = await workerFile();
  const r = await api('PUT', '/api/worker', out.text, { 'Content-Type': 'text/plain' });
  if (r.status !== 200) throw new Error((r.data && r.data.error) || 'Could not send to the server.');
  out.done();
}

async function syncNow(manual) {
  if (!srvState) return;
  if (net.busy) { net.again = true; return; }
  if (srvState.signedOut) { net.problem = signedOutText(); return refreshSync(); }
  if (!navigator.onLine) { net.problem = 'Offline. Changes are kept and will sync later.'; return refreshSync(); }
  net.busy = true; net.problem = ''; net.older = false;
  try {
    if (srvState.role === 'owner') { await pullOwnerFile(manual); await pullWorkerFiles(); await pushOwnerFile(manual); }
    else { await pullOwnerFile(manual); await pushWorkerRequests(); }
    net.at = Date.now();
  } catch (e) { net.problem = friendly(e); }
  finally { net.busy = false; }
  refreshSync();
  if (net.again) { net.again = false; setTimeout(() => syncNow(false), 300); }
}
function refreshSync() { if (tab === 'Settings' && !$('#dlg').open && document.activeElement.tagName !== 'INPUT') render(); }
let soonTimer = null;
function syncSoon() { if (!srvState || net.busy) { if (net.busy) net.again = true; return; } clearTimeout(soonTimer); soonTimer = setTimeout(() => syncNow(false), 1500); }
setInterval(() => { if (srvState && !document.hidden) syncNow(false); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(false); });
window.addEventListener('online', () => syncNow(false));
setTimeout(() => syncNow(false), 800);

/* ---- alerts when the app is closed (optional: needs the server) ----
   The phone tells the server WHEN things start and end, with a short generic message. At those times the
   server sends a push through Apple, which wakes the app's service worker (sw.js) to show the alert and set
   the icon badge. The server never sees what a timer or restriction is for, only that something starts or ends. */
const PUSH_KEY = 'task-track-push';
const pushPref = () => { try { return localStorage.getItem(PUSH_KEY) === '1'; } catch (e) { return false; } };
const setPushPref = on => { try { localStorage.setItem(PUSH_KEY, on ? '1' : '0'); } catch (e) { alert('This phone would not save the setting.'); } };
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushNet = { sig: '', busy: false, problem: '', count: null, key: null };
const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const sameKey = (a, b) => !!a && !!b && a.byteLength === b.length && new Uint8Array(a).every((v, i) => v === b[i]);

/* Every start and end still to come, with the badge number to show then. Nothing here names a task or reward. */
function computeAlerts() {
  if (!db || !S) return [];
  const now = Date.now(), out = [];
  const add = (at, word, what, badge) => { if (at > now) out.push({ at, body: `${what} has ${word}.`, badge, tag: `tt-${at}-${what[0]}${word[0]}` }); };
  const timers = [...S.jobs.values(), ...S.buys.values()].filter(x => x.minutes && x.timer);
  const unsaved = pendingCount(), inProgress = jobs('accepted', 'redo').length;   // unsaved changes take over the badge, so a later alert does not wipe the reminder
  const rewardsRunning = t => [...S.buys.values()].filter(b => b.minutes && b.timer && +new Date(b.timer.start) <= t && t < +L.timerEnd(b)).length;
  const badgeAt = t => (typeof badgePref === 'function' && badgePref() ? (unsaved || inProgress + rewardsRunning(t)) : null);
  for (const x of timers) { const s = +new Date(x.timer.start), e = +L.timerEnd(x); add(s, 'started', 'A timer', badgeAt(s)); add(e, 'finished', 'A timer', badgeAt(e)); }
  for (const r of S.restrs.values()) {
    if (L.restrStatus(r, new Date()) === 'ended') continue;
    const e = L.restrEnd(r); add(+new Date(r.start), 'started', 'A restriction', badgeAt(+new Date(r.start))); if (Number.isFinite(e)) add(e, 'ended', 'A restriction', badgeAt(e));
  }
  for (const k of S.lockdowns) { add(+new Date(k.from), 'started', 'Penalty mode', badgeAt(+new Date(k.from))); add(+new Date(k.until), 'ended', 'Penalty mode', badgeAt(+new Date(k.until))); }
  return out.sort((a, b) => a.at - b.at).slice(0, 100);
}
async function pushKey() {
  if (pushNet.key) return pushNet.key;
  const r = await api('GET', '/api/push/key');
  if (r.status !== 200) throw new Error((r.data && r.data.error) || 'Could not ask the server about alerts.');
  if (!r.data.available) throw new Error('Your server cannot send alerts yet: ' + (r.data.reason || 'not set up') + '.');
  return (pushNet.key = r.data.key);
}
/* Subscribe if needed (and again if the server's key has changed), then give the server the current list. */
async function pushUpload(force) {
  if (!srvState || !db || !pushPref() || !pushSupported() || Notification.permission !== 'granted' || pushNet.busy || !navigator.onLine) return;
  pushNet.busy = true;
  try {
    const key = await pushKey(), reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options && sub.options.applicationServerKey, keyBytes(key))) { await sub.unsubscribe(); sub = null; }
    if (!sub) { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }); force = true; }
    const j = sub.toJSON(), alerts = computeAlerts(), sig = JSON.stringify([j.endpoint, alerts]);
    if (!force && sig === pushNet.sig) return;
    const r = await api('PUT', '/api/push', JSON.stringify({ subscription: { endpoint: j.endpoint, keys: j.keys }, alerts }), { 'Content-Type': 'application/json' });
    if (r.status !== 200) throw new Error((r.data && r.data.error) || 'The server did not accept the alerts.');
    pushNet.sig = sig; pushNet.count = r.data.alerts; pushNet.problem = '';
  } catch (e) { pushNet.problem = friendly(e); pushNet.sig = ''; }
  finally { pushNet.busy = false; if (tab === 'Settings' && !$('#dlg').open && document.activeElement.tagName !== 'INPUT') render(); }
}
async function pushEnable() {
  if (!srvState) return alert('Connect to your server first. It is the server that sends the alerts.');
  if (!pushSupported()) return alert('This browser cannot receive alerts. On an iPhone, add Task Track to the Home Screen (iOS 16.4 or later) and open it from there.');
  try { await pushKey(); } catch (e) { return alert(friendly(e)); }
  let ok = Notification.permission === 'granted';
  if (!ok) { try { ok = (await Notification.requestPermission()) === 'granted'; } catch (e) { ok = false; } }
  if (!ok) return alert('Notifications are not allowed for Task Track. Allow them in Settings > Notifications, then try again.');
  setPushPref(true); await pushUpload(true); render();
  if (pushNet.problem) alert(pushNet.problem);
}
async function pushDisable(quiet) {
  setPushPref(false); pushNet.sig = ''; pushNet.count = null; pushNet.problem = '';
  try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {}
  try { if (srvState) await api('DELETE', '/api/push'); } catch (e) {}
  if (!quiet) render();
}
setInterval(() => { if (pushPref() && !document.hidden) pushUpload(false); }, 5000);
document.addEventListener('visibilitychange', () => { if (pushPref()) pushUpload(document.hidden); });   // leaving: make sure the server has the latest list
setTimeout(() => { if (pushPref()) pushUpload(true); }, 2500);

/* ---- screens ---- */
function serverSection() {
  if (!srvState) return `<h2>Sync by server</h2><p>Optional. Updates then move between the two phones by themselves, with no files to save or pick. You need the address and a code from the person who runs the server.</p><div class="stack">${btn('Connect to server', 'connect', '', 'quiet')}</div>`;
  const host = srvState.url.replace(/^https?:\/\//, ''), owner = db && db.role === 'owner';
  const when = net.at ? new Date(net.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'not yet';
  return `<h2>Sync by server</h2><p><b>Connected</b> to ${esc(host)} as the ${esc(srvState.role)}.${srvState.profile ? ` Type: ${esc(srvState.profile)}.` : ''} Last synced: ${when}.${net.busy ? ' Syncing\u2026' : ''}</p>
    ${net.problem ? `<p class="late">${esc(net.problem)}</p>` : ''}
    <div class="stack">${srvState.signedOut ? btn('Reconnect', 'reconnect') : btn('Sync now', 'syncNow')}${net.conflict && owner ? btn("Use the server's version", 'useServer', '', 'quiet') : ''}${net.older && owner ? btn('Replace server data with this phone', 'pushAll', '', 'quiet') : ''}${owner ? btn('Invite a device', 'invite', '', 'quiet') + btn('Devices', 'devices', '', 'quiet') : ''}${btn('Disconnect', 'disconnect', '', 'quiet')}</div>
    <p class="empty">Syncs while the app is open, and again whenever you open it. A phone cannot sync in the background. The phone signs itself in again every day. If it isn't opened for 3 days, it needs a new code (Reconnect).</p>
    <h2>Alerts when the app is closed</h2>
    <p>Your server sends an alert, with the sound and icon badge, when a timer, restriction or penalty mode starts or ends, even if the app is closed. The alerts say only that something started or ended, never what. Needs the app on your Home Screen (iOS 16.4 or later).</p>
    <button type="button" role="switch" aria-checked="${pushPref()}" class="switch" data-act="pushToggle" data-id=""><span>Alerts when closed</span><b>${pushPref() ? 'On' : 'Off'}</b></button>
    ${pushPref() ? (pushNet.problem ? `<p class="late">${esc(pushNet.problem)}</p>` : `<p class="empty">${pushNet.count == null ? 'Registering\u2026' : `${pushNet.count} alert${pushNet.count === 1 ? '' : 's'} waiting on the server.`} Open the app now and then so the list stays current.</p>`) : ''}`;
}
Object.assign(acts, {
  connect: () => form('Connect to server', [
    { name: 'url', label: 'Server address', value: srvState ? srvState.url : '', type: 'url', required: true },
    { name: 'code', label: 'Code', required: true },
    { name: 'name', label: 'Name for this phone (optional)' }
  ], f => { connectServer(f.url, f.code, f.name); }, 'Connect'),
  syncNow: () => syncNow(true),
  reconnect: () => form('Reconnect to server', [
    { type: 'note', label: (srvState && srvState.role === 'owner'
      ? 'On the server, run: python3 task_track_server.py invite --role owner (add --data-dir if you set one). Or use Invite a device on another owner phone.'
      : `Ask ${S.ownerName || 'the owner'} to make a code: Settings > Invite a device.`) + ' The code works once, for 1 hour. Your data on this phone is kept.' },
    { name: 'code', label: 'New code', required: true }
  ], f => { reconnectServer(f.code); }, 'Reconnect'),
  pushToggle: () => (pushPref() ? pushDisable() : pushEnable()),
  useServer: async () => {
    if (!confirm("Replace this phone's unsaved changes with the server's version?")) return;
    const r = await api('GET', '/api/owner');
    if (r.status !== 200 || !r.data.text) return alert('Could not get the data from the server.');
    net.conflict = false; srvState.ownerVersion = r.data.version; srvKeep();
    db.savedMark = mark();                      // accept the loss, so the load goes ahead
    await receive(r.data.text); render();
  },
  pushAll: async () => {
    if (!confirm('Replace the data on the server with the data on this phone? Do this after restoring the server from an older backup, or to go back to a file you restored here.')) return;
    while (net.busy) await new Promise(r => setTimeout(r, 50));   // let any sync in flight finish first
    const r = await api('GET', '/api/owner');
    if (r.status !== 200) return alert('Could not reach the server.');
    srvState.ownerVersion = r.data.version; srvState.pushedMark = null; net.older = false; net.conflict = false; srvKeep();
    syncNow(true);
  },
  invite: () => form('Invite a device', [
    { type: 'note', label: 'The code works once, for 1 hour. It also reconnects a phone whose sign-in has run out.' },
    { name: 'role', label: 'Who is it for?', type: 'select', options: [['worker', `${S.workerName}'s phone`], ['owner', 'Another phone of mine']] }
  ], f => {
    api('POST', '/api/invite', JSON.stringify({ role: f.role }), { 'Content-Type': 'application/json' }).then(r => {
      if (r.status !== 200) return alert((r.data && r.data.error) || 'Could not make a code.');
      form('Invitation', [
        { type: 'note', label: `On the other phone choose Connect to server, enter this address and code. Tell ${f.role === 'worker' ? S.workerName : 'yourself'} the shared passphrase separately.` },
        { name: 'u', label: 'Server address', value: srvState.url }, { name: 'c', label: 'Code', value: r.data.code }
      ], () => {}, 'Done');
    }).catch(e => alert(friendly(e)));
  }, 'Make a code'),
  devices: async () => {
    let r; try { r = await api('GET', '/api/devices'); } catch (e) { return alert(friendly(e)); }
    if (r.status !== 200) return alert((r.data && r.data.error) || 'Could not list devices.');
    const ago = t => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 2 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
    const list = r.data.devices;
    form('Devices', [
      { type: 'note', pre: true, label: list.map(d => `${d.name} (${d.role}${d.current ? ', this phone' : ''}), seen ${ago(d.last_seen)}${d.expired ? ' - needs a new code' : ''}`).join('\n') },
      { name: 'rm', label: 'Remove a device (it is signed out at once)', type: 'select', options: [['', 'Keep them all'], ...list.filter(d => !d.current).map(d => [d.id, `${d.name} (${d.role})`])] }
    ], f => {
      if (!f.rm) return;
      api('DELETE', '/api/devices/' + encodeURIComponent(f.rm)).then(x => toast(x.status === 200 ? 'Device removed.' : 'Could not remove it.')).catch(e => alert(friendly(e)));
    }, 'Apply');
  },
  disconnect: async () => { if (confirm('Disconnect this phone from the server? Your data on this phone is kept.')) { if (pushPref()) await pushDisable(true); srvState = null; srvKeep(); net.problem = ''; net.conflict = false; render(); } }
});
