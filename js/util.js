/* Dates, units, formatting. Dates are handled as local-time 'YYYY-MM-DD'
   strings throughout — never as Date objects in storage — so a plan does not
   shift by a day when the file is opened in another timezone. */
(function (global) {
  'use strict';

  var AISLES = [
    'Produce',
    'Meat & Fish',
    'Dairy & Eggs',
    'Bakery',
    'Dry Goods',
    'Frozen',
    'Drinks',
    'Household',
    'Other'
  ];

  var EFFORT = {
    quick: { label: 'Quick', minutes: 20 },
    normal: { label: 'Normal', minutes: 40 },
    big: { label: 'Big cook', minutes: 75 }
  };

  var DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function toKey(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function fromKey(key) {
    var p = key.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function addDays(d, n) {
    var c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    c.setDate(c.getDate() + n);
    return c;
  }

  // Monday-based week start.
  function weekStart(d) {
    var day = (d.getDay() + 6) % 7;
    return addDays(d, -day);
  }

  function today() {
    var n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }

  function sameDay(a, b) { return toKey(a) === toKey(b); }

  function formatRange(start, end) {
    var sameMonth = start.getMonth() === end.getMonth();
    var s = start.getDate() + (sameMonth ? '' : ' ' + MONTH_NAMES[start.getMonth()].slice(0, 3));
    return s + ' – ' + end.getDate() + ' ' + MONTH_NAMES[end.getMonth()].slice(0, 3);
  }

  // Keeps quantities readable: 0.5 not 0.4999999, 250 not 250.0
  function round(n) {
    if (!isFinite(n)) return 0;
    if (n >= 100) return Math.round(n);
    if (n >= 10) return Math.round(n * 2) / 2;
    return Math.round(n * 100) / 100;
  }

  function fmtQty(n, unit) {
    var q = round(n);
    var str = (Math.abs(q - Math.round(q)) < 0.001) ? String(Math.round(q)) : String(q);
    if (!unit || unit === 'pcs') return str + (unit === 'pcs' ? '×' : '');
    return str + ' ' + unit;
  }

  // Merge key for the shopping list: 'tomato' and 'Tomatoes ' collapse together,
  // but only when the unit matches too (200 g flour + 2 pcs flour stay apart).
  function normName(name) {
    return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/e?s$/, '');
  }

  function lineKey(name, unit) {
    return normName(name) + '|' + (unit || '');
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        else if (attrs[k] != null && attrs[k] !== false) node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      if (c == null) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  global.U = {
    AISLES: AISLES, EFFORT: EFFORT, DAY_NAMES: DAY_NAMES, MONTH_NAMES: MONTH_NAMES,
    pad: pad, toKey: toKey, fromKey: fromKey, addDays: addDays, weekStart: weekStart,
    today: today, sameDay: sameDay, formatRange: formatRange,
    round: round, fmtQty: fmtQty,
    normName: normName, lineKey: lineKey, el: el
  };
})(window);
