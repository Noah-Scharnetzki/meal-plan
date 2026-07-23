/* Month grid + reserve pool. Days accept a drop from the reserve panel or the
   recipe list; clicking one opens the day editor. */
(function (global) {
  'use strict';

  var U = global.U, L = global.Logic, Modal = global.Modal;
  var cursor = null; // first of the displayed month

  function monthOf(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }

  function ensureCursor() {
    if (!cursor) cursor = monthOf(U.today());
    return cursor;
  }

  /* --- day editor --------------------------------------------------------- */

  function openDayEditor(key) {
    var state = Store.get();
    var entry = state.plan[key] || null;
    var date = U.fromKey(key);
    var title = U.DAY_NAMES[(date.getDay() + 6) % 7] + ', ' + date.getDate() + ' ' + U.MONTH_NAMES[date.getMonth()];

    var selected = entry ? entry.recipeId : null;
    var kind = entry ? entry.kind : 'cook';
    var servings = entry ? entry.servings : (state.settings.household || 2);

    var recipeSel = U.el('select', {}, [U.el('option', { value: '', text: '— nothing planned —' })]);
    state.recipes.slice().sort(function (a, b) {
      if (a.isReserve !== b.isReserve) return a.isReserve ? 1 : -1;
      return a.name.localeCompare(b.name);
    }).forEach(function (r) {
      recipeSel.appendChild(U.el('option', {
        value: r.id,
        text: (r.isReserve ? '🛟 ' : '') + r.name + ' · ' + U.EFFORT[r.effort].label,
        selected: r.id === selected
      }));
    });

    var kindSel = U.el('select', {}, [
      U.el('option', { value: 'cook', text: 'Cooking it', selected: kind === 'cook' }),
      U.el('option', { value: 'leftovers', text: 'Leftovers (buys nothing)', selected: kind === 'leftovers' }),
      U.el('option', { value: 'out', text: 'Eating out / skipping', selected: kind === 'out' })
    ]);

    var servIn = U.el('input', { type: 'number', min: '1', max: '12', step: '1', value: String(servings) });

    var hint = U.el('p', { class: 'small muted', style: 'margin:0' });
    function refreshHint() {
      var r = L.recipeById(state, recipeSel.value);
      if (!r) { hint.textContent = ''; return; }
      var scale = (+servIn.value || r.servings) / r.servings;
      var parts = r.ingredients.map(function (i) {
        return U.fmtQty(i.qty * scale, i.unit) + ' ' + i.name;
      });
      hint.textContent = kindSel.value === 'cook'
        ? 'Adds to the list: ' + parts.join(', ')
        : 'Adds nothing to the shopping list.';
    }
    recipeSel.addEventListener('change', refreshHint);
    servIn.addEventListener('input', refreshHint);
    kindSel.addEventListener('change', refreshHint);
    refreshHint();

    var sections = [
      U.el('label', { class: 'field' }, [U.el('span', { text: 'Meal' }), recipeSel]),
      U.el('div', { class: 'row' }, [
        U.el('label', { class: 'field', style: 'flex:2' }, [U.el('span', { text: 'How it counts' }), kindSel]),
        U.el('label', { class: 'field', style: 'flex:1' }, [U.el('span', { text: 'Servings' }), servIn])
      ]),
      hint
    ];

    var buttons = [];
    if (entry) {
      buttons.push({ label: 'Clear day', kind: 'danger', onClick: function (c) {
        Store.mutate(function (s) { L.clearMeal(s, key); });
        c();
      }});
    }
    buttons.push('spacer', { label: 'Cancel' }, {
      label: 'Save', kind: 'primary', onClick: function (c) {
        Store.mutate(function (s) {
          if (!recipeSel.value && kindSel.value !== 'out') {
            L.clearMeal(s, key);
            return null;
          }
          return L.setMeal(s, key, recipeSel.value || null, kindSel.value, Math.max(1, +servIn.value || 2));
        });
        c();
      }
    });

    Modal.open(title, sections, buttons);
  }

  /* --- rendering ---------------------------------------------------------- */

  function mealNode(state, entry) {
    if (entry.kind === 'out') {
      return U.el('div', { class: 'meal out' }, [U.el('span', { class: 'mname', text: 'Eating out' })]);
    }
    var r = L.recipeById(state, entry.recipeId);
    if (!r) {
      return U.el('div', { class: 'meal out' }, [U.el('span', { class: 'mname', text: '(deleted recipe)' })]);
    }
    var cls = 'meal' + (entry.kind === 'leftovers' ? ' leftovers' : (r.isReserve ? ' is-reserve' : ''));
    var meta = [];
    if (entry.kind === 'leftovers') meta.push('leftovers');
    else {
      meta.push(r.minutes + ' min');
      if (r.isReserve) meta.push('reserve');
      if (entry.servings !== r.servings) meta.push(entry.servings + ' srv');
    }
    return U.el('div', { class: cls }, [
      U.el('span', { class: 'mname', text: r.name }),
      U.el('div', { class: 'mmeta', text: meta.join(' · ') })
    ]);
  }

  function dayCell(state, date, inMonth, todayKey) {
    var key = U.toKey(date);
    var entry = state.plan[key];
    var cls = 'day' + (inMonth ? '' : ' other-month') + (key === todayKey ? ' today' : '');

    var cell = U.el('div', {
      class: cls,
      'data-key': key,
      tabindex: '0',
      role: 'button',
      'aria-label': key + (entry ? '' : ', empty'),
      onClick: function () { openDayEditor(key); },
      onKeydown: function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDayEditor(key); }
      }
    }, [
      U.el('div', { class: 'dnum', text: String(date.getDate()) }),
      // Shown only in the mobile day-list layout, where a bare number has no
      // column header to give it meaning.
      U.el('div', { class: 'dlabel', text: U.DAY_NAMES[(date.getDay() + 6) % 7] + ' ' + date.getDate() })
    ]);

    if (entry) cell.appendChild(mealNode(state, entry));
    else cell.appendChild(U.el('div', { class: 'day-empty muted small', text: 'Nothing planned' }));

    cell.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      cell.classList.add('drop-target');
    });
    cell.addEventListener('dragleave', function () { cell.classList.remove('drop-target'); });
    cell.addEventListener('drop', function (e) {
      e.preventDefault();
      cell.classList.remove('drop-target');
      var id = e.dataTransfer.getData('text/recipe-id');
      if (!id) return;
      Store.mutate(function (s) {
        return L.setMeal(s, key, id, 'cook', s.settings.household || 2);
      });
    });

    return cell;
  }

  function renderReservePanel(state) {
    var reserves = state.recipes.filter(function (r) { return r.isReserve; });
    var items = reserves.length ? reserves.map(function (r) {
      // Click as well as drag: touch screens have no drag-and-drop, so on a
      // phone the pool would otherwise be dead weight.
      var node = U.el('div', {
        class: 'reserve-item', draggable: 'true', tabindex: '0', role: 'button',
        title: 'Drag onto a day, or click to pick one',
        onClick: function () { global.RecipesView.planPicker(r); },
        onKeydown: function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); global.RecipesView.planPicker(r); }
        }
      }, [
        U.el('div', { class: 'rname', text: r.name }),
        U.el('div', { class: 'rmeta', text: r.minutes + ' min · ' + r.ingredients.length + ' ingredients' })
      ]);
      node.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('text/recipe-id', r.id);
        e.dataTransfer.effectAllowed = 'copy';
      });
      return node;
    }) : [U.el('p', { class: 'small muted', style: 'margin:0', text: 'No reserve meals yet. Mark a recipe as “reserve” in the Recipes tab.' })];

    var ws = U.weekStart(U.today());
    var stats = L.weekStats(state, ws);

    return U.el('aside', { class: 'reserve-panel' }, [
      U.el('div', { class: 'card' }, [
        U.el('h3', { text: '🛟 Reserve meals' }),
        U.el('p', { class: 'small muted', style: 'margin:0 0 9px', text: 'For the evenings neither of you wants to cook. Drag one onto any day.' })
      ].concat(items)),
      U.el('div', { class: 'card' }, [
        U.el('h3', { text: 'This week' }),
        U.el('div', { style: 'margin-top:6px' }, [
          U.el('div', { class: 'stat-line' }, [U.el('span', { text: 'Cooking' }), U.el('b', { text: String(stats.cooks) })]),
          U.el('div', { class: 'stat-line' }, [U.el('span', { text: 'Leftover days' }), U.el('b', { text: String(stats.leftovers) })]),
          U.el('div', { class: 'stat-line' }, [U.el('span', { text: 'Reserve used' }), U.el('b', { text: String(stats.reserve) })]),
          U.el('div', { class: 'stat-line' }, [U.el('span', { text: 'Open days' }), U.el('b', { text: String(stats.empty) })])
        ])
      ])
    ]);
  }

  function render(container) {
    var state = Store.get();
    var month = ensureCursor();
    var todayKey = U.toKey(U.today());

    var first = new Date(month.getFullYear(), month.getMonth(), 1);
    var gridStart = U.weekStart(first);
    var last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    var cells = [];
    for (var d = new Date(gridStart); d <= last || cells.length % 7 !== 0; d = U.addDays(d, 1)) {
      cells.push(dayCell(state, d, d.getMonth() === month.getMonth(), todayKey));
      if (cells.length > 42) break;
    }

    var head = U.el('div', { class: 'month-head no-print' }, [
      U.el('button', { class: 'btn sm', text: '‹', 'aria-label': 'Previous month', onClick: function () {
        cursor = new Date(month.getFullYear(), month.getMonth() - 1, 1); App.render();
      }}),
      U.el('h2', { text: U.MONTH_NAMES[month.getMonth()] + ' ' + month.getFullYear() }),
      U.el('button', { class: 'btn sm', text: '›', 'aria-label': 'Next month', onClick: function () {
        cursor = new Date(month.getFullYear(), month.getMonth() + 1, 1); App.render();
      }}),
      U.el('button', { class: 'btn sm ghost', text: 'Today', onClick: function () {
        cursor = monthOf(U.today()); App.render();
      }}),
      U.el('div', { class: 'spacer' }),
      U.el('button', { class: 'btn sm', text: 'Fill empty days', onClick: function () {
        Modal.confirm('Fill empty days',
          'Auto-fill every unplanned day this month: no recipe twice within six days, big cooks kept to the weekend, a reserve meal each Wednesday, and leftovers planned after batch meals. Days you already planned stay as they are.',
          function () {
            var n = 0;
            Store.mutate(function (s) { n = L.autoFill(s, month, {}); });
            App.toast(n + ' days filled');
          }, 'Fill');
      }}),
      U.el('button', { class: 'btn sm ghost danger', text: 'Clear month', onClick: function () {
        Modal.confirm('Clear month',
          'Remove every planned meal in ' + U.MONTH_NAMES[month.getMonth()] + '. Your recipes are not touched.',
          function () {
            Store.mutate(function (s) {
              var lastD = new Date(month.getFullYear(), month.getMonth() + 1, 0);
              for (var dd = new Date(month.getFullYear(), month.getMonth(), 1); dd <= lastD; dd = U.addDays(dd, 1)) {
                L.clearMeal(s, U.toKey(dd));
              }
            });
          }, 'Clear');
      }})
    ]);

    container.innerHTML = '';
    container.appendChild(U.el('div', { class: 'plan-layout' }, [
      U.el('div', {}, [
        head,
        U.el('div', { class: 'dow-row' }, U.DAY_NAMES.map(function (n) { return U.el('div', { text: n }); })),
        U.el('div', { class: 'grid' }, cells)
      ]),
      renderReservePanel(state)
    ]));
  }

  global.PlanView = { render: render, openDayEditor: openDayEditor };
})(window);
