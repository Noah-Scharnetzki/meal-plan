/* Local server for Meal Plan: `node serve.js`, then open http://localhost:5173.
   Serves the app, and adds the one thing a page opened from disk cannot do —
   fetch a recipe page from the web (browsers block cross-site requests, so the
   fetch has to happen out here). */
var http = require('http');
var https = require('https');
var fs = require('fs');
var path = require('path');

var TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
var ROOT = __dirname;
var PORT = process.env.PORT || 5173;

/* --- recipe fetching ----------------------------------------------------- */

// This endpoint fetches whatever URL it is handed, so keep it pointed at the
// public web only: no loopback, no LAN, no cloud metadata endpoints.
function isPublicHttpUrl(target) {
  var u;
  try { u = new URL(target); } catch (e) { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  var h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0') return false;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
  if (/^(fc|fd|fe80)/.test(h)) return false;
  return true;
}

function fetchPage(target, depth, cb) {
  if (depth > 4) return cb(new Error('too many redirects'));
  if (!isPublicHttpUrl(target)) return cb(new Error('blocked url'));

  var lib = target.indexOf('https:') === 0 ? https : http;
  var req = lib.get(target, {
    headers: {
      // Plenty of recipe sites return a stub page without a browser-ish UA.
      'User-Agent': 'Mozilla/5.0 (compatible; MealPlan/1.0; +local)',
      'Accept': 'text/html,application/xhtml+xml'
    },
    timeout: 12000
  }, function (res) {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      var next;
      // A redirect can point anywhere, including back at the LAN — resolving it
      // here means isPublicHttpUrl re-checks the new target on the next hop.
      try { next = new URL(res.headers.location, target).href; }
      catch (e) { return cb(new Error('bad redirect')); }
      return fetchPage(next, depth + 1, cb);
    }
    if (res.statusCode !== 200) {
      res.resume();
      var e = new Error('site returned ' + res.statusCode);
      // Plenty of big recipe sites refuse anything that is not a real browser,
      // and they do it intermittently — the same URL can work and then not.
      e.blocked = res.statusCode === 403 || res.statusCode === 401 || res.statusCode === 429;
      return cb(e);
    }
    var chunks = [], size = 0;
    res.on('data', function (c) {
      size += c.length;
      if (size > 4e6) { req.destroy(); return cb(new Error('page too large')); }
      chunks.push(c);
    });
    res.on('end', function () { cb(null, Buffer.concat(chunks).toString('utf8')); });
  });
  req.on('timeout', function () { req.destroy(); cb(new Error('timed out')); });
  req.on('error', function (e) { cb(e); });
}

function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d); });
}

// Walks whatever JSON-LD the page ships (single object, array, or @graph) and
// returns the first thing that calls itself a Recipe.
function findRecipe(node, seen) {
  if (!node || typeof node !== 'object') return null;
  if (seen.indexOf(node) >= 0) return null;
  seen.push(node);

  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) {
      var hit = findRecipe(node[i], seen);
      if (hit) return hit;
    }
    return null;
  }
  var type = node['@type'];
  var types = Array.isArray(type) ? type : [type];
  if (types.indexOf('Recipe') >= 0) return node;
  if (node['@graph']) return findRecipe(node['@graph'], seen);
  return null;
}

function extractRecipe(html, sourceUrl) {
  var re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var parsed;
    try { parsed = JSON.parse(decodeEntities(m[1].trim())); } catch (e) { continue; }
    var recipe = findRecipe(parsed, []);
    if (!recipe) continue;

    var ings = recipe.recipeIngredient || recipe.ingredients || [];
    if (!Array.isArray(ings)) ings = [ings];
    ings = ings.map(function (x) { return decodeEntities(String(x)).replace(/\s+/g, ' ').trim(); })
      .filter(Boolean);
    if (!ings.length) continue;

    return {
      name: decodeEntities(String(recipe.name || '')).trim(),
      servings: recipe.recipeYield != null ? recipe.recipeYield : null,
      totalTime: recipe.totalTime || recipe.cookTime || null,
      ingredients: ings,
      url: sourceUrl
    };
  }
  return null;
}

function handleRecipeApi(req, res, query) {
  function send(code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  }
  var target = query.url;
  if (!target) return send(400, { ok: false, error: 'No URL given.' });
  if (!isPublicHttpUrl(target)) {
    return send(400, { ok: false, error: 'That needs to be a public http(s) address.' });
  }
  fetchPage(target, 0, function (err, html) {
    if (err) {
      return send(502, {
        ok: false,
        error: err.blocked
          ? 'That site blocks automated fetching. Open it in your browser, copy the ingredient list, and paste it below.'
          : 'Could not load the page: ' + err.message
      });
    }
    var recipe = extractRecipe(html, target);
    if (!recipe) {
      return send(422, {
        ok: false,
        error: 'That page has no machine-readable recipe. Copy the ingredient list and paste it instead.'
      });
    }
    send(200, { ok: true, recipe: recipe });
  });
}

/* --- static files -------------------------------------------------------- */

http.createServer(function (req, res) {
  // Parsed against a dummy base purely to split path from query — req.url is
  // always a path, never absolute.
  var parsed = new URL(req.url, 'http://localhost');
  var rel;
  try { rel = decodeURIComponent(parsed.pathname); }
  catch (e) { res.writeHead(400); return res.end('bad request'); }

  if (rel === '/api/recipe') {
    return handleRecipeApi(req, res, { url: parsed.searchParams.get('url') });
  }

  if (rel === '/') rel = '/index.html';
  var file = path.join(ROOT, rel);
  if (file.indexOf(ROOT) !== 0) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, function (err, buf) {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {
      'Content-Type': (TYPES[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(buf);
  });
}).listen(PORT, '127.0.0.1', function () {
  console.log('Meal Plan running at http://localhost:' + PORT);
  console.log('Recipe-from-URL import is available while this is running.');
});
