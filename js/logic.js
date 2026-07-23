/* Domain logic that has nothing to do with the DOM: what is planned on a day,
   and what a week's shopping actually needs once servings, leftovers and the
   pantry are taken into account. Kept separate so it stays testable and so a
   backend version can reuse it untouched. */
(function (global) {
  'use strict';

  var U = global.U;

  function recipeById(state, id) {
    for (var i = 0; i < state.recipes.length; i++) {
      if (state.recipes[i].id === id) return state.recipes[i];
    }
    return null;
  }

  function entryFor(state, key) {
    return state.plan[key] || null;
  }

  /* A day is one of:
       null                            — nothing planned
       {recipeId, servings, kind:'cook'}   — actually cooking
       {recipeId, servings, kind:'leftovers'} — eating a previous cook, buys nothing
       {kind:'out'}                    — eating out / skipping, buys nothing */

  function setMeal(state, key, recipeId, kind, servings) {
    // Planning a day again outlives any earlier clearing of it.
    delete state.tombstones['plan:' + key];
    state.plan[key] = {
      recipeId: recipeId || null,
      kind: kind || 'cook',
      servings: servings != null ? servings : (state.settings.household || 2),
      updatedAt: Date.now()
    };
    if (kind === 'out') state.plan[key].recipeId = null;
    return state.plan[key];
  }

  function clearMeal(state, key) {
    if (state.plan[key]) state.tombstones['plan:' + key] = Date.now();
    delete state.plan[key];
  }

  // Scale factor for a planned entry: how much of the recipe we are cooking.
  // Nonsense serving counts fall back to the recipe's own, because they reach
  // here from hand-edited files and old exports, and a single negative entry
  // would otherwise cancel out the rest of the week's shopping to zero.
  function scaleOf(recipe, entry) {
    if (!recipe || !recipe.servings) return 1;
    var want = entry && entry.servings;
    if (typeof want !== 'number' || !isFinite(want) || want <= 0) want = recipe.servings;
    return want / recipe.servings;
  }

  function weekKeys(startDate) {
    var keys = [];
    for (var i = 0; i < 7; i++) keys.push(U.toKey(U.addDays(startDate, i)));
    return keys;
  }

  /* --- shopping list ------------------------------------------------------
     Aggregates every 'cook' entry in the week. 'leftovers' and 'out' days
     contribute nothing, which is the main anti-overshopping lever: cooking a
     4-serving curry for two and marking the next day as leftovers buys one
     curry, not two. */

  function buildShoppingList(state, startDate) {
    var keys = weekKeys(startDate);
    var lines = {};   // lineKey -> line
    var meals = [];

    keys.forEach(function (key) {
      var entry = state.plan[key];
      if (!entry || entry.kind !== 'cook' || !entry.recipeId) return;
      var recipe = recipeById(state, entry.recipeId);
      if (!recipe) return;
      var scale = scaleOf(recipe, entry);
      meals.push({ key: key, recipe: recipe, entry: entry, scale: scale });

      recipe.ingredients.forEach(function (ing) {
        var lk = U.lineKey(ing.name, ing.unit);
        if (!lines[lk]) {
          lines[lk] = {
            key: lk,
            name: ing.name,
            unit: ing.unit,
            aisle: ing.aisle || 'Other',
            qty: 0,
            from: []
          };
        }
        var line = lines[lk];
        // Same reasoning as scaleOf: never let one bad row reduce a total.
        var add = (typeof ing.qty === 'number' && isFinite(ing.qty) && ing.qty > 0) ? ing.qty : 0;
        line.qty += add * scale;
        if (line.from.indexOf(recipe.name) < 0) line.from.push(recipe.name);
      });
    });

    var list = Object.keys(lines).map(function (k) { return lines[k]; });

    // Aisle order first (walk the shop once), then alphabetical inside it.
    list.sort(function (a, b) {
      var ai = U.AISLES.indexOf(a.aisle), bi = U.AISLES.indexOf(b.aisle);
      if (ai !== bi) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
      return a.name.localeCompare(b.name);
    });

    var byAisle = [];
    list.forEach(function (l) {
      var group = byAisle[byAisle.length - 1];
      if (!group || group.aisle !== l.aisle) {
        group = { aisle: l.aisle, lines: [] };
        byAisle.push(group);
      }
      group.lines.push(l);
    });

    return {
      startKey: U.toKey(startDate),
      meals: meals,
      lines: list,
      byAisle: byAisle
    };
  }

  /* --- week stats: the overshopping warnings ------------------------------ */

  function weekStats(state, startDate) {
    var keys = weekKeys(startDate);
    var cooks = 0, leftovers = 0, out = 0, empty = 0, reserve = 0, bigCooks = 0;
    var freshRisk = 0; // fresh produce bought for days late in the week

    keys.forEach(function (key, idx) {
      var e = state.plan[key];
      if (!e) { empty++; return; }
      if (e.kind === 'out') { out++; return; }
      if (e.kind === 'leftovers') { leftovers++; return; }
      var r = recipeById(state, e.recipeId);
      cooks++;
      if (!r) return;
      if (r.isReserve) reserve++;
      if (r.effort === 'big') bigCooks++;
      if (idx >= 4) {
        var hasFresh = r.ingredients.some(function (i) { return i.aisle === 'Produce'; });
        if (hasFresh) freshRisk++;
      }
    });

    return {
      cooks: cooks, leftovers: leftovers, out: out, empty: empty,
      reserve: reserve, bigCooks: bigCooks, freshRisk: freshRisk
    };
  }

  function warningsFor(state, startDate) {
    var s = weekStats(state, startDate);
    var w = [];
    if (s.empty >= 3) {
      w.push({ level: 'info', text: s.empty + ' days still open — the list only covers what you have planned.' });
    }
    if (s.reserve === 0 && s.cooks >= 5) {
      w.push({ level: 'warn', text: 'No reserve meal this week. Drop one in for the evening neither of you wants to cook.' });
    }
    if (s.bigCooks >= 3) {
      w.push({ level: 'warn', text: s.bigCooks + ' big cooks in one week — that is a lot of evenings in the kitchen.' });
    }
    if (s.freshRisk >= 3) {
      w.push({ level: 'warn', text: 'Fresh produce planned for ' + s.freshRisk + ' days late in the week. It may not survive from one shop.' });
    }
    if (s.cooks >= 6 && s.leftovers === 0) {
      w.push({ level: 'info', text: 'Every day is a fresh cook. Scaling one meal up and marking the next day as leftovers cuts the list.' });
    }
    return w;
  }

  /* --- auto-fill ---------------------------------------------------------- */

  // Fills the empty days of a month with a rotation that avoids repeating a
  // recipe within 6 days, keeps big cooks on Fri/Sat/Sun, and drops a reserve
  // meal into the middle of each week.
  function autoFill(state, monthDate, opts) {
    opts = opts || {};
    var pool = state.recipes.filter(function (r) { return !r.isReserve; });
    var reserves = state.recipes.filter(function (r) { return r.isReserve; });
    // Mark every recipe as a reserve meal and the pool is empty — filling with
    // reserves beats silently filling nothing.
    if (!pool.length) pool = reserves;
    if (!pool.length) return 0;

    var first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
    var last = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0);
    var recent = [];
    var filled = 0;
    var reserveDayOfWeek = 2; // Wednesday
    // Never let the no-repeat window swallow the whole pool, or every day falls
    // through to the unconstrained fallback and big cooks land on a Tuesday.
    var noRepeatWindow = Math.max(0, Math.min(6, pool.length - 1));

    for (var d = new Date(first); d <= last; d = U.addDays(d, 1)) {
      var key = U.toKey(d);
      if (state.plan[key] && !opts.overwrite) continue;

      var dow = (d.getDay() + 6) % 7;
      var isWeekend = dow >= 4;

      var pick = null;
      if (dow === reserveDayOfWeek && reserves.length) {
        pick = reserves[filled % reserves.length];
      } else {
        var effortOK = function (r) { return isWeekend || r.effort !== 'big'; };
        var fresh = function (r) { return recent.indexOf(r.id) < 0; };
        // Relax recency before effort: repeating a meal is a smaller annoyance
        // than a two-hour cook on a work night.
        var candidates = pool.filter(function (r) { return fresh(r) && effortOK(r); });
        if (!candidates.length) candidates = pool.filter(effortOK);
        if (!candidates.length) candidates = pool.filter(fresh);
        if (!candidates.length) candidates = pool;
        pick = candidates[Math.floor(Math.random() * candidates.length)];
      }

      setMeal(state, key, pick.id, 'cook', state.settings.household || 2);
      filled++;
      recent.push(pick.id);
      while (recent.length > noRepeatWindow) recent.shift();

      // A batch recipe that makes more than the household eats gets the next
      // day marked as leftovers automatically — the single biggest saving.
      var household = state.settings.household || 2;
      if (pick.servings > household && pick.tags.indexOf('batch') >= 0) {
        var next = U.addDays(d, 1);
        var nk = U.toKey(next);
        if (next <= last && (!state.plan[nk] || opts.overwrite)) {
          setMeal(state, nk, pick.id, 'leftovers', household);
          filled++;
          d = next;
        }
      }
    }
    return filled;
  }

  global.Logic = {
    recipeById: recipeById,
    entryFor: entryFor,
    setMeal: setMeal,
    clearMeal: clearMeal,
    scaleOf: scaleOf,
    weekKeys: weekKeys,
    buildShoppingList: buildShoppingList,
    weekStats: weekStats,
    warningsFor: warningsFor,
    autoFill: autoFill
  };
})(window);
