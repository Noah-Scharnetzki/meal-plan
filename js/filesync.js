/* Optional automatic sync through a single file in a shared folder.

   You both point the app at the same plan.json inside your shared OneDrive
   folder. This browser writes to it when you change something and re-reads it
   when the other person's copy arrives, merging rather than overwriting.
   OneDrive does the moving; this only reads and writes one local file.

   Needs the File System Access API — Chrome and Edge on desktop. Firefox and
   iOS do not have it, so the whole feature reports itself unavailable there and
   the manual Export/Import path remains the way to share.

   Writes are debounced and reads are polled; both sides converge because the
   merge is order-independent and idempotent. */
(function (global) {
  'use strict';

  var DB = 'mealplan-sync', STORE = 'handles', KEY = 'planFile';
  var POLL_MS = 8000;
  var WRITE_DEBOUNCE_MS = 1200;

  var handle = null;
  var lastWritten = null;     // exact text we last put in the file
  var lastSeenMtime = 0;
  var pollTimer = null, writeTimer = null;
  var status = { linked: false, name: '', at: 0, message: '', needsPermission: false, busy: false };
  var listeners = [];

  function supported() {
    return typeof global.showSaveFilePicker === 'function' && !!global.indexedDB;
  }

  function emit() { listeners.forEach(function (f) { f(status); }); }
  function setStatus(patch) { Object.assign(status, patch); emit(); }

  /* --- handle persistence (IndexedDB stores handles; localStorage cannot) --- */

  function withStore(mode, fn) {
    return new Promise(function (resolve, reject) {
      var req = global.indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onerror = function () { reject(req.error); };
      req.onsuccess = function () {
        var db = req.result;
        // A throw inside this handler escapes the promise entirely — nothing
        // would resolve or reject, and every caller would wait forever. Sync
        // that silently never starts is the worst failure this file has.
        try {
          var tx = db.transaction(STORE, mode);
          var out = fn(tx.objectStore(STORE));
          tx.oncomplete = function () { db.close(); resolve(out && out.result); };
          tx.onerror = function () { db.close(); reject(tx.error); };
          tx.onabort = function () { db.close(); reject(tx.error || new Error('aborted')); };
        } catch (e) {
          db.close();
          reject(e);
        }
      };
    });
  }

  function saveHandle(h) { return withStore('readwrite', function (s) { return s.put(h, KEY); }); }
  function loadHandle() { return withStore('readonly', function (s) { return s.get(KEY); }); }
  function forgetHandle() { return withStore('readwrite', function (s) { return s.delete(KEY); }); }

  /* --- permission ---------------------------------------------------------- */

  function permission(h, interactive) {
    var opts = { mode: 'readwrite' };
    return h.queryPermission(opts).then(function (state) {
      if (state === 'granted') return true;
      if (!interactive) return false;
      return h.requestPermission(opts).then(function (s) { return s === 'granted'; });
    });
  }

  /* --- read / write -------------------------------------------------------- */

  function readFile() {
    return handle.getFile().then(function (file) {
      return file.text().then(function (text) {
        return { text: text, mtime: file.lastModified };
      });
    });
  }

  function writeFile(text) {
    return handle.createWritable().then(function (w) {
      return w.write(text).then(function () { return w.close(); });
    }).then(function () {
      lastWritten = text;
      return handle.getFile().then(function (f) { lastSeenMtime = f.lastModified; });
    });
  }

  // Pulls the file in and merges it. Writes back only when merging actually
  // changed something, so two linked copies settle instead of ping-ponging.
  function pull() {
    if (!handle || status.busy) return Promise.resolve();
    return readFile().then(function (got) {
      if (got.mtime === lastSeenMtime) return;
      lastSeenMtime = got.mtime;
      if (got.text === lastWritten) return;      // our own write coming back
      if (!got.text.trim()) return push();       // fresh empty file — seed it

      var parsed;
      try { parsed = JSON.parse(got.text); } catch (e) {
        setStatus({ message: 'The shared file is not readable JSON — leaving it alone.' });
        return;
      }
      if (!parsed || !Array.isArray(parsed.recipes)) {
        setStatus({ message: 'The shared file is not a meal plan — leaving it alone.' });
        return;
      }

      var before = Store.exportJSON();
      var stats = Store.mergeFrom(parsed);
      var after = Store.exportJSON();
      setStatus({ at: Date.now(), message: after === before ? '' : global.Merge.summarise(stats) });
      if (after !== got.text) return writeFile(after);
    }).catch(function (e) {
      setStatus({ message: 'Could not read the shared file: ' + (e && e.message || e) });
    });
  }

  function push() {
    if (!handle) return Promise.resolve();
    var text = Store.exportJSON();
    if (text === lastWritten) return Promise.resolve();
    return writeFile(text).then(function () {
      setStatus({ at: Date.now() });
    }).catch(function (e) {
      setStatus({ message: 'Could not write the shared file: ' + (e && e.message || e) });
    });
  }

  function schedulePush() {
    if (!handle) return;
    if (writeTimer) global.clearTimeout(writeTimer);
    writeTimer = global.setTimeout(function () { writeTimer = null; push(); }, WRITE_DEBOUNCE_MS);
  }

  function startPolling() {
    if (pollTimer) global.clearInterval(pollTimer);
    pollTimer = global.setInterval(pull, POLL_MS);
    // Coming back to the tab is the likeliest moment for the file to be stale.
    global.addEventListener('focus', pull);
  }

  function activate(h, name) {
    handle = h;
    setStatus({ linked: true, name: name || h.name || 'plan.json', needsPermission: false, message: '' });
    startPolling();
    return pull().then(push);
  }

  /* --- public -------------------------------------------------------------- */

  var FileSync = {
    supported: supported,
    status: function () { return status; },
    subscribe: function (fn) { listeners.push(fn); return function () {
      var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1);
    }; },

    // Must be called from a click — the picker requires a user gesture.
    link: function () {
      if (!supported()) return Promise.resolve(false);
      return global.showSaveFilePicker({
        suggestedName: 'meal-plan.json',
        types: [{ description: 'Meal plan', accept: { 'application/json': ['.json'] } }]
      }).then(function (h) {
        // Failing to remember the handle only costs us the link after a
        // restart — it is no reason to refuse to sync right now.
        return saveHandle(h)
          .catch(function () { setStatus({ message: 'Linked, but this browser will ask again after a restart.' }); })
          .then(function () { return activate(h); })
          .then(function () { return true; });
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return false;   // user closed the picker
        setStatus({ message: 'Could not link that file: ' + (e && e.message || e) });
        return false;
      });
    },

    unlink: function () {
      handle = null; lastWritten = null; lastSeenMtime = 0;
      if (pollTimer) global.clearInterval(pollTimer);
      pollTimer = null;
      return forgetHandle().then(function () {
        setStatus({ linked: false, name: '', at: 0, message: '', needsPermission: false });
      });
    },

    // Re-grants permission after a browser restart, from a click.
    reconnect: function () {
      if (!handle) return Promise.resolve(false);
      return permission(handle, true).then(function (ok) {
        if (!ok) return false;
        return activate(handle).then(function () { return true; });
      });
    },

    syncNow: function () { return pull().then(push); },

    // Restores a previous link on load. Browsers usually keep the permission,
    // but when they do not we surface a Reconnect button rather than silently
    // going quiet — a sync you think is running but is not is worse than none.
    init: function () {
      if (!supported()) return Promise.resolve();
      return loadHandle().then(function (h) {
        if (!h) return;
        handle = h;
        return permission(h, false).then(function (granted) {
          if (granted) return activate(h);
          setStatus({ linked: true, name: h.name || 'plan.json', needsPermission: true,
            message: 'Reconnect to resume syncing.' });
        });
      }).catch(function () { /* no stored handle */ });
    },

    onLocalChange: schedulePush
  };

  global.FileSync = FileSync;
})(window);
