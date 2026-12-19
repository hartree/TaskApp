/* Task Track: rules. State is rebuilt from an append-only event list, so two
   phones that hold the same events always show the same totals. */
(function (root) {
  'use strict';
  const num = v => (Number.isFinite(+v) ? Math.round(+v) : 0);
  const str = v => String(v == null ? '' : v).slice(0, 500);
  /* A person's name or the install type is shown inside many sentences, so it may never carry markup: < > and " are dropped when the record is read, whoever wrote them. */
  const label = v => str(v).replace(/[<>"]/g, '');
  /* Durations are typed as, for example, "3w 4d 12h 30m" (w weeks, d days, h hours, m minutes, s seconds), in any order,
     each unit at most once. Blank or "0" means none. Returns whole seconds, or null if it cannot be read or is over a year. */
  const DUR_UNITS = [['w', 604800], ['d', 86400], ['h', 3600], ['m', 60], ['s', 1]], MAX_DURATION = 31536000;
  function parseDuration(text, max = MAX_DURATION) {
    const t = String(text == null ? '' : text).trim().toLowerCase();
    if (t === '' || t === '0') return 0;
    const seen = new Set(); let total = 0;
    const rest = t.replace(/(\d+)\s*([wdhms])/g, (_, n, u) => { if (seen.has(u)) return '!'; seen.add(u); total += Number(n) * Object.fromEntries(DUR_UNITS)[u]; return ' '; });
    if (rest.replace(/[\s,]/g, '') !== '' || !seen.size || !Number.isFinite(total) || total > max) return null;
    return total;
  }
  function fmtDuration(secs) {
    let n = Math.max(0, Math.round(+secs || 0)); const out = [];
    for (const [u, v] of DUR_UNITS) { const k = Math.floor(n / v); if (k) { out.push(k + u); n -= k * v; } }
    return out.join(' ');
  }
  const secsOf = (d, secsKey, oldKey, oldUnit) => (d[secsKey] != null ? Math.max(0, Math.min(MAX_DURATION, num(d[secsKey]))) : Math.max(0, num(d[oldKey])) * oldUnit);
  const pad = n => String(n).padStart(2, '0');
  const day = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  /* Daily, weekly (Monday to Sunday) and monthly (a calendar month) tasks are expected once in each period. */
  const REPEATING = ['daily', 'weekly', 'monthly'];
  /* A repeating task can be wanted several times in each period (`times`, stored with repeat = the period). An older phone ignores `times` and wants it once. */
  const needs = item => (item && REPEATING.includes(item.repeat) ? Math.max(1, Math.min(99, Math.floor(Number(item.times)) || 1)) : 1);
  const TAKEN = ['offered', 'accepted', 'redo', 'submitted'];   // a job that is open or waiting to be ranked
  /* How many more times it can be taken on this period: what is wanted, less what is approved or already open. */
  function remaining(state, item, now = new Date()) {
    if (!item) return 0; if (item.repeat === 'adhoc') return Infinity;
    const period = periodKey(item.repeat, now), mine = [...state.jobs.values()].filter(j => j.taskId === item.id && j.period === period);
    const used = mine.filter(j => (j.status === 'done' && !j.voided) || TAKEN.includes(j.status)).length;
    return Math.max(0, needs(item) - used);
  }
  function periodStart(repeat, date) {
    const d = new Date(date); d.setHours(0, 0, 0, 0);
    if (repeat === 'weekly') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    if (repeat === 'monthly') d.setDate(1);
    return d;
  }
  function periodKey(repeat, date) {
    const d = new Date(date);
    if (repeat === 'daily') return day(d);
    if (repeat === 'weekly') { d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return day(d); }
    if (repeat === 'monthly') return day(d).slice(0, 7);
    return 'once';
  }
  /* What a worker may ASK for. Nothing here counts until the owner decides. The owner's phone decides some of these
     itself on import (starting or declining a task, progress notes, worker-started timers); only finishing, failing,
     giving up, purchases, extensions and early lifts wait for the owner. */
  const REQUESTS = ['job.accept', 'job.decline', 'job.drop', 'job.submit', 'job.extend', 'job.fail', 'job.log', 'buy.request', 'buy.cancel', 'buy.agree', 'item.suggest', 'restr.lift', 'item.start', 'job.progress', 'job.bonus', 'rule.break', 'save.open', 'save.in', 'save.out', 'loan.request', 'loan.repay'];
  const validEvent = e => !!e && typeof e.id === 'string' && typeof e.type === 'string' && typeof e.at === 'string' &&
    !Number.isNaN(Date.parse(e.at)) && !!e.d && typeof e.d === 'object';
  const validRequest = e => validEvent(e) && REQUESTS.includes(e.type);
  const is = (x, ...st) => !!x && st.includes(x.status);

  /* App colours, one per mode, chosen by the owner. Each has a light and a dark version, checked for readable text.
     Red is left out on purpose: it means "mandatory" and "warning" in the app. */
  const COLOURS = {
    green: { name: 'Green', light: '#245c4a', dark: '#6fcbaa' }, orange: { name: 'Orange', light: '#b45309', dark: '#ffb066' },
    blue: { name: 'Blue', light: '#1d4ed8', dark: '#8ab4ff' }, purple: { name: 'Purple', light: '#6d3fb3', dark: '#c4a5ff' },
    teal: { name: 'Teal', light: '#0f6b73', dark: '#6fd3dc' }, pink: { name: 'Pink', light: '#b02a6b', dark: '#ff9ec8' },
    slate: { name: 'Slate grey', light: '#4b5563', dark: '#b7c0cc' }
  };
  const colourOr = (id, fallback) => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(COLOURS, id) ? id : fallback);
  const OPEN = ['offered', 'accepted', 'redo'];
  /* A mandatory task whose deadline has passed: it can no longer just be completed. */
  const expired = (job, t) => !!job && job.mandatory && !!job.due && OPEN.includes(job.status) && new Date(job.due) < new Date(t);
  const blank = () => ({ hiddenRestr: new Set(), purged: new Set(), hiddenHist: new Set(), _ev: '', _n: 0, ownerName: 'Owner', workerName: 'Worker', profile: '', agains: new Map(), skips: new Map(), ownerColour: 'green', workerColour: 'orange', ownerSave: 'file', workerSave: 'copy', items: new Map(), fines: new Map(), bonuses: new Map(), themes: new Map(), rules: new Map(), offers: new Map(), tbonus: new Map(), rdisc: new Map(), saveTypes: new Map(), savings: new Map(), loanSetup: { on: false, kind: 'fixed', value: 0 }, loans: new Map(), holds: new Map(), lockdowns: [], restrs: new Map(), restrList: new Map(), jobs: new Map(), buys: new Map(), workerPin: null, ledger: [], balance: 0, decided: new Set(), refused: [], breaks: [], overdraft: { limit: 0, kind: 'none', value: 0, restrs: [] }, odSpell: null, _clock: '' });
  const post = (s, at, amount, reason) => { s.balance += amount; s.ledger.push({ id: s._n++ ? `${s._ev}:${s._n - 1}` : s._ev, at, amount, reason, balance: s.balance }); };
  const reserve = s => { s.reserved = [...s.buys.values()].filter(b => b.status === 'pending' || b.agreeing).reduce((t, b) => t + b.cost, 0); };

  const det = v => String(v == null ? '' : v).slice(0, 2000);
  const iso = (v, fallback = '') => { const t = Date.parse(v); return Number.isNaN(t) ? fallback : new Date(t).toISOString(); };
  /* A restriction takes no points: it asks the worker to do (or not do) something for a while. It ends at
     `end` (or never, if blank) or when the owner ends it, whichever is first. */
  const restrEnd = r => { const t = [r.end, r.endedAt].filter(Boolean).map(x => +new Date(x)); return t.length ? Math.min(...t) : Infinity; };
  const restrStatus = (r, t = new Date()) => { const at = +new Date(t); return at >= restrEnd(r) ? 'ended' : at < +new Date(r.start) ? 'upcoming' : 'active'; };
  /* A restriction can stop points being earned (`noEarn`) and/or rewards being bought (`noBuy`) while it is active. */
  const restrFlag = (state, flag, t) => [...state.restrs.values()].find(r => r[flag] && restrStatus(r, t) === 'active') || null;
  const earnBlock = (state, t) => restrFlag(state, 'noEarn', t), buyBlock = (state, t) => restrFlag(state, 'noBuy', t);
  function addRestr(s, d, at) {
    if (s.purged.has(str(d.id))) return;   // deleted for good
    const old = s.restrs.get(d.id);
    if (old && old.endedAt && +new Date(old.endedAt) <= +new Date(at)) return; // already ended: cannot be edited back to life
    const start = iso(d.start, at), end = iso(d.end);
    s.restrs.set(d.id, { id: str(d.id), title: str(d.title), details: det(d.details), note: det(d.note), start, end: end && +new Date(end) > +new Date(start) ? end : '', oneOff: !!d.oneOff, replaces: str(d.replaces), noEarn: !!d.noEarn, noBuy: !!d.noBuy, untilJobs: Array.isArray(d.untilJobs) ? [...new Set(d.untilJobs.map(str).filter(Boolean))] : (old ? old.untilJobs : []),
      endedAt: old ? old.endedAt : '', lifted: old ? old.lifted : false, released: old ? old.released : +new Date(start) <= +new Date(at), at });
  }

  /* Optional timers on tasks and rewards. mode 'worker': the worker starts it (a request the owner's phone
     approves by itself). mode 'fixed': it starts at a set time of day, on the day the task is taken or the
     reward is approved (straight away if that time has passed). It cannot be stopped once running. */
  const timing = item => (item && item.minutes > 0 ? { minutes: item.minutes, mode: item.mode, fixedAt: item.fixedAt } : { minutes: 0, mode: 'worker', fixedAt: '' });
  function fixedStart(anchor, hhmm) {
    const d = new Date(anchor), m = /^(\d\d):(\d\d)$/.exec(hhmm || '');
    if (!m) return new Date(anchor).toISOString();
    d.setHours(+m[1], +m[2], 0, 0);
    return (d < new Date(anchor) ? new Date(anchor) : d).toISOString();
  }
  const timerEnd = x => (x.timer ? new Date(+new Date(x.timer.start) + x.minutes * 60000) : null);
  const timerStatus = (x, t = new Date()) => !x.minutes ? 'none' : !x.timer ? 'idle' : +new Date(t) < +new Date(x.timer.start) ? 'scheduled' : +new Date(t) < +timerEnd(x) ? 'running' : 'ended';

  function newJob(s, d, at, status) {
    const item = s.items.get(d.taskId);
    s.jobs.set(d.jobId, { ...timing(item), timer: null, madeAt: at, acceptedAt: status === 'accepted' ? at : '', id: str(d.jobId), taskId: d.taskId ? str(d.taskId) : null, title: item ? item.title : str(d.title), points: Math.max(0, num(d.points)), period: str(d.period), note: str(d.note), due: str(d.due), mandatory: !!d.mandatory, penalty: Math.max(0, num(d.penalty)), sentAt: status === 'submitted' ? str(d.sentAt || at) : '', status, at });
  }

  /* Apply one worker request. preview = not yet approved, so never move points. */
  function request(s, e, preview) {
    const d = e.d, job = s.jobs.get(d.jobId), buy = s.buys.get(d.buyId);
    const set = (x, patch) => Object.assign(x, patch, { at: e.at, waiting: preview });
    const made = (map, id) => { if (preview) map.get(id).waiting = true; };
    switch (e.type) {
      case 'job.accept':
        if (!job) {
          newJob(s, { ...d, due: '', mandatory: false, penalty: 0 }, e.at, 'accepted');
          addBonuses(s, s.jobs.get(d.jobId), bonusIdsOf(d));
        } else if (is(job, 'offered')) { Object.assign(job, { status: 'accepted', acceptedAt: e.at, at: e.at }); addBonuses(s, job, bonusIdsOf(d)); } break;
      case 'job.bonus': if (is(job, 'accepted', 'redo')) addBonuses(s, job, bonusIdsOf(d)); break;
      // savings: the worker opens an account, pays in or takes out. Until the owner's phone has taken the request, it shows as waiting and moves nothing.
      case 'save.open': {
        const t = s.saveTypes.get(str(d.typeId)), id = str(d.accountId);
        if (!t || s.savings.has(id)) break;
        const lock = t.secs > 0 ? new Date(+new Date(e.at) + t.secs * 1000).toISOString() : '';
        s.savings.set(id, { id, typeId: t.id, title: t.title, n: [...s.savings.values()].filter(a => a.typeId === t.id).length + 1, openedAt: e.at, lockUntil: lock, balance: 0, pending: 0, closedAt: '', closedBy: '', history: [], waiting: !!preview });
        saveMove(s, s.savings.get(id), Math.max(0, num(d.amount)), e.at, preview, 'Opened with');
        break;
      }
      // a loan: the worker asks for an amount (the owner approves or declines it), and pays any amount back whenever they like
      case 'loan.request': {
        const id = str(d.loanId); if (s.loans.has(id)) break;
        const amt = Math.max(0, num(d.amount)), t = s.loanSetup;
        if (preview) { s.loans.set(id, { id, amount: amt, balance: 0, pending: amt, waiting: true, kind: t.kind, value: t.value, startedAt: '', paidTo: '', closedAt: '', interest: 0, repaid: 0, history: [] }); break; }
        s.loans.set(id, { id, amount: amt, balance: amt, pending: 0, waiting: false, kind: t.kind, value: t.value, startedAt: e.at, paidTo: e.at, closedAt: '', interest: 0, repaid: 0, history: [{ at: e.at, amount: amt, text: `Borrowed ${amt} pt${amt === 1 ? '' : 's'}` }] });
        post(s, e.at, amt, `Loan: ${amt} pt${amt === 1 ? '' : 's'} borrowed`);
        break;
      }
      case 'loan.repay': {
        const l = s.loans.get(str(d.loanId)), amt = Math.max(0, num(d.amount));
        if (!l || l.closedAt || l.waiting || !amt) break;
        if (preview) { l.pending -= amt; break; }
        const pay = Math.min(amt, l.balance);
        l.balance -= pay; l.repaid += pay; l.history.push({ at: e.at, amount: -pay, text: `Paid back ${pay} pt${pay === 1 ? '' : 's'}` }); l.history = l.history.slice(-60);
        post(s, e.at, -pay, `Loan repayment${l.balance <= 0 ? ': loan cleared' : ''}`);
        if (l.balance <= 0) { l.balance = 0; l.closedAt = e.at; }
        break;
      }
      case 'save.in': { const a = s.savings.get(str(d.accountId)); if (a && !a.closedAt) saveMove(s, a, Math.max(0, num(d.amount)), e.at, preview, 'Paid in'); break; }
      case 'save.out': { const a = s.savings.get(str(d.accountId)); if (a && !a.closedAt) saveMove(s, a, -Math.max(0, num(d.amount)), e.at, preview, 'Taken out'); break; }   // the worker adds bonus options to a task they were given
      case 'job.log': if (!job) { newJob(s, { ...d, due: '', mandatory: false, penalty: 0, sentAt: e.sent || e.at }, e.at, 'submitted'); made(s.jobs, d.jobId); } break;
      case 'job.decline': if (is(job, 'offered') && !job.mandatory) Object.assign(job, { status: 'declined', at: e.at }); break;
      case 'job.progress':
        // a note on the way: how far along, and a comment. It changes nothing else.
        if (is(job, 'accepted', 'redo')) {
          const pct = Math.max(0, Math.min(100, Math.round(num(d.pct)))), note = str(d.note).slice(0, 1000);
          job.progress = pct; job.updates = [...(job.updates || []), { at: e.at, pct, note }].slice(-50);
        } break;
      case 'job.drop': if (is(job, 'accepted', 'redo') && !job.mandatory) set(job, { status: 'dropped' }); break;
      case 'rule.break': {
        // the worker owns up to breaking a rule. It changes no points by itself: the owner chooses what, if anything, applies.
        const rule = s.rules.get(d.ruleId);
        if (rule && !rule.deleted && !s.breaks.some(b => b.id === str(d.breakId))) s.breaks.push({ id: str(d.breakId), ruleId: str(d.ruleId), title: rule.title, details: det(d.details), at: iso(e.sent || e.at, e.at), waiting: !!preview });
        break;
      }
      case 'job.submit': if (is(job, 'accepted', 'redo')) set(job, { status: 'submitted', note: str(d.note), sentAt: e.sent || e.at }); break;
      case 'job.extend':
        if (job && OPEN.includes(job.status)) set(job, preview ? { extension: str(d.due) } : { due: str(d.due), fined: undefined }); break;
      case 'job.fail': if (job && OPEN.includes(job.status)) set(job, { status: 'failed', note: str(d.note) }); break;
      case 'buy.request':
        if (!buy) { s.buys.set(d.buyId, { ...timing(s.items.get(d.rewardId)), timer: null, approvedAt: '', id: str(d.buyId), rewardId: d.rewardId ? str(d.rewardId) : null, title: str(d.title), cost: Math.max(0, num(d.cost)), status: 'pending', at: e.at }); made(s.buys, d.buyId); const nb = s.buys.get(d.buyId), it0 = s.items.get(d.rewardId), ids0 = discountIdsOf(d); nb.base = nb.cost; nb.discounts = []; if (it0 && ids0.length) { const r0 = discountCost(s, it0, ids0, day(new Date(e.at))); Object.assign(nb, { base: r0.base, cost: r0.cost, discounts: r0.list }); } } break;
      case 'buy.cancel': if (is(buy, 'pending', 'countered')) set(buy, { status: 'cancelled' }); break;
      case 'item.start': {
        const x = job || buy;
        if (x && x.minutes > 0 && x.mode === 'worker' && !x.timer && (job ? is(job, 'accepted', 'redo') : is(buy, 'approved', 'delivered'))) x.timer = { start: iso(e.sent || e.at, e.at) };
        break;
      }
      case 'restr.lift': {
        const r = s.restrs.get(d.restrId);
        if (!r || restrStatus(r, e.at) !== 'active') break;
        if (preview) { r.lift = { points: Math.max(0, num(d.points)), alt: str(d.alt), altEnd: iso(d.altEnd) }; r.waiting = true; break; }
        r.endedAt = iso(e.at); r.lifted = true; r.denied = null;
        if (num(d.points) > 0) post(s, e.at, -Math.max(0, num(d.points)), `Restriction lifted early: ${r.title}`);
        else if (d.alt) addRestr(s, { id: d.liftId, title: d.alt, details: `Offered in place of: ${r.title}`, start: e.at, end: d.altEnd, oneOff: true, replaces: r.id }, e.at);
        break;
      }
      case 'buy.agree':
        if (is(buy, 'countered')) {
          if (preview) set(buy, { agreeing: true });
          else { set(buy, { status: 'approved', approvedAt: e.at }); post(s, e.at, -buy.cost, boughtText(buy)); useDiscount(s, buy, e.at); }
        } break;
    }
  }

  /* Can the owner approve this request as things stand? */
  function can(s, e, now = new Date()) {
    const d = e.d, job = s.jobs.get(d.jobId), buy = s.buys.get(d.buyId);
    const item = s.items.get(d.taskId), free = !item || taskFree(s, item, e.at);
    switch (e.type) {
      case 'job.accept': { const ids = bonusIdsOf(d), it = job ? s.items.get(job.taskId) : item; return (job ? job.status === 'offered' : !!item && !item.archived && free) && (!ids.length || (!!it && bonusOk(s, it, ids, e.at, job))); }
      case 'loan.request': { const amt = +d.amount; return !!s.loanSetup.on && !!str(d.loanId) && !s.loans.has(str(d.loanId)) && !activeLoan(s) && Number.isInteger(amt) && amt >= 1 && amt <= 1000000; }
      case 'loan.repay': { const l = s.loans.get(str(d.loanId)), amt = +d.amount; return !!l && !l.closedAt && !l.waiting && Number.isInteger(amt) && amt >= 1 && amt <= l.balance && amt <= s.balance; }
      case 'save.open': { const t = s.saveTypes.get(str(d.typeId)), amt = +d.amount; return !!t && t.on && !t.deleted && !s.savings.has(str(d.accountId)) && !!str(d.accountId) && Number.isInteger(amt) && amt >= Math.max(1, t.min) && amt <= s.balance && (!(t.max > 0) || amt <= t.max); }
      case 'save.in': { const a = s.savings.get(str(d.accountId)), t = a && s.saveTypes.get(a.typeId), amt = +d.amount; return !!a && !a.closedAt && !(a.lockUntil && new Date(a.lockUntil) <= new Date(e.at)) && !!t && t.on && !t.deleted && Number.isInteger(amt) && amt >= 1 && amt <= s.balance && (!(t.max > 0) || a.balance + amt <= t.max); }
      case 'save.out': { const a = s.savings.get(str(d.accountId)), t = a && s.saveTypes.get(a.typeId), amt = +d.amount; return !!a && !a.closedAt && !a.lockUntil && Number.isInteger(amt) && amt >= 1 && amt <= a.balance && (amt === a.balance || a.balance - amt >= ((t && t.min) || 0)); }
      case 'job.bonus': { const ids = bonusIdsOf(d), it = job && s.items.get(job.taskId); return is(job, 'accepted', 'redo') && !!it && ids.length > 0 && bonusOk(s, it, ids, e.at, job); }
      case 'job.log': return !job && (free || (!!item && item.repeat === 'adhoc'));
      case 'job.decline': return is(job, 'offered') && !job.mandatory;
      case 'job.drop': return is(job, 'accepted', 'redo') && !job.mandatory;
      case 'job.progress': return is(job, 'accepted', 'redo');
      case 'rule.break': { const rule = s.rules.get(d.ruleId); return !!rule && !rule.deleted && !!str(d.details).trim(); }
      case 'job.submit': return is(job, 'accepted', 'redo') && !expired(job, e.at);
      case 'job.extend': return expired(job, e.at) && new Date(d.due) > new Date(e.at);
      case 'job.fail': return expired(job, e.at);
      case 'buy.request': { const r = s.items.get(d.rewardId); return !buy && !locked(s, e.at) && !buyBlock(s, e.at) && (!d.rewardId || (!!r && !r.archived && rewardFree(s, r) && !held(s, d.rewardId, e.at))) && discountsOk(s, r, d, e.at); }
      case 'buy.cancel': return is(buy, 'pending', 'countered');
      case 'buy.agree': return is(buy, 'countered') && !locked(s, e.at) && !buyBlock(s, e.at);
      case 'item.suggest': return true;
      case 'item.start': {
        const x = job || buy;
        return !!x && x.minutes > 0 && x.mode === 'worker' && !x.timer && (job ? is(job, 'accepted', 'redo') : is(buy, 'approved', 'delivered'));
      }
      case 'restr.lift': {
        // Exactly one offer: points the worker can afford, or a restriction of their own with an end time still to come.
        const r = s.restrs.get(d.restrId), pointsOffer = num(d.points) > 0, altOffer = !!str(d.alt).trim();
        if (!r || restrStatus(r, now) !== 'active' || pointsOffer === altOffer) return false;
        return pointsOffer ? num(d.points) <= s.balance - (s.reserved || 0) : !!iso(d.altEnd) && new Date(d.altEnd) > new Date(now) && !!d.liftId;
      }
    }
    return false;
  }

  /* Flag missed deadlines for the owner. Nothing is deducted here: points only
     move when the owner confirms (job.penalty). "In time" = marked done by the
     deadline and not rejected or sent back. */
  function finalise(s, waiting, now) {
    accrue(s, now); odCheck(s, new Date(now).toISOString(), 'now');
    for (const x of [...s.jobs.values(), ...s.buys.values()]) {
      const anchor = x.acceptedAt || x.approvedAt;
      if (x.minutes > 0 && x.mode === 'fixed' && !x.timer && anchor) x.timer = { start: fixedStart(anchor, x.fixedAt) };
    }
    for (const j of s.jobs.values()) {
      j.penaltyDue = false;
      if (!j.mandatory || !j.penalty || !j.due || j.fined !== undefined || j.status === 'withdrawn') continue;
      const due = new Date(j.due);
      if (!(due < now)) continue;
      j.penaltyDue = !((['submitted', 'done'].includes(j.status) && new Date(j.sentAt) <= due) ||
        waiting.some(r => r.type === 'job.submit' && r.d.jobId === j.id && new Date(r.at) <= due));
    }
    reserve(s);
    return s;
  }

  /* Overdraft. The owner lets the balance go below zero, down to -limit, for purchases. While it is below zero:
     a charge comes off at 8am each day (a fixed number, or a percentage of the amount below zero, rounded up),
     and the owner's chosen restrictions are active. They end by themselves once the balance is 0 or more.
     Both are worked out from the events and the clock, the same way on every phone, so nothing has to be sent for them. */
  function odCharge(od, balance) {
    if (!od || balance >= 0 || !(od.value > 0) || od.kind === 'none') return null;
    if (od.kind === 'fixed') return { amount: od.value, text: `${od.value} pt${od.value === 1 ? '' : 's'} a day` };
    const raw = -balance * od.value / 100, amount = Math.max(1, Math.ceil(raw - 1e-9));
    return { amount, text: `${od.value}% of ${-balance} pts = ${+raw.toFixed(2)}${amount !== raw ? `, rounded up to ${amount} pt${amount === 1 ? '' : 's'}` : ' pts'}` };
  }
  const next8 = t => { const d = new Date(t), x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 8); return x > d ? x : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 8); };
  function accrue(s, upTo) {
    const end = new Date(upTo);
    if (!s._clock) { s._clock = end.toISOString(); return; }
    if (!(end > new Date(s._clock))) return;
    if (!odCharge(s.overdraft, s.balance)) { s._clock = end.toISOString(); return; }   // nothing to charge: the balance cannot change between events
    for (let t = next8(s._clock), k = 0; t <= end && k < 1000; t = next8(t), k++) {
      const c = odCharge(s.overdraft, s.balance);
      if (!c) continue;
      s.balance -= c.amount;
      s.ledger.push({ id: 'od:' + day(t), at: t.toISOString(), amount: -c.amount, reason: `Overdraft charge: ${c.text}`, balance: s.balance });
      odCheck(s, t.toISOString(), 'c' + day(t));
    }
    s._clock = end.toISOString();
  }
  /* Savings. Interest is paid into the account at 8am each day from its type's settings at that moment:
     a fixed number of points, or a percentage of the balance rounded to the nearest whole point (halves up). */
  function saveInterest(t, balance) {
    if (!t || !(t.value > 0) || !(balance > 0)) return null;
    if (t.kind === 'fixed') return { amount: t.value, text: `${t.value} pt${t.value === 1 ? '' : 's'} a day` };
    const raw = balance * t.value / 100, amount = Math.round(raw + 1e-9);
    return { amount, text: `${t.value}% of ${balance} pts = ${+raw.toFixed(2)}${amount !== raw ? `, rounded to ${amount} pt${amount === 1 ? '' : 's'}` : (amount === 1 ? ' pt' : ' pts')}` };
  }
  /* What the owner's phone has still to record for each open account, up to now: interest for each 8am since the last
     recorded one (from the type's settings now: the owner's phone records everything due before any change it makes),
     and the return of everything once the minimum time is over. The worker's phone never works this out for itself. */
  function savingsDue(s, now) {
    const out = [], end = new Date(now);
    for (const a of s.savings.values()) {
      if (a.closedAt || a.waiting) continue;
      const t = s.saveTypes.get(a.typeId); let bal = a.balance, total = 0, days = 0, last = '', parts = [];
      let release = a.lockUntil && new Date(a.lockUntil) <= end ? new Date(a.lockUntil) : null;
      for (let at = next8(a.paidTo || a.openedAt), k = 0; at <= end && k < 2000; at = next8(at), k++) {
        if (release && release <= at) break;
        const i = saveInterest(t, bal), amt = i ? i.amount : 0;
        bal += amt; total += amt; days++; last = at.toISOString(); if (parts.length < 31) parts.push(amt);
      }
      if (days) out.push({ accountId: a.id, kind: 'interest', amount: total, upTo: last, days, text: `Interest for ${days} day${days === 1 ? '' : 's'} to ${last.slice(0, 10)}: ${t && t.kind === 'percent' ? t.value + '% of the balance' : saveRate0(t)}${days > 1 ? ` (${parts.join(' + ')}${days > parts.length ? ' + \u2026' : ''})` : ''} = ${total} pt${total === 1 ? '' : 's'}` });
      if (release) out.push({ accountId: a.id, kind: 'release', amount: bal, upTo: release.toISOString(), text: 'Minimum time over: everything returned' });
    }
    return out;
  }
  const activeLoan = s => [...s.loans.values()].find(l => !l.closedAt && !l.waiting) || null;
  /* Loan interest is a charge, so a percentage is rounded up to a whole point, and is at least 1 while anything is owed (as with the overdraft). */
  function loanInterest(l, balance) {
    if (!l || !(l.value > 0) || !(balance > 0)) return null;
    if (l.kind === 'fixed') return { amount: l.value, text: `${l.value} pt${l.value === 1 ? '' : 's'} a day` };
    const raw = balance * l.value / 100, amount = Math.max(1, Math.ceil(raw - 1e-9));
    return { amount, text: `${l.value}% of ${balance} pts = ${+raw.toFixed(2)}${amount !== raw ? `, rounded up to ${amount} pt${amount === 1 ? '' : 's'}` : (amount === 1 ? ' pt' : ' pts')}` };
  }
  /* What the owner's phone has still to record on the open loan: interest for each 8am since the last record (from the loan's own terms). */
  function loansDue(s, now) {
    const l = activeLoan(s), end = new Date(now); if (!l) return [];
    let bal = l.balance, total = 0, days = 0, last = ''; const parts = [];
    for (let at = next8(l.paidTo || l.startedAt), k = 0; at <= end && k < 2000; at = next8(at), k++) { const i = loanInterest(l, bal), amt = i ? i.amount : 0; bal += amt; total += amt; days++; last = at.toISOString(); if (parts.length < 31) parts.push(amt); }
    return days ? [{ loanId: l.id, amount: total, upTo: last, days, text: `Interest for ${days} day${days === 1 ? '' : 's'} to ${last.slice(0, 10)}: ${l.kind === 'percent' ? l.value + '% of what is owed' : l.value + ' pts a day'}${days > 1 ? ` (${parts.join(' + ')}${days > parts.length ? ' + \u2026' : ''})` : ''} = ${total} pt${total === 1 ? '' : 's'}` }] : [];
  }
  const saveRate0 = t => (!t || !(t.value > 0) ? 'no interest' : `${t.value} pt${t.value === 1 ? '' : 's'} a day`);
  const saveLocked = (a, t) => !!a.lockUntil && new Date(t) < new Date(a.lockUntil);
  function saveMove(s, a, amount, at, preview, word) {
    if (!amount) return;
    if (preview) { a.pending += amount; return; }   // waiting for the owner's phone: shown, not moved
    a.balance += amount; a.history.push({ at, amount, text: `${word} ${Math.abs(amount)} pt${Math.abs(amount) === 1 ? '' : 's'}` }); a.history = a.history.slice(-60);
    post(s, at, -amount, amount > 0 ? `Saved in ${a.title}` : `Taken out of ${a.title}`);
    if (a.balance <= 0) { a.balance = 0; a.closedAt = at; a.closedBy = 'emptied'; }
  }
  /* The account closes and everything in it goes back to the main balance: at the end of its minimum time, or when the owner closes it. */
  function saveRelease(s, a, at, why) {
    const amt = a.balance; a.closedAt = at; a.closedBy = why; a.balance = 0;
    if (amt > 0) { s.balance += amt; s.ledger.push({ id: 'sv:' + a.id, at, amount: amt, reason: why === 'owner' ? `Savings returned: ${a.title} was closed` : `Savings returned: ${a.title} reached its date`, balance: s.balance }); a.history.push({ at, amount: -amt, text: 'Returned to the main balance' }); }
    odCheck(s, at, 's' + a.id);
  }
  function odRestr(s, x, id, at) {
    if (s.purged.has(id)) return;
    s.restrs.set(id, { id, title: x.title, details: x.details, note: '', start: at, end: '', oneOff: false, replaces: '', noEarn: x.noEarn, noBuy: x.noBuy, untilJobs: [], endedAt: '', lifted: false, released: true, at, overdraft: true });
    s.odSpell.ids.push(id);
  }
  /* The owner changed the overdraft restrictions while the balance is below zero: the change applies straight away.
     Ones still wanted carry on; ones taken off end; new ones start. */
  function odChange(s, at, key) {
    if (!s.odSpell) return;
    const want = s.overdraft.restrs, live = s.odSpell.ids.map(id => s.restrs.get(id)).filter(r => r && !r.endedAt);
    s.odSpell.ids = [];
    for (const r of live) if (want.some(x => x.title === r.title)) s.odSpell.ids.push(r.id); else { r.endedAt = at; r.odEnded = true; }
    want.forEach((x, k) => { if (!live.some(r => r.title === x.title && !r.endedAt)) odRestr(s, x, `od:${key}:${k}`, at); });
  }
  function odCheck(s, at, key) {
    if (s.balance < 0 && !s.odSpell) {
      s.odSpell = { from: at, ids: [] };
      s.overdraft.restrs.forEach((x, k) => odRestr(s, x, `od:${key}:${k}`, at));
    } else if (s.balance >= 0 && s.odSpell) {
      for (const id of s.odSpell.ids) { const r = s.restrs.get(id); if (r && !r.endedAt) { r.endedAt = at; r.odEnded = true; } }
      s.odSpell = null;
    }
  }

  /* The record is built from the owner's events only. */
  function replay(events) {
    const s = blank();
    for (const e of events) {
      accrue(s, e.at);
      s._ev = String(e.id); s._n = 0;
      const d = e.d, job = s.jobs.get(d.jobId), buy = s.buys.get(d.buyId);
      const set = (x, patch) => Object.assign(x, patch, { at: e.at });
      switch (e.type) {
        case 'setup': s.ownerName = label(d.ownerName) || 'Owner'; s.workerName = label(d.workerName) || 'Worker'; s.ownerColour = colourOr(d.ownerColour, 'green'); s.workerColour = colourOr(d.workerColour, 'orange'); s.ownerSave = d.ownerSave === 'copy' ? 'copy' : 'file'; s.workerSave = d.workerSave === 'file' ? 'file' : 'copy'; if (d.profile !== undefined) s.profile = label(d.profile).trim().replace(/\s+/g, ' ').slice(0, 40); break;
        case 'restr.hide': s.hiddenRestr.add(str(d.id)); break;      // only tidies the owner's history list
        case 'restr.show': s.hiddenRestr.delete(str(d.id)); break;
        case 'restr.purge': {                                         // an ended restriction is deleted for good; the points it moved stay
          const r = s.restrs.get(d.id);
          if (r && restrStatus(r, e.at) === 'ended') { s.restrs.delete(d.id); s.purged.add(str(d.id)); s.hiddenRestr.delete(str(d.id)); }
          break;
        }
        // savings account types (owner) and the owner's controls over an account
        case 'save.type': {
          const kind = d.kind === 'percent' ? 'percent' : 'fixed', v = Math.max(0, Math.round(+d.value * 100) / 100 || 0), old = s.saveTypes.get(str(d.id));
          s.saveTypes.set(str(d.id), { id: str(d.id), title: str(d.title).slice(0, 80), details: det(d.details), kind, value: kind === 'percent' ? Math.min(100, v) : Math.round(v), min: Math.max(0, num(d.min)), max: Math.max(0, num(d.max)), secs: Math.max(0, num(d.secs)), on: d.on !== false, deleted: false, created: old ? old.created : e.at });
          break;
        }
        case 'save.typedel': { const t = s.saveTypes.get(str(d.id)); if (t) { t.deleted = true; t.on = false; } break; }
        case 'loan.setup': { const kind = d.kind === 'percent' ? 'percent' : 'fixed', v = Math.max(0, Math.round(+d.value * 100) / 100 || 0); s.loanSetup = { on: !!d.on, kind, value: kind === 'percent' ? Math.min(100, v) : Math.round(v) }; break; }   // new loans only: one already taken keeps its own terms
        case 'loan.pay': {   // interest recorded by the owner's phone: it is added to what is owed
          const l = s.loans.get(str(d.loanId));
          if (!l || l.closedAt || l.waiting) break;
          const amt = Math.max(0, num(d.amount)); l.balance += amt; l.interest += amt; l.paidTo = iso(d.upTo, l.paidTo);
          if (amt) { l.history.push({ at: e.at, amount: amt, text: str(d.text) }); l.history = l.history.slice(-60); }
          l.lastInterest = { at: e.at, amount: amt, upTo: l.paidTo };
          break;
        }
        case 'save.pay': {   // recorded by the owner's phone: interest into the account, or the return of everything at the end of its minimum time
          const a = s.savings.get(str(d.accountId));
          if (!a || a.closedAt) break;
          if (d.kind === 'interest') { const amt = Math.max(0, num(d.amount)); a.balance += amt; a.earned = (a.earned || 0) + amt; a.paidTo = iso(d.upTo, a.paidTo || ''); if (amt) { a.history.push({ at: e.at, amount: amt, text: str(d.text) }); a.history = a.history.slice(-60); } a.lastInterest = { at: e.at, amount: amt, upTo: a.paidTo }; }
          else if (d.kind === 'release') saveRelease(s, a, e.at, 'due');
          break;
        }
        case 'save.close': { const a = s.savings.get(str(d.accountId)); if (a && !a.closedAt) saveRelease(s, a, e.at, 'owner'); break; }
        case 'save.until': { const a = s.savings.get(str(d.accountId)); if (a && !a.closedAt) a.lockUntil = iso(d.until, ''); break; }   // a date already past is returned by the next save.pay
        case 'overdraft.set': {
          const kind = ['percent', 'fixed'].includes(d.kind) ? d.kind : 'none', v = Math.max(0, Math.floor(num(d.value)));
          s.overdraft = { limit: Math.max(0, Math.floor(num(d.limit))), kind, value: kind === 'percent' ? Math.min(100, v) : kind === 'fixed' ? v : 0,
            restrs: (Array.isArray(d.restrs) ? d.restrs : []).slice(0, 20).map(x => ({ tplId: str(x.tplId), title: str(x.title), details: det(x.details), noEarn: !!x.noEarn, noBuy: !!x.noBuy })).filter(x => x.title) };
          odChange(s, e.at, String(e.id));
          break;
        }
        case 'hist.hide': s.hiddenHist.add(str(d.id)); break;    // only hides the line from the owner's list: points are untouched
        case 'hist.show': s.hiddenHist.delete(str(d.id)); break;
        case 'workerpin.set': s.workerPin = d.hash && d.salt ? { salt: str(d.salt), hash: str(d.hash) } : null; break;
        case 'bonus.save': s.bonuses.set(d.id, { id: str(d.id), title: str(d.title), points: Math.max(0, num(d.points)), deleted: !!d.deleted }); break;
        case 'fine.save': { const ids = [...new Set((Array.isArray(d.restrIds) ? d.restrIds : [d.restrId]).map(str).filter(Boolean))]; s.fines.set(d.id, { id: str(d.id), title: str(d.title), group: str(d.group), points: Math.max(0, num(d.points)), restrId: ids[0] || '', restrIds: ids, taskIds: [...new Set((Array.isArray(d.taskIds) ? d.taskIds : []).map(str).filter(Boolean))], deleted: !!d.deleted }); break; }
        case 'restr.save': s.restrList.set(d.id, { id: str(d.id), title: str(d.title), details: det(d.details), group: str(d.group), secs: secsOf(d, 'secs', 'hours', 3600), noEarn: !!d.noEarn, noBuy: !!d.noBuy, deleted: !!d.deleted }); break;
        case 'restr.set': addRestr(s, d, e.at); break;
        case 'restr.go': { const r = s.restrs.get(d.id); if (r) r.released = true; break; }
        case 'restr.end': { const r = s.restrs.get(d.id); if (r && !r.endedAt) r.endedAt = e.at; break; }
        case 'item.save':
          const secs = d.secs != null ? secsOf(d, 'secs') : Math.max(0, Math.min(10080, num(d.minutes))) * 60;
          const prevItem = s.items.get(d.id);
          s.items.set(d.id, { created: prevItem ? prevItem.created : e.at, id: str(d.id), kind: d.kind === 'reward' ? 'reward' : 'task', title: str(d.title), group: str(d.group), details: str(d.details), points: Math.max(0, num(d.points)), repeat: str(d.repeat), times: Math.max(1, Math.min(99, Math.floor(num(d.times)) || 1)), secs, minutes: secs / 60, mode: d.mode === 'fixed' ? 'fixed' : 'worker', fixedAt: /^\d\d:\d\d$/.test(d.fixedAt || '') ? d.fixedAt : '', archived: !!d.archived }); break;
        case 'item.skip': case 'item.unskip': {   // the owner marks this period's turn of a repeating task as not needed, or needed after all. The next period starts afresh.
          const it = s.items.get(d.itemId); if (!it || !REPEATING.includes(it.repeat)) break;
          const key = periodKey(it.repeat, e.at), set = s.skips.get(it.id) || new Set();
          if (e.type === 'item.skip') set.add(key); else set.delete(key);
          s.skips.set(it.id, set); break;
        }
        case 'item.again': {   // the owner wants this repeating task done again in the same period; the earlier approval no longer counts
          const it = s.items.get(d.taskId); if (!it || !REPEATING.includes(it.repeat)) break;
          const key = periodKey(it.repeat, e.at); let hit = false;
          const here = [...s.jobs.values()].filter(j => j.taskId === it.id && j.status === 'done' && !j.voided && j.period === key);
          // wanted once: the one approval stops counting. Wanted several times: only the latest one does, so the count drops by one.
          for (const j of needs(it) > 1 ? here.sort((a, b) => (a.at > b.at) - (a.at < b.at)).slice(-1) : here) { j.voided = true; hit = true; }
          if (hit) { s.agains.set(it.id, { at: e.at, comment: det(d.comment) }); const sk = s.skips.get(it.id); if (sk) sk.delete(key); }
          break;
        }
        case 'theme.save': s.themes.set(d.id, { id: str(d.id), title: str(d.title), deleted: !!d.deleted }); break;
        case 'rule.save': { const ids = k => [...new Set((Array.isArray(d[k]) ? d[k] : k === 'fineIds' && d.fineId ? [d.fineId] : []).map(str).filter(Boolean))].slice(0, 100); const fineIds = ids('fineIds'); s.rules.set(d.id, { id: str(d.id), fineId: fineIds[0] || '', fineIds, restrIds: ids('restrIds'), taskIds: ids('taskIds'), warn: Math.max(0, num(d.warn)), warnR: !!d.warnR, themeId: str(d.themeId), title: str(d.title), text: String(d.text == null ? '' : d.text).slice(0, 5000), deleted: !!d.deleted, at: e.at }); break; }
        case 'offer.set': s.offers.set(d.itemId, { points: Math.max(0, num(d.points)), from: str(d.from), to: str(d.to), max: Math.max(0, Math.floor(num(d.max))), used: 0 }); break;
        case 'offer.clear': s.offers.delete(d.itemId); break;
        // extra points on a task, with conditions: several per task, each with its own window, limit and switch
        case 'tbonus.set': { const old = s.tbonus.get(str(d.id)); s.tbonus.set(str(d.id), { id: str(d.id), itemId: str(d.itemId), title: str(d.title).slice(0, 120), note: str(d.note).slice(0, 1000), points: Math.max(0, num(d.points)), from: str(d.from), to: str(d.to), max: Math.max(0, Math.floor(num(d.max))), on: d.on !== false, used: old ? old.used : 0, deleted: false }); break; }
        case 'rdisc.set': { const old = s.rdisc.get(str(d.id)), pct = d.kind === 'percent'; s.rdisc.set(str(d.id), { id: str(d.id), itemId: str(d.itemId), title: str(d.title).slice(0, 120), note: str(d.note).slice(0, 1000), kind: pct ? 'percent' : 'points', value: pct ? Math.max(1, Math.min(100, Math.round(num(d.value)))) : Math.max(0, Math.round(num(d.value))), from: str(d.from), to: str(d.to), max: Math.max(0, Math.floor(num(d.max))), on: d.on !== false, used: old ? old.used : 0, deleted: false }); break; }
        case 'rdisc.del': { const o = s.rdisc.get(str(d.id)); if (o) o.deleted = true; break; }
        case 'rdisc.reset': { const o = s.rdisc.get(str(d.id)); if (o) o.used = Math.max(0, Math.floor(num(d.used))); break; }
        case 'tbonus.del': { const o = s.tbonus.get(str(d.id)); if (o) o.deleted = true; break; }
        case 'tbonus.reset': { const o = s.tbonus.get(str(d.id)); if (o) o.used = Math.max(0, Math.floor(num(d.used))); break; }
        case 'reward.hold': s.holds.set(d.itemId, { from: e.at, until: str(d.until) }); break;
        case 'reward.release': s.holds.delete(d.itemId); break;
        case 'penalty.mode': {
          // periods are kept, so a request made during one stays refused after it ends
          const on = locked(s, e.at);
          const linked = Array.isArray(d.jobs) ? d.jobs.map(str).filter(Boolean) : [];
          if (!d.until) { if (on) on.until = e.at; }
          else if (on) { on.until = str(d.until); on.jobs = [...new Set([...(on.jobs || []), ...linked])]; }
          else s.lockdowns.push({ from: e.at, until: str(d.until), jobs: linked });
          break;
        }
        case 'decide':
          if (s.decided.has(d.reqId)) break;
          s.decided.add(d.reqId);
          if (d.ok && d.req && REQUESTS.includes(d.req.type)) request(s, { type: d.req.type, d: d.req.d, at: e.at, sent: d.req.at }, false);
          else if (!d.ok) {
            s.refused.push({ what: str(d.what), reason: str(d.reason), at: e.at, restrId: d.lift ? str(d.lift.restrId) : '' });
            const r = d.lift && s.restrs.get(d.lift.restrId);
            if (r) r.denied = { at: e.at, reason: str(d.reason) };
          }
          break;
        case 'timer.begin': {   // the owner starts it on demand, whatever the mode; a fixed one that has already started is left alone
          const x = job || buy, anchor = x && (x.acceptedAt || x.approvedAt);
          if (x && x.minutes > 0 && !x.timer && (job ? is(job, 'accepted', 'redo') : is(buy, 'approved', 'delivered')) && !(x.mode === 'fixed' && anchor && +new Date(fixedStart(anchor, x.fixedAt)) <= +new Date(e.at))) x.timer = { start: iso(e.at, e.at) };
          break;
        }
        case 'job.offer':
          if (!job) {
            newJob(s, d, e.at, d.mandatory ? 'accepted' : 'offered');
            if (s.jobs.has(d.replaces)) s.jobs.get(d.replaces).resent = true;
          } break;
        case 'job.terms':
          if (is(job, 'offered', 'accepted', 'redo')) set(job, { fined: str(d.due) === job.due ? job.fined : undefined, due: str(d.due), mandatory: !!d.mandatory, penalty: Math.max(0, num(d.penalty)), status: d.mandatory && job.status === 'offered' ? 'accepted' : job.status });
          break;
        case 'job.penalty':
          if (job && job.fined === undefined) {
            job.fined = Math.max(0, num(d.amount));
            if (job.fined) post(s, e.at, -job.fined, `Missed deadline: ${job.title}`);
          }
          if (d.close && job && OPEN.includes(job.status)) set(job, { status: 'failed' });
          break;
        case 'job.withdraw': if (is(job, 'offered', 'accepted', 'redo')) set(job, { status: 'withdrawn' }); break;
        case 'job.redo': if (is(job, 'submitted')) set(job, { status: 'redo', feedback: str(d.feedback) }); break;
        case 'job.reject': if (is(job, 'submitted')) set(job, { status: 'rejected', feedback: str(d.feedback) }); break;
        case 'job.grade':
          if (is(job, 'submitted')) {
            const at0 = job.sentAt || job.at || e.at, stop = earnBlock(s, at0) || (locked(s, at0) ? { title: 'Penalty mode' } : null), award = stop ? 0 : Math.max(0, num(d.award));   // work done while a no-points restriction was active earns nothing
            set(job, { status: 'done', accuracy: num(d.accuracy), completeness: num(d.completeness), award, feedback: str(d.feedback), noPoints: stop ? stop.title : '' });
            post(s, e.at, award, `${job.title} (accuracy ${job.accuracy}%, completeness ${job.completeness}%)${stop ? ` \u2013 no points: ${stop.title}` : ''}`);
            useBonus(s, job);
            // each bonus taken is ranked on its own: the owner says how much of its conditions were met (0 to 100%), and that share of its points is added on its own line
            const results = {};
            for (const b of job.bonuses || []) {
              const raw = d.bonusPct && typeof d.bonusPct === 'object' ? d.bonusPct[b.id] : (d.bonusMet === true ? 100 : 0);
              const pct = Math.max(0, Math.min(100, Math.round(num(raw)))), extra = stop ? 0 : Math.round(b.points * pct / 100), o = s.tbonus.get(b.id);
              results[b.id] = { pct, award: extra };
              if (extra) post(s, e.at, extra, `Bonus: ${b.title}${pct < 100 ? ` (${pct}% of ${b.points} pts)` : ''} (${job.title})`);
              if (o && pct > 0) o.used++;
            }
            if (job.bonuses && job.bonuses.length) set(job, { bonusResults: results, bonusMet: Object.values(results).some(r => r.pct > 0) });
            // a restriction given along with tasks ends when the owner has confirmed every one of them as done
            for (const r of s.restrs.values()) if (r.untilJobs && r.untilJobs.includes(job.id) && !r.endedAt && r.untilJobs.every(id => { const j = s.jobs.get(id); return j && j.status === 'done'; })) { r.endedAt = e.at; r.taskDone = true; }
          } break;
        case 'buy.decline': if (is(buy, 'pending')) set(buy, { status: 'declined', reason: str(d.reason) }); break;
        case 'buy.counter': if (is(buy, 'pending')) set(buy, { status: 'countered', cost: Math.max(0, num(d.cost)), base: Math.max(0, num(d.cost)), discounts: [], reason: str(d.reason) }); break;
        case 'buy.approve': if (is(buy, 'pending')) { set(buy, { status: 'approved', approvedAt: e.at }); post(s, e.at, -buy.cost, boughtText(buy)); useDiscount(s, buy, e.at); } break;
        case 'buy.fulfil': if (is(buy, 'approved')) set(buy, { status: 'delivered' }); break;
        case 'adjust': if (num(d.amount)) post(s, e.at, num(d.amount), str(d.reason)); break;
      }
      odCheck(s, e.at, String(e.id));
    }
    return s;
  }
  /* waiting = requests received but not yet decided. */
  const build = (events, waiting = [], now = new Date()) => finalise(replay(events), waiting, now);
  /* Worker's screen: the owner's record plus their own unapproved requests. */
  function preview(events, requests, now = new Date()) {
    const s = replay(events);
    for (const r of requests) if (!s.decided.has(r.id)) request(s, r, true);
    return finalise(s, [], now);
  }

  /* Discount options on a reward: each takes points (or a percentage of the price) off, the worker ticks any number when asking to buy,
     and they add together (never below 0). The owner's phone works the cost out from the ticked ids, so a worker phone cannot name its own price.
     One asked for and not yet decided is held against its limit; it counts as used once the purchase is approved. */
  const rdHeld = (state, o) => [...state.buys.values()].filter(b => ['pending', 'countered'].includes(b.status) && (b.discounts || []).some(x => x.id === o.id)).length;
  const rdLeft = (state, o) => (o.max > 0 ? Math.max(0, o.max - o.used - rdHeld(state, o)) : null);
  const rdOpen = (state, o, today) => !!o && !o.deleted && o.on && (!o.from || o.from <= today) && (!o.to || today <= o.to) && rdLeft(state, o) !== 0;
  const rdOff = (o, base) => (o.kind === 'percent' ? Math.round(base * o.value / 100) : Math.round(o.value));
  const discountIdsOf = d => [...new Set((Array.isArray(d.discountIds) ? d.discountIds : []).map(str).filter(Boolean))];
  const discountAll = (state, itemId) => [...state.rdisc.values()].filter(o => o.itemId === itemId && !o.deleted);
  const discountsFor = (state, item, today) => discountAll(state, item.id).filter(o => rdOpen(state, o, today));
  function discountCost(state, item, ids, today) {
    const base = price(state, item, today).points, list = [];
    let left = base;
    for (const id of ids) {
      const o = state.rdisc.get(id);
      if (!o || o.itemId !== item.id || !rdOpen(state, o, today) || list.some(x => x.id === id)) continue;
      const off = Math.min(rdOff(o, base), left);
      left -= off; list.push({ id: o.id, title: o.title, off });
    }
    return { base, cost: left, list };
  }
  const discountsOk = (s, item, d, at) => { const ids = discountIdsOf(d); return !ids.length || (!!item && ids.every(id => discountsFor(s, item, day(new Date(at))).some(o => o.id === id))); };
  const boughtText = buy => `Bought: ${buy.title}${(buy.discounts || []).length ? ` (discounts: ${buy.discounts.map(x => `${x.title} -${x.off}`).join(', ')})` : ''}`;
  function useDiscounts(s, buy) { for (const x of buy.discounts || []) { const o = s.rdisc.get(x.id); if (o) o.used++; } }
  // A discount with a limit ends by itself once that many purchases have been made at its price. 0 means no limit.
  const offerOpen = (o, today) => !!o && o.from <= today && today <= o.to && !(o.max > 0 && o.used >= o.max);
  function useDiscount(s, buy, at) {
    const o = buy.rewardId ? s.offers.get(buy.rewardId) : null;
    if (offerOpen(o, day(new Date(at))) && (buy.base === undefined ? buy.cost : buy.base) === o.points) o.used++;
    useDiscounts(s, buy);
  }
  /* A task bonus with a limit: approved jobs taken at the bonus price use it up, and ones taken at that price
     and still open are held against it, so no more can be taken than the limit allows. */
  const atBonus = (o, j) => !!o && j.points === o.points && !!j.madeAt && o.from <= day(new Date(j.madeAt)) && day(new Date(j.madeAt)) <= o.to;
  function useBonus(s, job) {
    const o = job.taskId ? s.offers.get(job.taskId) : null;
    if (atBonus(o, job) && !(o.max > 0 && o.used >= o.max)) o.used++;
  }
  const heldBonus = (state, item, o) => [...state.jobs.values()].filter(j => j.taskId === item.id && TAKEN.includes(j.status) && atBonus(o, j)).length;
  /* How many more times an offer can be taken: null when it has no limit. */
  function offerLeft(state, item) {
    const o = state.offers.get(item.id);
    if (!o || !(o.max > 0)) return null;
    return Math.max(0, o.max - o.used - (item.kind === 'task' ? heldBonus(state, item, o) : 0));
  }
  /* Task bonuses: extra points for doing a task with added conditions. One taken and still open is held against its limit;
     one counts as used once the owner ranks the task with the conditions met. */
  const tbHeld = (state, o) => [...state.jobs.values()].filter(j => (j.bonuses || []).some(b => b.id === o.id) && TAKEN.includes(j.status)).length;
  const tbLeft = (state, o) => (o.max > 0 ? Math.max(0, o.max - o.used - tbHeld(state, o)) : null);
  const tbOpen = (state, o, today) => !!o && !o.deleted && o.on && (!o.from || o.from <= today) && (!o.to || today <= o.to) && tbLeft(state, o) !== 0;
  const bonusIdsOf = d => [...new Set([...(Array.isArray(d.bonusIds) ? d.bonusIds : []), ...(d.bonusId ? [d.bonusId] : [])].map(str).filter(Boolean))];
  /* Attach bonus options to a job: only ones that exist for its own task, once each. */
  function addBonuses(s, job, ids) {
    if (!job || !job.taskId) return;
    job.bonuses = job.bonuses || [];
    for (const id of ids) { const o = s.tbonus.get(id); if (o && !o.deleted && o.itemId === job.taskId && !job.bonuses.some(b => b.id === id)) job.bonuses.push({ id: o.id, title: o.title, note: o.note, points: o.points }); }
  }
  const bonusOk = (s, item, ids, at, job) => ids.every(id => bonusesFor(s, item, day(new Date(at))).some(o => o.id === id) && !((job && job.bonuses) || []).some(b => b.id === id));
  const bonusAll = (state, itemId) => [...state.tbonus.values()].filter(o => o.itemId === itemId && !o.deleted);
  const bonusesFor = (state, item, today) => bonusAll(state, item.id).filter(o => tbOpen(state, o, today));
  function price(state, item, today) {
    const o = state.offers.get(item.id);
    const live = offerOpen(o, today) && (item.kind !== 'task' || offerLeft(state, item) !== 0);
    return { points: live ? o.points : item.points, offer: live ? o : null, upcoming: o && today < o.from ? o : null };
  }
  function taskFree(state, item, now) {
    // Ad hoc: no limit. Only hidden while one is still open, to avoid accidental doubles.
    if (item.repeat === 'adhoc') return ![...state.jobs.values()].some(j => j.taskId === item.id && ['offered', 'accepted', 'redo'].includes(j.status));
    const period = periodKey(item.repeat, now);
    if (needs(item) > 1) {   // one at a time, until the wanted number is approved
      const mine = [...state.jobs.values()].filter(j => j.taskId === item.id && j.period === period);
      return !mine.some(j => TAKEN.includes(j.status)) && mine.filter(j => j.status === 'done' && !j.voided).length < needs(item);
    }
    return ![...state.jobs.values()].some(j => j.taskId === item.id && j.period === period && ['offered', 'accepted', 'redo', 'submitted', 'done'].includes(j.status) && !(j.status === 'done' && j.voided));
  }
  /* Where a repeating task stands this period, from when it was last approved as done.
       done: approved in this period.  overdue: not approved in the period before (and not since), and it already existed then.
       todo: wanted this period, not done yet.  `again` is the owner's pending "do this again" (with a comment) until it is approved again.
       `active` is true while the worker already has it open or waiting to be ranked. Null for tasks that do not repeat. */
  function cycle(state, item, now = new Date()) {
    if (!item || item.kind !== 'task' || item.archived || !REPEATING.includes(item.repeat)) return null;
    const start = periodStart(item.repeat, now), cur = periodKey(item.repeat, now), prev = periodKey(item.repeat, new Date(+start - 1));
    const mine = [...state.jobs.values()].filter(j => j.taskId === item.id), done = mine.filter(j => j.status === 'done' && !j.voided);
    const lastDone = done.reduce((m, j) => (j.at > m ? j.at : m), ''), want = needs(item);
    const count = done.filter(j => j.period === cur).length, prevCount = done.filter(j => j.period === prev).length;
    const a = state.agains.get(item.id), again = a && a.at > lastDone ? a : null;
    // a skipped period counts as met, so the task does not go overdue after it; the skip lasts for that period only
    const skips = (state.skips && state.skips.get(item.id)) || new Set(), skipped = skips.has(cur), prevMet = prevCount >= want || skips.has(prev);
    const status = count >= want ? 'done' : skipped ? 'skipped' : (!prevMet && item.created && +new Date(item.created) < +start) ? 'overdue' : 'todo';
    return { status, skipped, lastDone, again, active: mine.some(j => TAKEN.includes(j.status)), period: cur, count, prevCount, times: want };
  }
  /* The reward's hold if it covers time t, else null. It lifts itself at `until`. */
  function held(state, itemId, t) {
    const h = state.holds.get(itemId), at = new Date(t);
    return h && at >= new Date(h.from) && at < new Date(h.until) ? h : null;
  }
  /* Penalty mode covering time t, else null. It lifts itself at `until`. */
  function locked(state, t) {
    const at = new Date(t);
    return state.lockdowns.find(x => at >= new Date(x.from) && at < new Date(x.until)) || null;
  }
  function rewardFree(state, item) {
    return item.repeat !== 'once' || ![...state.buys.values()].some(b => b.rewardId === item.id && ['pending', 'countered', 'approved', 'delivered'].includes(b.status));
  }
  const award = (points, accuracy, completeness) => Math.round(points * (accuracy + completeness) / 200);

  const api = { loansDue, loanInterest, activeLoan, savingsDue, saveInterest, saveLocked, tbLeft, tbOpen, bonusAll, bonusesFor, discountAll, discountsFor, discountCost, rdLeft, rdOpen, rdOff, offerLeft, odCharge, parseDuration, fmtDuration, build, preview, can, validEvent, validRequest, periodKey, price, taskFree, cycle, needs, remaining, rewardFree, held, locked, expired, award, day, restrStatus, restrEnd, earnBlock, buyBlock, timerStatus, timerEnd, COLOURS };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(this);
