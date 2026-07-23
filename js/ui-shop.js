/* Weekly shopping list: aggregated across the week's meals, aisle-ordered,
   tickable, with the warnings that keep the trip honest. */
(function (global) {
  'use strict';

  var U = global.U, L = global.Logic, Modal = global.Modal;
  var weekCursor = null;

  function ensureWeek() {
    if (!weekCursor) weekCursor = U.weekStart(U.today());
    return weekCursor;
  }

  function boughtSet(state, startKey) {
    if (!state.bought[startKey]) state.bought[startKey] = {};
    return state.bought[startKey];
  }

  function renderLine(state, startKey, line) {
    var bought = state.bought[startKey] || {};
    var done = !!bought[line.key];

    var cb = U.el('input', {
      type: 'checkbox',
      checked: done,
      'aria-label': line.name,
      onChange: function () {
        Store.mutate(function (s) {
          var b = boughtSet(s, startKey);
          if (cb.checked) b[line.key] = true; else delete b[line.key];
        });
      }
    });

    return U.el('div', { class: 'line' + (done ? ' done' : '') }, [
      cb,
      U.el('div', { class: 'lname' }, [
        U.el('span', { text: line.name }),
        U.el('small', { text: line.from.join(', ') })
      ]),
      U.el('div', { class: 'lqty', text: U.fmtQty(line.qty, line.unit) })
    ]);
  }

  function render(container) {
    var state = Store.get();
    var start = ensureWeek();
    var end = U.addDays(start, 6);
    var startKey = U.toKey(start);
    var list = L.buildShoppingList(state, start);
    var warnings = L.warningsFor(state, start);
    var stats = L.weekStats(state, start);

    var head = U.el('div', { class: 'month-head no-print' }, [
      U.el('button', { class: 'btn sm', text: '‹', 'aria-label': 'Previous week', onClick: function () {
        weekCursor = U.addDays(start, -7); App.render();
      }}),
      U.el('h2', { text: U.formatRange(start, end) }),
      U.el('button', { class: 'btn sm', text: '›', 'aria-label': 'Next week', onClick: function () {
        weekCursor = U.addDays(start, 7); App.render();
      }}),
      U.el('button', { class: 'btn sm ghost', text: 'This week', onClick: function () {
        weekCursor = U.weekStart(U.today()); App.render();
      }}),
      U.el('div', { class: 'spacer' }),
      U.el('button', { class: 'btn sm', text: 'Print', onClick: function () { global.print(); } }),
      U.el('button', { class: 'btn sm', text: 'Copy', onClick: function () { copyList(state, list, start, end); } })
    ]);

    var body;
    if (!list.lines.length) {
      body = U.el('div', { class: 'card', style: 'padding:26px;text-align:center' }, [
        U.el('p', { class: 'muted', style: 'margin:0',
          text: 'Nothing planned for this week yet — plan some meals in the Month tab and the list builds itself.' })
      ]);
    } else {
      body = U.el('div', { class: 'card', style: 'padding:14px 12px' }, list.byAisle.map(function (g) {
        return U.el('div', { class: 'aisle' }, [
          U.el('h3', { text: g.aisle })
        ].concat(g.lines.map(function (l) { return renderLine(state, startKey, l); })));
      }));
    }

    /* --- sidebar --- */

    var sideCards = [];
    var bought = state.bought[startKey] || {};
    var left = list.lines.filter(function (l) { return !bought[l.key]; }).length;

    sideCards.push(U.el('div', { class: 'card', style: 'padding:13px' }, [
      U.el('h3', { style: 'margin:0 0 6px;font-size:15px', text: 'This trip' }),
      U.el('div', { style: 'font-size:26px;font-weight:650;letter-spacing:-.02em',
        text: left + ' left' }),
      U.el('div', { class: 'small muted',
        text: left === list.lines.length
          ? list.lines.length + ' items to buy'
          : 'of ' + list.lines.length + ' items' }),
      U.el('div', { class: 'stat-line', style: 'margin-top:9px;border-top:1px solid var(--border);padding-top:8px' }, [
        U.el('span', { text: 'Meals covered' }), U.el('b', { text: String(list.meals.length) })
      ]),
      U.el('div', { class: 'stat-line' }, [
        U.el('span', { text: 'Leftover days' }), U.el('b', { text: String(stats.leftovers) })
      ]),
      U.el('div', { class: 'stat-line' }, [
        U.el('span', { text: 'Open days' }), U.el('b', { text: String(stats.empty) })
      ])
    ]));

    if (warnings.length) {
      sideCards.push(U.el('div', { class: 'no-print' }, warnings.map(function (w) {
        return U.el('div', { class: 'warn-box ' + w.level, text: w.text });
      })));
    }

    var mealList = list.meals.length ? U.el('div', { class: 'card', style: 'padding:13px' }, [
      U.el('h3', { style: 'margin:0 0 7px;font-size:15px', text: 'Cooking this week' })
    ].concat(list.meals.map(function (m) {
      var d = U.fromKey(m.key);
      return U.el('div', { class: 'stat-line' }, [
        U.el('span', {}, [
          U.el('b', { text: U.DAY_NAMES[(d.getDay() + 6) % 7] + ' ' }),
          U.el('span', { class: 'muted', text: m.recipe.name })
        ])
      ]);
    }))) : null;
    if (mealList) sideCards.push(mealList);

    container.innerHTML = '';
    container.appendChild(head);
    container.appendChild(U.el('div', { class: 'shop-layout' }, [
      body,
      U.el('aside', { style: 'display:flex;flex-direction:column;gap:12px' }, sideCards)
    ]));
  }

  function copyList(state, list, start, end) {
    var text = 'Shopping — ' + U.formatRange(start, end) + '\n\n';
    list.byAisle.forEach(function (g) {
      text += g.aisle.toUpperCase() + '\n';
      g.lines.forEach(function (l) {
        text += '  [ ] ' + U.fmtQty(l.qty, l.unit) + '  ' + l.name + '\n';
      });
      text += '\n';
    });
    text += list.lines.length + ' items · ' + list.meals.length + ' meals';

    if (global.navigator.clipboard && global.navigator.clipboard.writeText) {
      global.navigator.clipboard.writeText(text).then(function () {
        App.toast('List copied');
      }, function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }

  // file:// pages often have no clipboard permission — show the text to copy by hand.
  function fallbackCopy(text) {
    var ta = U.el('textarea', { rows: '14', style: 'font-family:monospace;font-size:12px' });
    ta.value = text;
    Modal.open('Copy the list', [
      U.el('p', { class: 'small muted', style: 'margin:0', text: 'Clipboard access is blocked here — select all and copy.' }),
      ta
    ], ['spacer', { label: 'Done', kind: 'primary' }]);
    ta.select();
  }

  global.ShopView = { render: render };
})(window);
