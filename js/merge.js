/* Merging two copies of the plan.

   The shared-file workflow means both of you edit your own copy and hand it
   over later. Replacing wholesale loses whoever imported; this merges instead,
   entity by entity, newest edit winning.

   Every entity carries updatedAt (Store.mutate stamps it), and deletions leave
   a tombstone — an absent recipe otherwise looks exactly like one the other
   person has not seen yet, and a merge would resurrect it.

   Pure and DOM-free: it takes two states and returns a third. */
(function (global) {
  'use strict';

  // Tombstones are kept long enough that a copy left alone for a season still
  // learns about deletions, then dropped so they cannot grow without bound.
  var TOMB_TTL_MS = 180 * 24 * 60 * 60 * 1000;

  function ts(o) { return (o && o.updatedAt) || 0; }

  function newestTombstones(a, b) {
    var out = {};
    [a, b].forEach(function (s) {
      var t = (s && s.tombstones) || {};
      Object.keys(t).forEach(function (k) {
        if ((t[k] || 0) > (out[k] || 0)) out[k] = t[k];
      });
    });
    return out;
  }

  function prune(tombstones, now) {
    var out = {};
    Object.keys(tombstones).forEach(function (k) {
      if (now - tombstones[k] < TOMB_TTL_MS) out[k] = tombstones[k];
    });
    return out;
  }

  // An entity survives only if it was edited after it was deleted. Equal
  // timestamps favour the deletion: re-adding is one click, noticing that
  // something you deleted crept back is not.
  function isDeleted(tombstones, key, entity) {
    return (tombstones[key] || 0) >= ts(entity);
  }

  function pick(mine, theirs) {
    if (!mine) return theirs;
    if (!theirs) return mine;
    return ts(theirs) > ts(mine) ? theirs : mine;
  }

  /* mine = what this browser holds, theirs = the file being imported.
     Stats are phrased from the importer's point of view. */
  function states(mine, theirs) {
    var now = Date.now();
    var tombstones = newestTombstones(mine, theirs);
    var stats = {
      recipesAdded: 0, recipesUpdated: 0, recipesDeleted: 0,
      daysAdded: 0, daysUpdated: 0, daysCleared: 0,
      ticksAdded: 0, settingsTaken: false
    };

    /* --- recipes --- */
    var byId = {};
    (mine.recipes || []).forEach(function (r) { (byId[r.id] = byId[r.id] || {}).mine = r; });
    (theirs.recipes || []).forEach(function (r) { (byId[r.id] = byId[r.id] || {}).theirs = r; });

    var recipes = [];
    Object.keys(byId).forEach(function (id) {
      var pair = byId[id];
      var winner = pick(pair.mine, pair.theirs);
      if (isDeleted(tombstones, 'rec:' + id, winner)) {
        if (pair.mine) stats.recipesDeleted++;
        return;
      }
      recipes.push(winner);
      if (!pair.mine) stats.recipesAdded++;
      else if (pair.theirs && ts(pair.theirs) > ts(pair.mine)) stats.recipesUpdated++;
    });
    recipes.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });

    /* --- planned days --- */
    var plan = {};
    var dayKeys = {};
    Object.keys(mine.plan || {}).forEach(function (k) { dayKeys[k] = true; });
    Object.keys(theirs.plan || {}).forEach(function (k) { dayKeys[k] = true; });

    Object.keys(dayKeys).forEach(function (key) {
      var m = (mine.plan || {})[key], t = (theirs.plan || {})[key];
      var winner = pick(m, t);
      if (isDeleted(tombstones, 'plan:' + key, winner)) {
        if (m) stats.daysCleared++;
        return;
      }
      plan[key] = winner;
      if (!m) stats.daysAdded++;
      else if (t && ts(t) > ts(m)) stats.daysUpdated++;
    });

    /* --- shopping ticks ---
       Union, not last-write-wins: these have no per-tick timestamp, and while
       shopping you want everything either of you has already picked up to read
       as done. The cost is that un-ticking an item does not travel. */
    var bought = {};
    [mine, theirs].forEach(function (s, i) {
      Object.keys((s && s.bought) || {}).forEach(function (week) {
        bought[week] = bought[week] || {};
        Object.keys(s.bought[week] || {}).forEach(function (line) {
          if (!bought[week][line]) {
            bought[week][line] = true;
            if (i === 1) stats.ticksAdded++;
          }
        });
      });
    });

    /* --- settings --- */
    var settings = mine.settings;
    if (ts(theirs.settings) > ts(mine.settings)) {
      settings = theirs.settings;
      stats.settingsTaken = true;
    }

    return {
      state: {
        version: Math.max(mine.version || 0, theirs.version || 0),
        recipes: recipes,
        plan: plan,
        bought: bought,
        tombstones: prune(tombstones, now),
        settings: settings,
        updatedAt: Math.max(mine.updatedAt || 0, theirs.updatedAt || 0)
      },
      stats: stats
    };
  }

  function summarise(stats) {
    var bits = [];
    function add(n, one, many) { if (n) bits.push(n + ' ' + (n === 1 ? one : many)); }
    add(stats.recipesAdded, 'recipe added', 'recipes added');
    add(stats.recipesUpdated, 'recipe updated', 'recipes updated');
    add(stats.recipesDeleted, 'recipe removed', 'recipes removed');
    add(stats.daysAdded, 'day planned', 'days planned');
    add(stats.daysUpdated, 'day changed', 'days changed');
    add(stats.daysCleared, 'day cleared', 'days cleared');
    add(stats.ticksAdded, 'item ticked off', 'items ticked off');
    if (stats.settingsTaken) bits.push('settings updated');
    return bits.length ? bits.join(', ') : 'nothing new — the two copies already agreed';
  }

  global.Merge = { states: states, summarise: summarise };
})(window);
