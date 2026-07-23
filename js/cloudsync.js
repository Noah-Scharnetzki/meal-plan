/* Live sync through Supabase — the real backend.

   Same idea as filesync.js, but the shared document lives in a Postgres row you
   both have access to instead of a file in a folder. This browser writes its
   changes up (debounced) and polls for the other person's, merging with
   merge.js rather than overwriting. Works on phones, no file picker needed.

   Deliberately dependency-free: it talks to Supabase's REST endpoints (GoTrue
   for auth, PostgREST for data) with plain fetch, so the app keeps its no-build,
   no-library shape. Polling rather than websockets — for two people editing a
   meal plan, an 8-second pull is more than enough and far simpler.

   Local-first throughout: every change is saved locally first, so losing signal
   in the supermarket changes nothing. Sync catches up when the network returns. */
(function (global) {
  'use strict';

  var cfg = global.MEALPLAN_CONFIG || {};
  // Tolerate the common copy mistake of pasting the REST URL (…/rest/v1/) or a
  // trailing slash — we want just the project origin to build paths onto.
  var URL_BASE = (cfg.supabaseUrl || '').trim().replace(/\/(rest|auth)\/v1\/?$/, '').replace(/\/+$/, '');
  var ANON = cfg.supabaseAnonKey || '';

  var SESSION_KEY = 'mealplan.cloud.session';
  var PLAN_KEY = 'mealplan.cloud.plan';
  var POLL_MS = 8000;
  var WRITE_DEBOUNCE_MS = 1500;

  var session = null;      // { access_token, refresh_token, expires_at(sec), email }
  var planId = null;
  var lastServerData = null;   // exact JSON string we last saw on the server
  var pollTimer = null, writeTimer = null;
  var status = { configured: configured(), signedIn: false, email: '', linked: false,
    planId: '', at: 0, message: '', busy: false };
  var listeners = [];

  function configured() { return /^https:\/\/.+/.test(URL_BASE) && ANON.length > 20; }
  function emit() { listeners.forEach(function (f) { f(status); }); }
  function set(patch) { Object.assign(status, patch); emit(); }

  function load(key) { try { return JSON.parse(global.localStorage.getItem(key)); } catch (e) { return null; } }
  function save(key, v) { try { global.localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
  function drop(key) { try { global.localStorage.removeItem(key); } catch (e) {} }

  /* --- low-level HTTP ------------------------------------------------------ */

  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ apikey: ANON, 'Content-Type': 'application/json' }, opts.headers || {});
    return global.fetch(URL_BASE + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body != null ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        var body = null;
        if (text) { try { body = JSON.parse(text); } catch (e) { body = text; } }
        if (!res.ok) {
          var msg = (body && (body.error_description || body.message || body.msg || body.error)) || ('HTTP ' + res.status);
          var err = new Error(msg);
          err.status = res.status;
          throw err;
        }
        return body;
      });
    });
  }

  // Adds the user's bearer token, refreshing it first if it is about to expire.
  function authed(path, opts) {
    return ensureFreshToken().then(function () {
      opts = opts || {};
      opts.headers = Object.assign({ Authorization: 'Bearer ' + session.access_token }, opts.headers || {});
      return api(path, opts);
    });
  }

  function ensureFreshToken() {
    if (!session) return Promise.reject(new Error('not signed in'));
    var now = Math.floor(Date.now() / 1000);
    if (session.expires_at && now < session.expires_at - 60) return Promise.resolve();
    return api('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', body: { refresh_token: session.refresh_token }
    }).then(function (data) {
      adoptSession(data);
    }).catch(function (e) {
      // Refresh token dead (revoked, or untouched too long) — force a re-login
      // rather than spinning on 401s.
      signOutLocal();
      set({ message: 'Signed out — please sign in again.' });
      throw e;
    });
  }

  function adoptSession(data) {
    session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || (Math.floor(Date.now() / 1000) + (data.expires_in || 3600)),
      email: (data.user && data.user.email) || (session && session.email) || ''
    };
    save(SESSION_KEY, session);
    set({ signedIn: true, email: session.email });
  }

  function signOutLocal() {
    session = null;
    drop(SESSION_KEY);
    stopPolling();
    set({ signedIn: false, email: '', linked: false, planId: '', at: 0 });
  }

  /* --- auth ---------------------------------------------------------------- */

  function signUp(email, password) {
    return api('/auth/v1/signup', { method: 'POST', body: { email: email, password: password } })
      .then(function (data) {
        // With email confirmation on, signup returns a user but no session yet.
        if (data && data.access_token) { adoptSession(data); return { needsConfirm: false }; }
        return { needsConfirm: true };
      });
  }

  function signIn(email, password) {
    return api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: email, password: password } })
      .then(function (data) { adoptSession(data); return resumePlan(); });
  }

  function signOut() {
    var token = session && session.access_token;
    signOutLocal();
    if (token) {
      api('/auth/v1/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } }).catch(function () {});
    }
    return Promise.resolve();
  }

  /* --- plan create / join -------------------------------------------------- */

  function createPlan() {
    return authed('/rest/v1/rpc/create_plan', { method: 'POST', body: {} }).then(function (id) {
      // Your current data becomes the shared plan, so push it up (adopt=false).
      return linkPlan(typeof id === 'string' ? id : (id && id.create_plan) || id, false);
    });
  }

  function joinPlan(code) {
    var id = String(code || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return Promise.reject(new Error('That does not look like a plan code.'));
    return authed('/rest/v1/rpc/join_plan', { method: 'POST', body: { target: id } }).then(function () {
      // You are joining someone's existing plan — take their copy (adopt=true).
      return linkPlan(id, true);
    });
  }

  // The account's plans, newest first — how a second device discovers the plan
  // its owner already created or joined elsewhere.
  function myMemberships() {
    return authed('/rest/v1/plan_members?select=plan_id,created_at&order=created_at.desc');
  }

  function linkPlan(id, adopt) {
    var known = load(PLAN_KEY) === id;   // have we synced this plan on THIS device before?
    planId = id;
    save(PLAN_KEY, id);
    lastServerData = null;
    set({ linked: true, planId: id, message: '' });
    startPolling();

    // First time opening this shared plan on this device — take the server's
    // copy wholesale instead of merging. This device's starter recipes (or a
    // second login on the same account) would otherwise duplicate into, or
    // resurrect deletions in, the real shared plan.
    if (adopt && !known) {
      return readRow().then(function (row) {
        if (row && row.data && Array.isArray(row.data.recipes) && row.data.recipes.length) {
          Store.replaceAll(row.data);
          lastServerData = JSON.stringify(row.data);
          set({ at: Date.now(), message: 'Loaded the shared plan.' });
        } else {
          return push();   // server empty — seed it from what we have locally
        }
      }).catch(handleNetErr);
    }
    return pull().then(push);
  }

  function unlink() {
    planId = null;
    drop(PLAN_KEY);
    lastServerData = null;
    stopPolling();
    set({ linked: false, planId: '', at: 0, message: '' });
    return Promise.resolve();
  }

  // On sign-in or reload, find this account's plan — asking the server, not just
  // this device's memory, so the same account on a new device finds it too.
  function resumePlan() {
    var localId = load(PLAN_KEY);
    return myMemberships().then(function (rows) {
      var ids = (rows || []).map(function (r) { return r.plan_id; });
      var pick = (localId && ids.indexOf(localId) >= 0) ? localId : ids[0];
      if (!pick) {
        // The account is in no plan (or was removed) — clear any stale local link.
        if (localId) { drop(PLAN_KEY); planId = null; set({ linked: false, planId: '' }); }
        return;
      }
      return linkPlan(pick, true);
    }).catch(function () {
      // Membership lookup failed (offline) — fall back to a remembered plan.
      if (localId) return linkPlan(localId, true).catch(function () {});
    });
  }

  /* --- the sync loop ------------------------------------------------------- */

  function readRow() {
    return authed('/rest/v1/plans?id=eq.' + encodeURIComponent(planId) + '&select=data,updated_at')
      .then(function (rows) { return (rows && rows[0]) || null; });
  }

  function writeRow(text) {
    return authed('/rest/v1/plans?id=eq.' + encodeURIComponent(planId), {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { data: JSON.parse(text) }
    }).then(function (rows) {
      lastServerData = text;
      set({ at: Date.now() });
      return rows;
    });
  }

  // Pull the server row and merge it in. Push back only if merging changed
  // something, so two linked devices settle instead of trading writes forever.
  function pull() {
    if (!planId || !session || status.busy) return Promise.resolve();
    set({ busy: true });
    return readRow().then(function (row) {
      if (!row) return;
      var serverText = JSON.stringify(row.data);
      if (serverText === lastServerData) return;      // nothing new since we last looked
      lastServerData = serverText;

      if (!row.data || !Array.isArray(row.data.recipes)) {
        // Freshly created empty row — seed it from what we have locally.
        return;
      }
      var before = Store.exportJSON();
      var stats = Store.mergeFrom(row.data);
      var after = Store.exportJSON();
      if (after !== before) set({ message: global.Merge.summarise(stats) });
      if (after !== serverText) return writeRow(after);
    }).catch(handleNetErr).then(function (r) { set({ busy: false }); return r; });
  }

  function push() {
    if (!planId || !session) return Promise.resolve();
    var text = Store.exportJSON();
    if (text === lastServerData) return Promise.resolve();
    // Merge our changes on top of the server's current state before writing, so
    // a change the other person made between our last pull and now is not lost.
    return readRow().then(function (row) {
      if (row && row.data && Array.isArray(row.data.recipes)) {
        Store.mergeFrom(row.data);
        text = Store.exportJSON();
      }
      return writeRow(text);
    }).catch(handleNetErr);
  }

  function handleNetErr(e) {
    // Offline or a hiccup — stay quiet-ish and let the next poll retry. A hard
    // auth failure already reset the session upstream.
    if (e && e.status === 401) return;
    set({ message: navigatorOffline() ? 'Offline — will sync when you are back.' : ('Sync problem: ' + (e && e.message || e)) });
  }

  function navigatorOffline() {
    return typeof global.navigator !== 'undefined' && global.navigator.onLine === false;
  }

  function schedulePush() {
    if (!planId) return;
    if (writeTimer) global.clearTimeout(writeTimer);
    writeTimer = global.setTimeout(function () { writeTimer = null; push(); }, WRITE_DEBOUNCE_MS);
  }

  function startPolling() {
    stopPolling();
    pollTimer = global.setInterval(pull, POLL_MS);
    global.addEventListener('focus', pull);
    global.addEventListener('online', pull);
  }

  function stopPolling() {
    if (pollTimer) global.clearInterval(pollTimer);
    pollTimer = null;
    global.removeEventListener('focus', pull);
    global.removeEventListener('online', pull);
  }

  /* --- public -------------------------------------------------------------- */

  var CloudSync = {
    supported: configured,
    status: function () { return status; },
    subscribe: function (fn) { listeners.push(fn); return function () {
      var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1);
    }; },

    signUp: signUp,
    signIn: signIn,
    signOut: signOut,
    createPlan: createPlan,
    joinPlan: joinPlan,
    unlink: unlink,
    syncNow: function () { return pull().then(push); },
    onLocalChange: schedulePush,

    init: function () {
      if (!configured()) return Promise.resolve();
      session = load(SESSION_KEY);
      if (!session) return Promise.resolve();
      set({ signedIn: true, email: session.email || '' });
      // Prove the token still works (and refresh it) before claiming we are on.
      return ensureFreshToken().then(resumePlan).catch(function () {});
    }
  };

  global.CloudSync = CloudSync;
})(window);
