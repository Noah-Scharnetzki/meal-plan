/* Store: state, persistence, and the seam a real backend slots into later.
   Every mutation goes through Store.mutate(), which stamps updatedAt on the
   touched entity. That timestamp is what a future sync layer needs for
   last-write-wins merging, so it is maintained even though nothing reads it yet. */
(function (global) {
  'use strict';

  var SCHEMA_VERSION = 3; // v2 dropped the pantry, v3 dropped prices and budget
  var STORAGE_KEY = 'mealplan.state.v1';

  /* --- adapters -----------------------------------------------------------
     Swap LocalAdapter for a RemoteAdapter with the same three async methods
     and the rest of the app does not change. */

  var LocalAdapter = {
    name: 'local',
    load: function () {
      return new Promise(function (resolve) {
        var raw = null;
        try { raw = global.localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
        if (!raw) return resolve(null);
        try {
          resolve(JSON.parse(raw));
        } catch (e) {
          // Starting fresh would silently bin every recipe and plan they had.
          // Keep the unreadable text so it can be rescued by hand, and let the
          // app say so rather than pretending this was a first run.
          try { global.localStorage.setItem(STORAGE_KEY + '.corrupt', raw); } catch (e2) { /* full */ }
          Store.lastLoadError = 'Saved data could not be read, so this started fresh. '
            + 'The unreadable copy is kept under ' + STORAGE_KEY + '.corrupt';
          resolve(null);
        }
      });
    },
    save: function (state) {
      return new Promise(function (resolve, reject) {
        try {
          global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          resolve();
        } catch (e) { reject(e); }
      });
    },
    subscribe: function () { return function () {}; } // no remote pushes locally
  };

  /* --- schema ------------------------------------------------------------- */

  function emptyState() {
    return {
      version: SCHEMA_VERSION,
      recipes: [],
      plan: {},        // 'YYYY-MM-DD' -> entry
      bought: {},      // 'YYYY-MM-DD'(week start) -> { lineKey: true }
      // 'rec:<id>' / 'plan:<date>' -> when it was deleted. Merging needs these:
      // an absent recipe is indistinguishable from one the other person has not
      // seen yet, so without a record of the deletion a merge resurrects it.
      tombstones: {},
      settings: {
        household: 2,
        leftoverPrompt: true,
        updatedAt: 0
      },
      updatedAt: 0
    };
  }

  // Fills in anything a stored state predates. Cheap forward-compat for a file
  // that may sit in OneDrive for months between edits.
  function migrate(raw) {
    var base = emptyState();
    if (!raw || typeof raw !== 'object') return base;
    // Clone first. Without this the live state shares sub-objects with the
    // imported file, so editing the plan silently rewrites the thing you
    // imported from — which also quietly invalidates any comparison against it.
    try { raw = JSON.parse(JSON.stringify(raw)); } catch (e) { return base; }
    var s = Object.assign(base, raw);
    // Rebuilt from a fresh object: Object.assign above may have just replaced
    // base.settings with whatever the file held, including null, and assigning
    // onto null throws and takes the whole import down.
    s.settings = Object.assign({}, emptyState().settings, (raw.settings && typeof raw.settings === 'object') ? raw.settings : {});
    // Drop entries that are not usable recipes. A truncated or hand-edited file
    // can carry nulls, and one of them otherwise crashes every later pass.
    s.recipes = (Array.isArray(raw.recipes) ? raw.recipes : []).filter(function (r) {
      return r && typeof r === 'object' && r.id;
    }).map(function (r) {
      if (!Array.isArray(r.ingredients)) r.ingredients = [];
      r.ingredients = r.ingredients.filter(function (i) { return i && typeof i === 'object'; });
      return r;
    });
    s.plan = {};
    var rawPlan = (raw.plan && typeof raw.plan === 'object' && !Array.isArray(raw.plan)) ? raw.plan : {};
    Object.keys(rawPlan).forEach(function (k) {
      var e = rawPlan[k];
      if (e && typeof e === 'object') s.plan[k] = e;   // null days are not days
    });
    s.bought = raw.bought && typeof raw.bought === 'object' ? raw.bought : {};
    s.tombstones = raw.tombstones && typeof raw.tombstones === 'object' ? raw.tombstones : {};

    delete s.pantry;                 // v2 — we check the cupboard ourselves
    delete s.settings.currency;      // v3 — nothing left to price
    delete s.settings.weeklyBudget;
    // Clear out per-ingredient prices too, so old exports stop carrying a field
    // nothing reads any more.
    s.recipes.forEach(function (r) {
      (r.ingredients || []).forEach(function (i) { delete i.price; });
    });

    s.version = SCHEMA_VERSION;
    return s;
  }

  /* --- store -------------------------------------------------------------- */

  var state = emptyState();
  var listeners = [];
  var adapter = LocalAdapter;
  var saveTimer = null;

  function uid(prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function notify() {
    for (var i = 0; i < listeners.length; i++) listeners[i](state);
  }

  function scheduleSave() {
    if (saveTimer) global.clearTimeout(saveTimer);
    saveTimer = global.setTimeout(function () {
      saveTimer = null;
      adapter.save(state).catch(function (e) {
        global.console.warn('Save failed — storage may be full or blocked.', e);
        Store.onSaveError && Store.onSaveError(e);
      });
    }, 200);
  }

  var Store = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    uid: uid,

    get: function () { return state; },

    init: function (seedFn) {
      return adapter.load().then(function (raw) {
        if (raw) {
          state = migrate(raw);
        } else {
          state = emptyState();
          if (seedFn) seedFn(state);
          scheduleSave();
        }
        notify();
        return state;
      });
    },

    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        var i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },

    // fn mutates state directly; anything it returns gets an updatedAt stamp.
    mutate: function (fn) {
      var touched = fn(state);
      var now = Date.now();
      state.updatedAt = now;
      if (touched && typeof touched === 'object') {
        (Array.isArray(touched) ? touched : [touched]).forEach(function (o) {
          if (o && typeof o === 'object') o.updatedAt = now;
        });
      }
      scheduleSave();
      notify();
      return state;
    },

    replaceAll: function (raw) {
      state = migrate(raw);
      scheduleSave();
      notify();
      return state;
    },

    // Records that something was deleted, so a later merge does not bring it
    // back. Call inside a mutate().
    tombstone: function (s, key) {
      s.tombstones[key] = Date.now();
    },

    // Brings a raw file up to the current shape without applying it — used to
    // preview a merge before the user commits to it.
    normalise: function (raw) { return migrate(raw); },

    mergeFrom: function (raw) {
      var incoming = migrate(raw);
      var result = global.Merge.states(state, incoming);
      state = result.state;
      scheduleSave();
      notify();
      return result.stats;
    },

    exportJSON: function () {
      return JSON.stringify(state, null, 2);
    },

    reset: function (seedFn) {
      state = emptyState();
      if (seedFn) seedFn(state);
      scheduleSave();
      notify();
    }
  };

  global.Store = Store;
})(window);
