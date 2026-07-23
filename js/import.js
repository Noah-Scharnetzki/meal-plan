/* Turning a recipe from the internet into one of ours.

   Two routes in, because a page opened straight from disk cannot fetch another
   site (the browser blocks it):
     1. URL  — only works when running through serve.js, which fetches the page
               and pulls out its schema.org Recipe data.
     2. Paste — works anywhere. Paste the ingredient list as text.

   Both routes end at the normal recipe editor with the fields pre-filled.
   Nothing is ever saved without being looked at: quantities, units and aisles
   are guessed, and guesses are wrong often enough to matter at the till. */
(function (global) {
  'use strict';

  var U = global.U;

  /* --- units -------------------------------------------------------------- */

  // Everything metric is normalised so the shopping list can merge lines.
  // Cups/oz/lb are left alone — converting them needs a density per ingredient.
  var UNITS = {
    g: 'g', gr: 'g', gram: 'g', grams: 'g', gramm: 'g',
    kg: { unit: 'g', factor: 1000 }, kilo: { unit: 'g', factor: 1000 }, kilogram: { unit: 'g', factor: 1000 },
    ml: 'ml', milliliter: 'ml', millilitre: 'ml',
    l: { unit: 'ml', factor: 1000 }, liter: { unit: 'ml', factor: 1000 }, litre: { unit: 'ml', factor: 1000 },
    cl: { unit: 'ml', factor: 10 }, dl: { unit: 'ml', factor: 100 },
    tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', el: 'tbsp',
    tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', tl: 'tsp',
    cup: 'cup', cups: 'cup',
    oz: 'oz', ounce: 'oz', ounces: 'oz',
    lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
    clove: 'pcs', cloves: 'pcs', piece: 'pcs', pieces: 'pcs',
    can: 'pcs', cans: 'pcs', tin: 'pcs', tins: 'pcs', jar: 'pcs', loaf: 'pcs',
    slice: 'pcs', slices: 'pcs', bunch: 'pcs', bunches: 'pcs',
    stalk: 'pcs', stalks: 'pcs', sprig: 'pcs', sprigs: 'pcs',
    pinch: 'pinch', handful: 'pcs', packet: 'pcs', pack: 'pcs',
    // German measures, so a card copied off Omas Rezept parses like any other
    dose: 'pcs', dosen: 'pcs', glas: 'pcs', packung: 'pcs', bund: 'pcs',
    zehe: 'pcs', zehen: 'pcs', scheibe: 'pcs', scheiben: 'pcs',
    'stück': 'pcs', stuck: 'pcs', prise: 'pinch', 'päckchen': 'pcs'
  };

  var VULGAR = {
    '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3,
    '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875
  };

  /* --- aisles ------------------------------------------------------------- */

  // First match wins, so the order of this list is the rule set.
  var AISLE_HINTS = [
    ['Frozen', ['frozen', 'ice cream']],
    ['Meat & Fish', ['chicken', 'beef', 'pork', 'lamb', 'mince', 'bacon', 'sausage', 'ham', 'turkey',
      'fish', 'salmon', 'tuna', 'shrimp', 'prawn', 'cod', 'anchov', 'chorizo', 'steak', 'veal', 'duck',
      'rindfleisch', 'hackfleisch', 'schwein', 'hähnchen', 'hahnchen', 'huhn', 'pute', 'lamm', 'speck',
      'schinken', 'wurst', 'lachs', 'thunfisch', 'garnelen', 'fisch', 'kabeljau', 'salami']],
    // 'egg' as a bare substring is safe in English but 'ei' is not in German
    // (Fleisch contains it), so only the full words are listed.
    ['Dairy & Eggs', ['milk', 'cream', 'butter', 'cheese', 'yogurt', 'yoghurt', 'egg', 'feta', 'parmesan',
      'mozzarella', 'ricotta', 'mascarpone', 'quark', 'halloumi', 'creme fraiche', 'crème fraîche',
      'milch', 'sahne', 'käse', 'kase', 'joghurt', 'eier', 'schmand',
      'vollmilch', 'magermilch', 'buttermilch', 'frischmilch', 'schlagsahne', 'sauerrahm']],
    ['Bakery', ['bread', 'baguette', 'tortilla', 'pita', 'bun', 'brioche', 'naan', 'roll', 'croissant',
      'brot', 'brötchen', 'brotchen', 'semmel', 'toast']],
    // 'pepper' on its own is the spice, not the vegetable — only the coloured
    // ones belong in Produce.
    ['Produce', ['onion', 'garlic', 'tomato', 'bell pepper', 'red pepper', 'green pepper', 'yellow pepper',
      'carrot', 'celery', 'potato', 'lemon', 'lime',
      'basil', 'parsley', 'cilantro', 'coriander', 'spinach', 'lettuce', 'salad', 'cucumber', 'mushroom',
      'apple', 'banana', 'ginger', 'avocado', 'broccoli', 'zucchini', 'courgette', 'aubergine', 'eggplant',
      'leek', 'cabbage', 'kale', 'scallion', 'shallot', 'chili', 'chilli', 'rocket', 'arugula', 'thyme',
      'rosemary', 'mint', 'dill', 'sage', 'pumpkin', 'squash', 'cauliflower', 'asparagus', 'berry', 'orange',
      'zwiebel', 'knoblauch', 'tomate', 'paprika', 'karotte', 'möhre', 'mohre', 'sellerie', 'kartoffel',
      'zitrone', 'limette', 'petersilie', 'basilikum', 'schnittlauch', 'spinat', 'salat', 'gurke', 'pilz',
      'champignon', 'apfel', 'ingwer', 'brokkoli', 'lauch', 'kohl', 'rucola', 'kräuter', 'krauter', 'beeren']],
    // 'wein' is too short to match inside a compound, and too risky to loosen
    // (Schwein), so the drinkable compounds are spelled out.
    ['Drinks', ['wine', 'beer', 'juice', 'cola', 'sparkling water', 'wein', 'bier', 'saft',
      'rotwein', 'weißwein', 'weisswein', 'weinbrand', 'vodka', 'wodka']],
    ['Household', ['foil', 'baking paper', 'parchment', 'cling film', 'napkin', 'alufolie', 'backpapier']]
  ];

  // Shelf-stable regardless of what it is made of. Checked against the original
  // line as well as the cleaned name, because "1 (28 oz) can crushed tomatoes"
  // loses its "can" when that word is eaten as the unit — and tinned tomatoes
  // in the vegetable aisle is a wasted lap of the shop.
  // Anything powdered, dried or in a tin, plus the plant "milks" that live on a
  // shelf rather than in the fridge — checked before everything else so
  // Paprikapulver does not read as a vegetable and Kokosmilch not as dairy.
  var SHELF_STABLE = /(tinned|canned|cans?\b|tins?\b|jarred|jars?\b|dried|passata|pur[eé]e|pulver|getrocknet|dose|konserve|tomatenmark|tomato paste|(pepper|chill?i) flakes|(kokos|mandel|soja|hafer)milch|(coconut|almond|soy|oat) milk)/;
  var FROZEN = /(frozen|tiefk[üu]hl|gefroren|\btk[- ])/;

  /* Matching has to satisfy two opposing cases:
       - short keywords must not match mid-word — plain substring matching put
         Champignons in Meat & Fish, because "cHAMpignons" contains "ham";
       - German compounds bury the keyword in the middle of one word, so
         Frühlingszwiebel and Rotwein need a mid-word match to be found at all.
     Keywords of 7+ characters are specific enough to match anywhere; shorter
     ones must sit at a word start. Prefixes still count, so "tomate" catches
     "Tomaten" and "pute" catches "Putenbrust". */
  var LOOSE_MIN = 7;

  function escapeRe(k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  var AISLE_RULES = AISLE_HINTS.map(function (row) {
    var short = row[1].filter(function (k) { return k.length < LOOSE_MIN; }).map(escapeRe);
    var long = row[1].filter(function (k) { return k.length >= LOOSE_MIN; }).map(escapeRe);
    return {
      aisle: row[0],
      bounded: short.length ? new RegExp('\\b(' + short.join('|') + ')') : null,
      loose: long.length ? new RegExp('(' + long.join('|') + ')') : null
    };
  });

  function guessAisle(name, raw) {
    var n = String(name || '').toLowerCase();
    var hay = (String(raw || '') + ' ' + n).toLowerCase();
    if (FROZEN.test(hay)) return 'Frozen';
    if (SHELF_STABLE.test(hay)) return 'Dry Goods';
    for (var i = 0; i < AISLE_RULES.length; i++) {
      var r = AISLE_RULES[i];
      if ((r.loose && r.loose.test(n)) || (r.bounded && r.bounded.test(n))) return r.aisle;
    }
    return 'Dry Goods'; // pasta, rice, flour, oil, spices, tins — the big bucket
  }

  /* --- one ingredient line ------------------------------------------------ */

  function parseNumber(raw) {
    if (!raw) return null;
    var s = raw.trim();
    var total = 0, matched = false;

    // vulgar fractions, possibly attached to a whole number: "1½"
    Object.keys(VULGAR).forEach(function (ch) {
      if (s.indexOf(ch) >= 0) { total += VULGAR[ch]; s = s.replace(ch, ' '); matched = true; }
    });
    // "1 1/2" or "1/2"
    var frac = s.match(/(\d+)\s*\/\s*(\d+)/);
    if (frac) { total += (+frac[1]) / (+frac[2]); s = s.replace(frac[0], ' '); matched = true; }
    // ranges: "2-3 onions" -> take the lower end, we would rather under-buy
    s = s.replace(/(\d)\s*[-–]\s*\d+/, '$1');
    // plain number, comma or dot decimal
    var num = s.match(/\d+(?:[.,]\d+)?/);
    if (num) { total += parseFloat(num[0].replace(',', '.')); matched = true; }

    return matched ? total : null;
  }

  function unitOf(token) {
    var k = String(token || '').toLowerCase().replace(/[^a-zäöüß]/g, '');
    return Object.prototype.hasOwnProperty.call(UNITS, k) ? UNITS[k] : null;
  }

  // Recipe sites emit doubled brackets — "((rigatoni is also a fave))" — and a
  // single pass of \([^)]*\) strips the inner group only, leaving an orphan ")"
  // welded to the name. Remove innermost groups until none are left, then sweep
  // up any bracket that never had a partner.
  function stripBrackets(s) {
    var prev;
    do { prev = s; s = s.replace(/\([^()]*\)/g, ' '); } while (s !== prev);
    return s.replace(/[()[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // "500g / 1 lb penne" and "50g / 1 loosely packed cup parmesan" state one
  // amount twice. The first became qty+unit already, so drop the alternative:
  // everything through its unit word. Without this the imperial half survives
  // as the ingredient name.
  function dropAltMeasure(rest) {
    if (rest.charAt(0) !== '/') return rest;
    var tokens = rest.slice(1).trim().split(' ');
    for (var i = 0; i < tokens.length && i < 6; i++) {
      if (unitOf(tokens[i])) return tokens.slice(i + 1).join(' ').trim();
    }
    return rest.slice(1).trim().replace(/^[\d.,/]+\s*/, '');
  }

  // Stacked descriptors: "freshly grated parmesan" needs two passes to reach
  // the word you actually buy. 'ground' is deliberately absent — "ground beef"
  // is not "beef".
  var LEAD_NOISE = /^(large|small|medium|big|ripe|whole|freshly|finely|roughly|coarsely|gro[ßs]e[rn]?|kleine[rn]?|frische[rn]?|minced|chopped|diced|sliced|grated|crushed|shredded|peeled|gehackte[rn]?|ger[iä]ebene[rn]?)\s+/i;
  var TRAILING_UNIT = /\s+(cloves?|slices?|sprigs?|stalks?|zehen?|scheiben?)$/i;

  function parseIngredientLine(line) {
    var raw = String(line || '').trim();
    if (!raw) return null;

    var text = raw.replace(/\s+/g, ' ').trim();

    // leading quantity: digits, fractions, vulgar fractions
    var qtyMatch = text.match(/^[\d.,/\s¼½¾⅓⅔⅕⅖⅗⅘⅛⅜⅝⅞-]+/);
    var qty = qtyMatch ? parseNumber(qtyMatch[0]) : null;
    var rest = qtyMatch ? text.slice(qtyMatch[0].length).trim() : text;

    // unit is the next word, if we recognise it
    var unit = '';
    function takeUnit() {
      if (unit) return;
      var m = rest.match(/^([a-zA-Zäöüß.]+)\b\.?/);
      if (!m) return;
      var mapped = unitOf(m[1]);
      if (!mapped) return;
      if (typeof mapped === 'string') unit = mapped;
      else { unit = mapped.unit; if (qty != null) qty = qty * mapped.factor; }
      rest = rest.slice(m[0].length).trim();
    }
    takeUnit();

    // "1/2 cup (140g / 4.5 oz) tomato paste" — a bracketed gram weight is worth
    // more at the shop than half a cup, so it wins. Read before brackets go.
    var metric = rest.match(/^\(\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i);
    if (metric) {
      var mq = parseFloat(metric[1].replace(',', '.'));
      var mu = unitOf(metric[2]);
      if (typeof mu === 'string') { qty = mq; unit = mu; }
      else if (mu) { qty = mq * mu.factor; unit = mu.unit; }
    }

    rest = stripBrackets(rest);
    rest = dropAltMeasure(rest);
    rest = rest.replace(/^[+*&]\s*/, '').trim();   // "1/2 cup+ pasta water"
    // "1 (28 ounce) can crushed tomatoes" hides the real unit behind a bracket,
    // so look again now that the brackets are gone.
    takeUnit();

    // "of" survives "a pinch of salt"; prep notes after a comma are dropped
    rest = rest.replace(/^of\s+/i, '').split(',')[0].trim();
    rest = rest.replace(/\s+(chopped|minced|diced|sliced|grated|crushed|finely.*|roughly.*|to taste)$/i, '').trim();
    while (LEAD_NOISE.test(rest)) rest = rest.replace(LEAD_NOISE, '').trim();
    rest = rest.replace(TRAILING_UNIT, '').trim();   // "garlic cloves" -> "garlic"

    if (!rest) return null;
    if (qty == null && unit) qty = 1;                // "Pinch black pepper"

    var name = rest.charAt(0).toUpperCase() + rest.slice(1);
    return {
      name: name,
      qty: qty != null ? U.round(qty) : 0,
      unit: unit || 'pcs',
      aisle: guessAisle(name, raw)
    };
  }

  function parseIngredientBlock(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(function (l) { return l.replace(/^[-*•▢]\s*/, '').trim(); })
      .filter(Boolean)
      .map(parseIngredientLine)
      .filter(Boolean);
  }

  /* --- schema.org helpers (shared with the server response) --------------- */

  // Days count: dropping them turns an overnight marinade into a 2½ hour
  // weeknight recipe, which is exactly the wrong thing to mislead a planner on.
  function parseDuration(iso) {
    if (!iso) return null;
    var m = String(iso).match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/);
    if (!m) return null;
    var mins = (+(m[1] || 0)) * 1440 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
    return mins || null;
  }

  function parseYield(y) {
    if (y == null) return null;
    if (Array.isArray(y)) y = y[0];
    var n = parseNumber(String(y));
    return n && n > 0 && n < 50 ? Math.round(n) : null;
  }

  // Turns whatever the server found into the shape the editor wants.
  function normalizeRecipe(data) {
    var ings = (data.ingredients || []).map(parseIngredientLine).filter(Boolean);
    return {
      id: null,
      name: (data.name || '').trim() || 'Imported recipe',
      servings: parseYield(data.servings) || 2,
      minutes: parseDuration(data.totalTime) || data.minutes || 30,
      effort: 'normal',
      isReserve: false,
      tags: [],
      notes: data.url ? 'From ' + data.url : '',
      ingredients: ings
    };
  }

  global.Importer = {
    parseIngredientLine: parseIngredientLine,
    parseIngredientBlock: parseIngredientBlock,
    normalizeRecipe: normalizeRecipe,
    guessAisle: guessAisle,
    parseNumber: parseNumber,
    parseDuration: parseDuration,
    parseYield: parseYield
  };
})(window);
