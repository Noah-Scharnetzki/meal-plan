/* Tabs, boot, export/import, toast. */
(function (global) {
  'use strict';

  var U = global.U;
  var active = 'plan';
  var toastTimer = null;

  var VIEWS = {
    plan: function (c) { global.PlanView.render(c); },
    shop: function (c) { global.ShopView.render(c); },
    recipes: function (c) { global.RecipesView.render(c); },
    settings: function (c) { global.SettingsView.render(c); }
  };

  function render() {
    Object.keys(VIEWS).forEach(function (name) {
      var section = document.getElementById('view-' + name);
      section.hidden = name !== active;
    });
    document.querySelectorAll('nav.tabs button').forEach(function (b) {
      b.setAttribute('aria-selected', b.dataset.view === active ? 'true' : 'false');
    });
    VIEWS[active](document.getElementById('view-' + active));
  }

  function show(name) {
    if (!VIEWS[name]) return;
    active = name;
    try { global.localStorage.setItem('mealplan.tab', name); } catch (e) { /* private mode */ }
    render();
  }

  function toast(msg) {
    var hint = document.getElementById('save-hint');
    hint.textContent = msg;
    if (toastTimer) global.clearTimeout(toastTimer);
    toastTimer = global.setTimeout(function () { hint.textContent = 'saved locally'; }, 2200);
  }

  /* --- export / import ----------------------------------------------------
     The shared-file workflow: whoever edited exports plan.json into the shared
     folder, the other imports it. Import replaces everything, so it warns. */

  function doExport() {
    var blob = new Blob([Store.exportJSON()], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = U.today();
    a.href = url;
    a.download = 'meal-plan-' + U.toKey(d) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    global.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('exported');
  }

  function doImport(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try {
        parsed = JSON.parse(reader.result);
      } catch (e) {
        global.Modal.open('Could not read that file', [
          U.el('p', { style: 'margin:0', text: 'It is not valid JSON. Make sure it is a file this app exported.' })
        ], ['spacer', { label: 'OK', kind: 'primary' }]);
        return;
      }
      if (!parsed || !Array.isArray(parsed.recipes)) {
        global.Modal.open('Not a meal plan file', [
          U.el('p', { style: 'margin:0', text: 'That JSON has no recipe list, so it is probably not an export from this app. Nothing was changed.' })
        ], ['spacer', { label: 'OK', kind: 'primary' }]);
        return;
      }
      var counts = parsed.recipes.length + ' recipes and '
        + Object.keys(parsed.plan || {}).length + ' planned days';

      // Merged first and by default. Replacing throws away whatever this
      // browser holds, which in a two-person workflow means someone's evening
      // of planning disappears without ever being shown to them.
      var preview = global.Merge.states(Store.get(), Store.normalise(parsed));

      global.Modal.open('Import this plan?', [
        U.el('p', { style: 'margin:0' }, [
          U.el('span', { text: 'That file holds ' + counts + '. ' }),
          U.el('b', { text: 'Merging' }),
          U.el('span', { text: ' keeps both sides and lets the newer edit win on anything you both touched:' })
        ]),
        U.el('div', { class: 'warn-box info', style: 'margin:0' }, [
          U.el('b', { text: global.Merge.summarise(preview.stats) })
        ]),
        U.el('p', { class: 'small muted', style: 'margin:0',
          text: 'Replacing instead throws away everything in this browser — only do that if you know this file is the good copy.' })
      ], [
        { label: 'Replace instead', kind: 'danger', onClick: function (c) {
          c();
          global.Modal.confirm('Replace everything?',
            'This discards every recipe, planned day and tick-off in this browser and keeps only the file. It cannot be undone.',
            function () { Store.replaceAll(parsed); toast('replaced'); }, 'Replace');
        }},
        'spacer',
        { label: 'Cancel' },
        { label: 'Merge', kind: 'primary', onClick: function (c) {
          var stats = Store.mergeFrom(parsed);
          c();
          toast(global.Merge.summarise(stats));
        }}
      ]);
    };
    reader.readAsText(file);
  }

  function boot() {
    document.querySelectorAll('nav.tabs button').forEach(function (b) {
      b.addEventListener('click', function () { show(b.dataset.view); });
    });
    document.getElementById('btn-export').addEventListener('click', doExport);
    var fileInput = document.getElementById('file-input');
    document.getElementById('btn-import').addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) doImport(fileInput.files[0]);
      fileInput.value = '';
    });

    Store.onSaveError = function () { toast('⚠ could not save'); };

    try {
      var saved = global.localStorage.getItem('mealplan.tab');
      if (saved && VIEWS[saved]) active = saved;
    } catch (e) { /* private mode */ }

    Store.subscribe(function () {
      render();
      global.FileSync.onLocalChange();
      global.CloudSync.onLocalChange();
    });
    global.FileSync.subscribe(function (st) {
      if (st.message) toast(st.message);
      if (active === 'settings') render();
    });
    global.CloudSync.subscribe(function (st) {
      if (st.message) toast(st.message);
      if (active === 'settings') render();
    });

    Store.init(global.seedState)
      .then(function () {
        render();
        if (Store.lastLoadError) {
          global.Modal.open('Could not read your saved plan', [
            U.el('p', { style: 'margin:0', text: Store.lastLoadError }),
            U.el('p', { class: 'small muted', style: 'margin:0',
              text: 'If you have an exported file or a linked shared file, importing it will bring your plan back.' })
          ], ['spacer', { label: 'OK', kind: 'primary' }]);
        }
      })
      .then(function () { return global.FileSync.init(); })
      .then(function () { return global.CloudSync.init(); });
  }

  global.App = { render: render, show: show, toast: toast };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
