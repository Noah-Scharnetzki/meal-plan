/* One modal at a time, closed by Escape, backdrop click, or the returned close(). */
(function (global) {
  'use strict';

  var U = global.U;
  var root = null;
  var current = null;
  var onClose = null;

  function close() {
    if (!current) return;
    current.remove();
    current = null;
    document.removeEventListener('keydown', onKey);
    // Runs last, and only once — callers use it to release things the modal
    // owned, such as an object URL for a photo.
    var fn = onClose;
    onClose = null;
    if (fn) fn();
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  // sections: array of DOM nodes. buttons: [{label, kind, onClick(close)}]
  // opts: {wide, onClose}
  function open(title, sections, buttons, opts) {
    close();
    opts = opts || {};
    root = root || document.getElementById('modal-root');
    onClose = opts.onClose || null;

    var body = U.el('div', { class: 'modal-body' }, sections);
    var foot = U.el('div', { class: 'modal-foot' }, (buttons || []).map(function (b) {
      if (b === 'spacer') return U.el('div', { class: 'spacer' });
      return U.el('button', {
        class: 'btn ' + (b.kind || ''),
        text: b.label,
        onClick: function () { b.onClick ? b.onClick(close) : close(); }
      });
    }));

    var modal = U.el('div', { class: 'modal' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' }, [
      U.el('div', { class: 'modal-head' }, [
        U.el('h2', { text: title }),
        U.el('div', { class: 'spacer' }),
        U.el('button', { class: 'btn ghost sm', text: '✕', 'aria-label': 'Close', onClick: close })
      ]),
      body, foot
    ]);

    var backdrop = U.el('div', {
      class: 'modal-backdrop',
      onClick: function (e) { if (e.target === backdrop) close(); }
    }, [modal]);

    root.appendChild(backdrop);
    current = backdrop;
    document.addEventListener('keydown', onKey);

    var focusable = modal.querySelector('input, select, textarea, button');
    if (focusable) focusable.focus();
    return close;
  }

  function confirm(title, message, onYes, yesLabel) {
    open(title, [U.el('p', { text: message, style: 'margin:0' })], [
      'spacer',
      { label: 'Cancel' },
      { label: yesLabel || 'Confirm', kind: 'primary', onClick: function (c) { onYes(); c(); } }
    ]);
  }

  global.Modal = { open: open, close: close, confirm: confirm };
})(window);
