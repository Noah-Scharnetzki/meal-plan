/* Recipe library + the recipe editor, and the pantry view. */
(function (global) {
  'use strict';

  var U = global.U, L = global.Logic, Modal = global.Modal;
  var filter = 'all';
  var search = '';

  /* --- recipe editor ------------------------------------------------------ */

  function ingredientRow(ing, onRemove) {
    var nameIn = U.el('input', { type: 'text', value: ing.name || '', placeholder: 'Ingredient' });
    var qtyIn = U.el('input', { type: 'number', step: '0.01', min: '0', value: String(ing.qty || 0) });
    var unitIn = U.el('input', { type: 'text', value: ing.unit || 'g', placeholder: 'g' });
    var aisleSel = U.el('select', { class: 'aisle-sel' }, U.AISLES.map(function (a) {
      return U.el('option', { value: a, text: a, selected: a === (ing.aisle || 'Other') });
    }));

    var row = U.el('div', { class: 'ing-row' }, [
      nameIn, qtyIn, unitIn, aisleSel,
      U.el('button', { class: 'btn ghost sm', text: '✕', 'aria-label': 'Remove ingredient', onClick: function () {
        row.remove(); onRemove && onRemove();
      }})
    ]);
    row.read = function () {
      return {
        name: nameIn.value.trim(),
        qty: +qtyIn.value || 0,
        unit: unitIn.value.trim(),
        aisle: aisleSel.value
      };
    };
    return row;
  }

  // opts.isNew forces "add" mode for a pre-filled draft (an import), which has
  // no id yet but is not an empty form either.
  function openRecipeEditor(recipe, opts) {
    opts = opts || {};
    var isNew = opts.isNew || !recipe;
    var r = recipe || {
      id: null, name: '', servings: 2, effort: 'normal', minutes: 30,
      isReserve: false, tags: [], notes: '', ingredients: []
    };

    var nameIn = U.el('input', { type: 'text', value: r.name, placeholder: 'Pasta with tomato & basil' });
    var servIn = U.el('input', { type: 'number', min: '1', max: '12', value: String(r.servings) });
    var minIn = U.el('input', { type: 'number', min: '5', max: '480', step: '5', value: String(r.minutes) });
    var effortSel = U.el('select', {}, Object.keys(U.EFFORT).map(function (k) {
      return U.el('option', { value: k, text: U.EFFORT[k].label, selected: k === r.effort });
    }));
    var reserveIn = U.el('input', { type: 'checkbox', checked: r.isReserve });
    var tagsIn = U.el('input', { type: 'text', value: r.tags.join(', '), placeholder: 'veggie, batch, freezes' });
    var notesIn = U.el('textarea', { rows: '2', placeholder: 'Anything worth remembering' });
    notesIn.value = r.notes;

    var rowsWrap = U.el('div', { style: 'display:flex;flex-direction:column;gap:5px' }, [
      U.el('div', { class: 'ing-row' }, [
        U.el('div', { class: 'hdr', text: 'Ingredient' }),
        U.el('div', { class: 'hdr', text: 'Qty' }),
        U.el('div', { class: 'hdr', text: 'Unit' }),
        U.el('div', { class: 'hdr', text: 'Aisle' }),
        U.el('div', {})
      ])
    ]);
    var rows = [];
    function addRow(ing) {
      var row = ingredientRow(ing || { name: '', qty: 0, unit: 'g', aisle: 'Other' });
      rows.push(row);
      rowsWrap.appendChild(row);
      return row;
    }
    r.ingredients.forEach(addRow);
    if (!r.ingredients.length) addRow();

    var sections = [
      opts.notice ? U.el('div', { class: 'warn-box warn', text: opts.notice }) : null,
      U.el('label', { class: 'field' }, [U.el('span', { text: 'Name' }), nameIn]),
      U.el('div', { class: 'row' }, [
        U.el('label', { class: 'field', style: 'flex:1' }, [U.el('span', { text: 'Servings' }), servIn]),
        U.el('label', { class: 'field', style: 'flex:1' }, [U.el('span', { text: 'Minutes' }), minIn]),
        U.el('label', { class: 'field', style: 'flex:1.4' }, [U.el('span', { text: 'Effort' }), effortSel])
      ]),
      U.el('label', { class: 'row', style: 'cursor:pointer;gap:8px' }, [
        reserveIn,
        U.el('span', { class: 'small' }, [
          U.el('b', { text: 'Reserve meal' }),
          U.el('span', { class: 'muted', text: ' — shows in the drag-out pool for lazy evenings' })
        ])
      ]),
      U.el('label', { class: 'field' }, [U.el('span', { text: 'Tags (comma separated)' }), tagsIn]),
      U.el('div', {}, [
        U.el('div', { class: 'row', style: 'margin-bottom:5px' }, [
          U.el('span', { class: 'field', text: 'Ingredients' }),
          U.el('div', { class: 'spacer' }),
          U.el('button', { class: 'btn sm', text: '+ Row', onClick: function () { addRow(); } })
        ]),
        rowsWrap,
        U.el('p', { class: 'small muted', style: 'margin:6px 0 0',
          text: 'The aisle decides where an ingredient lands on the shopping list, so you walk the shop once.' })
      ]),
      U.el('label', { class: 'field' }, [U.el('span', { text: 'Notes' }), notesIn])
    ];

    var buttons = [];
    if (!isNew) {
      buttons.push({ label: 'Delete', kind: 'danger', onClick: function (c) {
        c();
        Modal.confirm('Delete recipe', 'Delete “' + r.name + '”? Days where it was planned become empty.', function () {
          Store.mutate(function (s) {
            s.recipes = s.recipes.filter(function (x) { return x.id !== r.id; });
            Store.tombstone(s, 'rec:' + r.id);
            Object.keys(s.plan).forEach(function (k) {
              if (s.plan[k].recipeId === r.id) L.clearMeal(s, k);
            });
          });
        }, 'Delete');
      }});
    }
    buttons.push('spacer', { label: 'Cancel' }, {
      label: isNew ? 'Add recipe' : 'Save', kind: 'primary', onClick: function (c) {
        var name = nameIn.value.trim();
        if (!name) { nameIn.focus(); return; }
        var ings = rows.map(function (row) { return row.read(); })
          .filter(function (i) { return i.name; });

        Store.mutate(function (s) {
          var target = isNew ? { id: Store.uid('rec') } : L.recipeById(s, r.id);
          if (!target) return null;
          target.name = name;
          target.servings = Math.max(1, +servIn.value || 2);
          target.minutes = Math.max(1, +minIn.value || 30);
          target.effort = effortSel.value;
          target.isReserve = reserveIn.checked;
          target.tags = tagsIn.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
          target.notes = notesIn.value.trim();
          target.ingredients = ings;
          if (isNew) s.recipes.push(target);
          return target;
        });
        c();
      }
    });

    Modal.open(isNew ? 'New recipe' : 'Edit recipe', sections, buttons);
  }

  /* --- import from a photo ------------------------------------------------
     No text recognition: the photo sits next to the box you type into, so you
     can read a cookbook page or a handwritten card without holding it open
     with one hand. The picture is never saved — it is scaffolding for typing,
     and photos would fill the browser's storage quota in a handful of shots. */

  function openPhotoImport() {
    var fileIn = U.el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: 'hidden' });
    var objectUrl = null;
    var takeBtn = U.el('button', { class: 'btn primary shot-take', text: '📷 Take a photo or choose an image',
      onClick: function () { fileIn.click(); } });

    var img = U.el('img', { alt: 'The recipe you are transcribing', class: 'shot-img' });
    var stage = U.el('div', { class: 'shot-stage' }, [img]);
    var rotation = 0, zoom = 1;

    function applyTransform() {
      img.style.transform = 'rotate(' + rotation + 'deg) scale(' + zoom + ')';
    }
    function setPhoto(file) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(file);
      img.src = objectUrl;
      rotation = 0; zoom = 1;
      applyTransform();
      stage.classList.add('has-photo');
      // The big button has done its job; on a phone that space is better spent
      // on the photo and the box you are typing into. "Another photo" remains.
      takeBtn.hidden = true;
      pasteIn.focus();
    }

    fileIn.addEventListener('change', function () {
      if (fileIn.files && fileIn.files[0]) setPhoto(fileIn.files[0]);
      fileIn.value = '';
    });

    var controls = U.el('div', { class: 'row shot-controls' }, [
      U.el('button', { class: 'btn sm', text: '⟲', title: 'Rotate left', 'aria-label': 'Rotate left',
        onClick: function () { rotation -= 90; applyTransform(); } }),
      U.el('button', { class: 'btn sm', text: '⟳', title: 'Rotate right', 'aria-label': 'Rotate right',
        onClick: function () { rotation += 90; applyTransform(); } }),
      U.el('button', { class: 'btn sm', text: '−', title: 'Zoom out', 'aria-label': 'Zoom out',
        onClick: function () { zoom = Math.max(0.4, zoom - 0.25); applyTransform(); } }),
      U.el('button', { class: 'btn sm', text: '+', title: 'Zoom in', 'aria-label': 'Zoom in',
        onClick: function () { zoom = Math.min(5, zoom + 0.25); applyTransform(); } }),
      U.el('div', { class: 'spacer' }),
      U.el('button', { class: 'btn sm ghost', text: 'Another photo', onClick: function () { fileIn.click(); } })
    ]);

    var pasteIn = U.el('textarea', { class: 'shot-type', rows: '10',
      placeholder: 'Type the ingredients as you read them:\n\n200 g spaghetti\n2 cloves garlic\n1 tbsp olive oil' });
    var nameIn = U.el('input', { type: 'text', placeholder: 'Recipe name' });
    var readout = U.el('p', { class: 'small muted', style: 'margin:0;min-height:34px' });

    // Live feedback while typing, so a line that failed to parse is obvious
    // now rather than in the shop on Saturday.
    function refresh() {
      var ings = global.Importer.parseIngredientBlock(pasteIn.value);
      if (!ings.length) { readout.textContent = ''; return; }
      readout.textContent = ings.length + ' ingredient' + (ings.length === 1 ? '' : 's') + ': '
        + ings.map(function (i) { return U.fmtQty(i.qty, i.unit) + ' ' + i.name; }).join(', ');
    }
    pasteIn.addEventListener('input', refresh);

    function submit(closeFn) {
      var lines = pasteIn.value.split(/\r?\n/)
        .map(function (l) { return l.replace(/^[-*•▢]\s*/, '').trim(); })
        .filter(Boolean);
      var recipe = global.Importer.normalizeRecipe({
        name: nameIn.value.trim() || 'Photographed recipe',
        ingredients: lines
      });
      if (!recipe.ingredients.length) {
        readout.textContent = 'Nothing to import yet — type at least one ingredient line.';
        pasteIn.focus();
        return;
      }
      closeFn();
      openRecipeEditor(recipe, { isNew: true, notice: 'Check the quantities, units and aisles before saving.' });
    }

    Modal.open('Recipe from a photo', [
      U.el('div', { class: 'shot-layout' }, [
        U.el('div', { class: 'shot-photo-pane' }, [stage, controls, takeBtn, fileIn]),
        U.el('div', { class: 'shot-side' }, [
          U.el('label', { class: 'field' }, [U.el('span', { text: 'Recipe name' }), nameIn]),
          U.el('label', { class: 'field', style: 'flex:1;display:flex;flex-direction:column' }, [
            U.el('span', { text: 'Ingredients — one per line' }), pasteIn
          ]),
          readout
        ])
      ])
    ], [
      'spacer',
      { label: 'Cancel' },
      { label: 'Continue', kind: 'primary', onClick: function (c) { submit(c); } }
    ], {
      wide: true,
      onClose: function () { if (objectUrl) URL.revokeObjectURL(objectUrl); }
    });

    // On a phone this opens the camera straight away, which is the whole point.
    fileIn.click();
  }

  /* --- import from the web ------------------------------------------------ */

  function openImport() {
    var urlIn = U.el('input', { type: 'text', placeholder: 'https://…' });
    var pasteIn = U.el('textarea', { rows: '8',
      placeholder: '200 g spaghetti\n2 cloves garlic\n1 tbsp olive oil\n400 g tinned tomatoes' });
    var nameIn = U.el('input', { type: 'text', placeholder: 'Name (optional)' });
    var status = U.el('p', { class: 'small muted', style: 'margin:0;min-height:18px' });

    function hand(recipe) {
      Modal.close();
      // Straight into the editor, never straight into the library: every
      // quantity, unit and aisle below is a guess off someone else's page.
      openRecipeEditor(recipe, { isNew: true, notice: 'Imported — check the quantities, units and aisles before saving.' });
    }

    function fetchUrl() {
      var target = urlIn.value.trim();
      if (!target) { urlIn.focus(); return; }
      if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
      status.textContent = 'Fetching…';

      global.fetch('api/recipe?url=' + encodeURIComponent(target))
        .then(function (res) { return res.json().then(function (b) { return { ok: res.ok, body: b }; }); })
        .then(function (r) {
          if (!r.ok || !r.body.ok) {
            status.textContent = r.body && r.body.error ? r.body.error : 'That did not work.';
            pasteIn.focus();
            return;
          }
          hand(global.Importer.normalizeRecipe(r.body.recipe));
        })
        .catch(function () {
          status.textContent = 'Fetching by URL needs the local server running (node serve.js). '
            + 'Paste the ingredients below instead — that always works.';
          pasteIn.focus();
        });
    }

    function usePaste() {
      var lines = pasteIn.value.split(/\r?\n/)
        .map(function (l) { return l.replace(/^[-*•▢]\s*/, '').trim(); })
        .filter(Boolean);
      var recipe = global.Importer.normalizeRecipe({
        name: nameIn.value.trim() || 'Pasted recipe',
        ingredients: lines
      });
      if (!recipe.ingredients.length) {
        status.textContent = 'No ingredient lines found in that.';
        return;
      }
      hand(recipe);
    }

    Modal.open('Add a recipe from the web', [
      U.el('label', { class: 'field' }, [
        U.el('span', { text: 'Recipe URL' }),
        U.el('div', { class: 'row', style: 'flex-wrap:nowrap' }, [
          urlIn,
          U.el('button', { class: 'btn sm', text: 'Fetch', onClick: fetchUrl, style: 'flex:none' })
        ])
      ]),
      U.el('p', { class: 'small muted', style: 'margin:0',
        text: 'Works on most recipe sites, and only while the local server is running. Nothing is saved until you approve it.' }),
      status,
      U.el('hr', { style: 'border:0;border-top:1px solid var(--border);margin:2px 0' }),
      U.el('label', { class: 'field' }, [U.el('span', { text: 'Or paste the ingredient list' }), pasteIn]),
      U.el('label', { class: 'field' }, [U.el('span', { text: 'Recipe name' }), nameIn])
    ], [
      'spacer',
      { label: 'Cancel' },
      { label: 'Use pasted list', kind: 'primary', onClick: function () { usePaste(); } }
    ]);
  }

  /* --- library ------------------------------------------------------------ */

  function recipeCard(r) {
    var pills = [U.el('span', { class: 'pill ' + (r.effort === 'quick' ? 'quick' : r.effort === 'big' ? 'big' : ''),
      text: U.EFFORT[r.effort].label })];
    if (r.isReserve) pills.push(U.el('span', { class: 'pill reserve', text: 'Reserve' }));
    r.tags.forEach(function (t) { pills.push(U.el('span', { class: 'pill', text: t })); });

    var card = U.el('article', { class: 'card recipe-card', draggable: 'true' }, [
      U.el('h3', { text: r.name }),
      U.el('div', { class: 'row', style: 'gap:4px' }, pills),
      U.el('div', { class: 'small muted', text: r.minutes + ' min · ' + r.servings + ' servings' }),
      U.el('div', { class: 'ings', text: r.ingredients.map(function (i) {
        return U.fmtQty(i.qty, i.unit) + ' ' + i.name;
      }).join(' · ') || 'No ingredients yet' }),
      U.el('div', { class: 'row', style: 'margin-top:auto;padding-top:4px' }, [
        U.el('button', { class: 'btn sm', text: 'Edit', onClick: function () { openRecipeEditor(r); } }),
        U.el('button', { class: 'btn sm ghost', text: 'Plan it…', onClick: function () { planPicker(r); } })
      ])
    ]);
    card.addEventListener('dragstart', function (e) {
      e.dataTransfer.setData('text/recipe-id', r.id);
      e.dataTransfer.effectAllowed = 'copy';
    });
    return card;
  }

  // Quick "put this on a day" flow from the library, since the month grid is
  // on another tab and dragging across tabs is not possible.
  function planPicker(r) {
    var state = Store.get();
    var start = U.today();
    var items = [];
    for (var i = 0; i < 21; i++) {
      (function (d) {
        var key = U.toKey(d);
        var existing = state.plan[key];
        var ex = existing ? L.recipeById(state, existing.recipeId) : null;
        items.push(U.el('div', { class: 'picker-item', onClick: function () {
          Store.mutate(function (s) { return L.setMeal(s, key, r.id, 'cook', s.settings.household || 2); });
          Modal.close();
          App.toast(r.name + ' planned for ' + U.DAY_NAMES[(d.getDay() + 6) % 7] + ' ' + d.getDate());
        }}, [
          U.el('b', { text: U.DAY_NAMES[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + U.MONTH_NAMES[d.getMonth()].slice(0, 3) }),
          U.el('div', { class: 'spacer' }),
          U.el('span', { class: 'small muted', text: existing ? (ex ? ex.name : 'planned') : 'free' })
        ]));
      })(U.addDays(start, i));
    }
    Modal.open('Plan “' + r.name + '”', [
      U.el('p', { class: 'small muted', style: 'margin:0', text: 'Pick a day. Anything already there is replaced.' }),
      U.el('div', { style: 'border:1px solid var(--border);border-radius:9px;overflow:hidden' }, items)
    ], ['spacer', { label: 'Cancel' }]);
  }

  function renderRecipes(container) {
    var state = Store.get();
    var q = search.toLowerCase();
    var list = state.recipes.filter(function (r) {
      if (filter === 'reserve' && !r.isReserve) return false;
      if (filter === 'quick' && r.effort !== 'quick') return false;
      if (filter === 'big' && r.effort !== 'big') return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 &&
          !r.tags.some(function (t) { return t.toLowerCase().indexOf(q) >= 0; }) &&
          !r.ingredients.some(function (i) { return i.name.toLowerCase().indexOf(q) >= 0; })) return false;
      return true;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });

    var searchIn = U.el('input', { type: 'text', value: search, placeholder: 'Search recipes or ingredients…',
      style: 'max-width:260px' });
    searchIn.addEventListener('input', function () {
      search = searchIn.value;
      renderRecipes(container);
      var again = container.querySelector('input[type="text"]');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    });

    var filters = U.el('div', { class: 'tabs', style: 'display:flex;gap:4px;background:var(--surface-2);padding:3px;border-radius:10px' },
      [['all', 'All'], ['quick', 'Quick'], ['big', 'Big cooks'], ['reserve', 'Reserve']].map(function (f) {
        return U.el('button', {
          class: 'btn sm ' + (filter === f[0] ? '' : 'ghost'),
          text: f[1],
          onClick: function () { filter = f[0]; renderRecipes(container); }
        });
      }));

    container.innerHTML = '';
    container.appendChild(U.el('div', { class: 'month-head' }, [
      searchIn, filters,
      U.el('div', { class: 'spacer' }),
      U.el('span', { class: 'small muted', text: list.length + ' of ' + state.recipes.length }),
      U.el('button', { class: 'btn sm', text: 'From a photo', onClick: openPhotoImport }),
      U.el('button', { class: 'btn sm', text: 'From the web', onClick: openImport }),
      U.el('button', { class: 'btn sm primary', text: '+ New recipe', onClick: function () { openRecipeEditor(null); } })
    ]));
    container.appendChild(list.length
      ? U.el('div', { class: 'recipe-grid' }, list.map(recipeCard))
      : U.el('p', { class: 'muted', text: 'Nothing matches.' }));
  }

  /* --- settings ----------------------------------------------------------- */

  function renderSettings(container) {
    var state = Store.get();
    var reserves = state.recipes.filter(function (r) { return r.isReserve; }).length;

    container.innerHTML = '';
    container.appendChild(U.el('div', { style: 'max-width:640px' }, [
      U.el('h2', { style: 'margin:0 0 3px;font-size:20px', text: 'Settings' }),
      U.el('p', { class: 'muted small', style: 'margin:0 0 14px',
        text: 'How many people you cook for — the default servings for a newly planned day.' }),
      U.el('div', { class: 'card', style: 'padding:13px' }, [settingsRow(state)]),
      cloudCard(),
      syncCard(),
      U.el('div', { class: 'card', style: 'padding:13px;margin-top:14px' }, [
        U.el('h3', { style: 'margin:0 0 8px;font-size:15px', text: 'Your data' }),
        U.el('div', { class: 'stat-line' }, [
          U.el('span', { text: 'Recipes' }), U.el('b', { text: String(state.recipes.length) })
        ]),
        U.el('div', { class: 'stat-line' }, [
          U.el('span', { text: 'Reserve meals' }), U.el('b', { text: String(reserves) })
        ]),
        U.el('div', { class: 'stat-line' }, [
          U.el('span', { text: 'Planned days' }), U.el('b', { text: String(Object.keys(state.plan).length) })
        ]),
        U.el('p', { class: 'muted small', style: 'margin:10px 0 0',
          text: 'Everything lives in this browser. Use Export in the header to hand a copy to the other person, and Import to take theirs.' })
      ])
    ]));
  }

  function agoText(t) {
    if (!t) return '';
    var secs = Math.round((Date.now() - t) / 1000);
    if (secs < 60) return 'just now';
    var mins = Math.round(secs / 60);
    if (mins < 60) return mins + ' min ago';
    return Math.round(mins / 60) + ' h ago';
  }

  function card(children) { return U.el('div', { class: 'card', style: 'padding:13px;margin-top:14px' }, children); }

  function cloudCard() {
    var C = global.CloudSync;
    var st = C.status();
    var head = U.el('h3', { style: 'margin:0 0 6px;font-size:15px', text: 'Live sync (account)' });

    // Not set up: no Supabase details in config.js yet.
    if (!st.configured) {
      return card([head,
        U.el('p', { class: 'small muted', style: 'margin:0',
          text: 'Add your Supabase project URL and anon key to js/config.js to turn on live sync across your phones. See SETUP.md. Until then, the file sync below still works.' })
      ]);
    }

    var msg = st.message ? U.el('div', { class: 'warn-box info', style: 'margin:8px 0 0', text: st.message }) : null;

    // Signed out: email + password.
    if (!st.signedIn) {
      var emailIn = U.el('input', { type: 'email', placeholder: 'you@email.com', autocomplete: 'username' });
      var pwIn = U.el('input', { type: 'password', placeholder: 'password', autocomplete: 'current-password' });
      var note = U.el('p', { class: 'small muted', style: 'margin:0;min-height:16px' });
      function busy(on) { note.textContent = on ? 'Working…' : ''; }
      function fail(e) { note.textContent = e && e.message ? e.message : String(e); }
      return card([head,
        U.el('p', { class: 'small muted', style: 'margin:0 0 8px',
          text: 'Sign in on each of your phones with the same account to sync live. New here? Create the account once, then sign in.' }),
        U.el('label', { class: 'field' }, [U.el('span', { text: 'Email' }), emailIn]),
        U.el('label', { class: 'field' }, [U.el('span', { text: 'Password' }), pwIn]),
        note,
        U.el('div', { class: 'row', style: 'margin-top:4px' }, [
          U.el('button', { class: 'btn primary sm', text: 'Sign in', onClick: function () {
            busy(true);
            C.signIn(emailIn.value.trim(), pwIn.value).then(function () { App.render(); }, fail);
          } }),
          U.el('button', { class: 'btn sm', text: 'Create account', onClick: function () {
            busy(true);
            C.signUp(emailIn.value.trim(), pwIn.value).then(function (r) {
              if (r.needsConfirm) { note.textContent = 'Account made — check your email to confirm, then sign in.'; }
              else { App.render(); }
            }, fail);
          } })
        ])
      ]);
    }

    // Signed in, no shared plan yet.
    if (!st.linked) {
      var codeIn = U.el('input', { type: 'text', placeholder: 'paste plan code from your partner' });
      var jnote = U.el('p', { class: 'small muted', style: 'margin:0;min-height:16px' });
      return card([head,
        U.el('div', { class: 'stat-line' }, [U.el('span', { text: 'Signed in' }), U.el('b', { text: st.email })]),
        U.el('p', { class: 'small muted', style: 'margin:6px 0 8px',
          text: 'One of you creates the shared plan and sends the other the code. The other pastes it below.' }),
        U.el('div', { class: 'row', style: 'margin-bottom:8px' }, [
          U.el('button', { class: 'btn primary sm', text: 'Create shared plan', onClick: function () {
            jnote.textContent = 'Creating…';
            C.createPlan().then(function () { App.render(); }, function (e) { jnote.textContent = e.message; });
          } }),
          U.el('button', { class: 'btn sm ghost', text: 'Sign out', onClick: function () {
            C.signOut().then(function () { App.render(); });
          } })
        ]),
        U.el('label', { class: 'field' }, [U.el('span', { text: 'Or join with a code' }), codeIn]),
        U.el('div', { class: 'row', style: 'margin-top:6px' }, [
          U.el('button', { class: 'btn sm', text: 'Join plan', onClick: function () {
            jnote.textContent = 'Joining…';
            C.joinPlan(codeIn.value).then(function () { App.render(); }, function (e) { jnote.textContent = e.message; });
          } })
        ]),
        jnote, msg
      ]);
    }

    // Signed in and syncing.
    var codeField = U.el('input', { type: 'text', value: st.planId, readonly: 'readonly',
      onClick: function (e) { e.target.select(); }, style: 'font-family:ui-monospace,monospace;font-size:12px' });
    return card([head,
      U.el('div', { class: 'stat-line' }, [U.el('span', { text: 'Signed in' }), U.el('b', { text: st.email })]),
      U.el('div', { class: 'stat-line' }, [U.el('span', { text: 'Last synced' }), U.el('b', { text: agoText(st.at) || 'just now' })]),
      U.el('label', { class: 'field', style: 'margin-top:6px' }, [
        U.el('span', { text: 'Plan code (share with your partner)' }),
        U.el('div', { class: 'row', style: 'flex-wrap:nowrap' }, [
          codeField,
          U.el('button', { class: 'btn sm', text: 'Copy', style: 'flex:none', onClick: function () {
            if (global.navigator.clipboard) global.navigator.clipboard.writeText(st.planId).then(function () { App.toast('code copied'); }, function () {});
            codeField.select();
          } })
        ])
      ]),
      msg,
      U.el('div', { class: 'row', style: 'margin-top:10px' }, [
        U.el('button', { class: 'btn sm', text: 'Sync now', onClick: function () { global.CloudSync.syncNow().then(function () { App.render(); }); } }),
        U.el('button', { class: 'btn sm ghost', text: 'Leave plan', onClick: function () {
          Modal.confirm('Leave this shared plan?',
            'This device stops syncing with it. Your plan stays on this device and in the cloud for the other person. You can rejoin with the same code.',
            function () { global.CloudSync.unlink().then(function () { App.render(); }); }, 'Leave');
        } }),
        U.el('button', { class: 'btn sm ghost danger', text: 'Sign out', onClick: function () {
          global.CloudSync.signOut().then(function () { App.render(); });
        } })
      ])
    ]);
  }

  function syncCard() {
    var S = global.FileSync;
    var body = [U.el('h3', { style: 'margin:0 0 6px;font-size:15px', text: 'Shared file sync (no account)' })];

    if (!S.supported()) {
      body.push(U.el('p', { class: 'small muted', style: 'margin:0',
        text: 'This browser cannot open a file for writing (Chrome and Edge on desktop can; Firefox and iOS cannot). Use Export and Import in the header to pass the plan back and forth.' }));
      return U.el('div', { class: 'card', style: 'padding:13px;margin-top:14px' }, body);
    }

    var st = S.status();

    if (!st.linked) {
      body.push(U.el('p', { class: 'small muted', style: 'margin:0 0 9px',
        text: 'Point this at one file inside your shared OneDrive folder and it syncs by itself — changes are written as you make them, and the other person’s changes are merged in when they arrive. Both of you link the same file.' }));
      body.push(U.el('button', { class: 'btn primary sm', text: 'Link a shared plan file',
        onClick: function () { S.link().then(function () { App.render(); }); } }));
      return U.el('div', { class: 'card', style: 'padding:13px;margin-top:14px' }, body);
    }

    body.push(U.el('div', { class: 'stat-line' }, [
      U.el('span', { text: 'File' }), U.el('b', { text: st.name })
    ]));
    body.push(U.el('div', { class: 'stat-line' }, [
      U.el('span', { text: 'Last synced' }),
      U.el('b', { text: st.needsPermission ? 'paused' : (agoText(st.at) || 'not yet') })
    ]));

    if (st.message) {
      body.push(U.el('div', { class: 'warn-box info', style: 'margin:8px 0 0', text: st.message }));
    }

    var actions = [];
    if (st.needsPermission) {
      actions.push(U.el('button', { class: 'btn primary sm', text: 'Reconnect',
        onClick: function () { S.reconnect().then(function () { App.render(); }); } }));
    } else {
      actions.push(U.el('button', { class: 'btn sm', text: 'Sync now',
        onClick: function () { S.syncNow().then(function () { App.render(); }); } }));
    }
    actions.push(U.el('button', { class: 'btn sm ghost danger', text: 'Unlink',
      onClick: function () {
        Modal.confirm('Unlink the shared file?',
          'This browser stops reading and writing it. Nothing is deleted — your plan stays here and the file stays where it is.',
          function () { S.unlink().then(function () { App.render(); }); }, 'Unlink');
      } }));
    body.push(U.el('div', { class: 'row', style: 'margin-top:10px' }, actions));

    return U.el('div', { class: 'card', style: 'padding:13px;margin-top:14px' }, body);
  }

  function settingsRow(state) {
    var input = U.el('input', { type: 'number', min: '1', max: '12', step: '1',
      value: String(state.settings.household), style: 'max-width:110px' });
    input.addEventListener('change', function () {
      // Returned so mutate() stamps settings.updatedAt — that timestamp is how
      // a merge decides whose settings are newer.
      Store.mutate(function (s) {
        s.settings.household = Math.max(1, +input.value || 2);
        return s.settings;
      });
    });
    return U.el('label', { class: 'field' }, [U.el('span', { text: 'People' }), input]);
  }

  global.RecipesView = { render: renderRecipes, openEditor: openRecipeEditor, planPicker: planPicker };
  global.SettingsView = { render: renderSettings };
})(window);
