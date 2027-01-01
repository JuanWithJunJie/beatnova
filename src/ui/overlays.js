// Toast, menus and dialogs. Dialogs are native <dialog>, so focus is
// trapped and Escape works without extra code.

import { $, $$, esc } from './html.js';
import { icon } from './icons.js';

let toastTimer = null;

/** One toast at a time: replace, never stack. */
export function toast(message, action = null) {
  let box = $('#toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.setAttribute('role', 'status');
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  if (action) {
    const button = document.createElement('button');
    button.textContent = action.label;
    button.onclick = () => { el.remove(); action.run(); };
    el.appendChild(button);
  }
  // An open modal dialog covers the page, so the toast moves inside it.
  ($$('dialog[open]').at(-1) ?? document.body).appendChild(box);
  box.replaceChildren(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), action ? 6000 : 3200);
}

let menuEl = null;
let menuAnchor = null;

export function closeMenu({ refocus = false } = {}) {
  if (!menuEl) return false;
  menuEl.remove();
  menuEl = null;
  menuAnchor?.setAttribute?.('aria-expanded', 'false');
  if (refocus) menuAnchor?.focus?.();
  return true;
}

/**
 * items: 'line' | { label, icon, run, danger, checked, heading, items, disabled }
 * An entry with `items` opens that list in place. `at` is the button the
 * menu belongs to, or {x, y} for a right-click.
 */
export function openMenu(at, items) {
  const again = menuEl && menuAnchor === at;
  closeMenu();
  if (again) return; // the same button closes its own menu
  menuAnchor = at;
  menuEl = document.createElement('div');
  menuEl.className = 'menu';
  menuEl.setAttribute('role', 'menu');
  at.setAttribute?.('aria-expanded', 'true');
  ($$('dialog[open]').at(-1) ?? document.body).appendChild(menuEl);

  const show = (list, parent = null) => {
    const entries = parent ? [{ label: parent.label, icon: 'chevronLeft', back: parent.list }, 'line', ...list] : list;
    menuEl.innerHTML = entries.map((item, i) => {
      if (item === 'line') return '<hr />';
      if (item.heading) return `<div class="menu-heading">${esc(item.heading)}</div>`;
      const role = item.checked === undefined ? 'role="menuitem"' : `role="menuitemradio" aria-checked="${item.checked}"`;
      return `<button ${role} data-item="${i}" class="${item.danger ? 'danger' : ''}" ${item.disabled ? 'disabled' : ''}>${icon(item.icon ?? 'check', 18)}<span>${esc(item.label)}</span>${item.items ? icon('chevronRight', 16) : ''}</button>`;
    }).join('');
    menuEl.onclick = (e) => {
      const item = entries[e.target.closest('[data-item]')?.dataset.item];
      if (!item || item.disabled) return;
      e.stopPropagation();
      if (item.back) show(item.back);
      else if (item.items) show(item.items, { label: item.label, list });
      else { closeMenu({ refocus: true }); item.run(); }
    };
    place();
    $('button', menuEl)?.focus({ preventScroll: true });
  };
  const place = () => {
    const box = at.getBoundingClientRect?.() ?? { left: at.x, right: at.x, top: at.y, bottom: at.y };
    const { offsetWidth: w, offsetHeight: h } = menuEl;
    const left = at.getBoundingClientRect && box.right - w > 8 ? box.right - w : box.left;
    const below = box.bottom + 6;
    menuEl.style.left = `${Math.max(8, Math.min(left, window.innerWidth - w - 8))}px`;
    menuEl.style.top = `${below + h < window.innerHeight - 8 ? below : Math.max(8, box.top - h - 6)}px`;
  };
  show(items);
}

document.addEventListener('pointerdown', (e) => {
  if (menuEl && !menuEl.contains(e.target) && !menuAnchor?.contains?.(e.target)) closeMenu();
}, true);
document.addEventListener('keydown', (e) => {
  if (!menuEl) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu({ refocus: true }); return; }
  if (e.key === 'Tab') { closeMenu(); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  e.stopPropagation();
  const buttons = $$('button', menuEl);
  const step = e.key === 'ArrowDown' ? 1 : -1;
  buttons.at((buttons.indexOf(document.activeElement) + step) % buttons.length)?.focus();
}, true);

/** fields: [{ name, label, value, placeholder, multiline, required, max }] */
export function openDialog({ title, body = '', fields = [], choices = [], confirm = 'Save', cancel = 'Cancel', danger = false, onConfirm }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.innerHTML = `
    <form method="dialog" novalidate>
      <h2 id="dialog-title">${esc(title)}</h2>
      ${body ? `<p>${esc(body)}</p>` : ''}
      ${choices.length ? `<div class="choices" role="radiogroup">${choices.map((c, i) => `<label class="choice"><input type="radio" name="choice" value="${esc(c.value)}" ${i ? '' : 'checked'} /><span><b>${esc(c.label)}</b><small>${esc(c.note ?? '')}</small></span></label>`).join('')}</div>` : ''}
      ${fields.map((f) => `
        <label class="field"><span>${esc(f.label)}</span>
          ${f.multiline
            ? `<textarea name="${f.name}" maxlength="${f.max ?? 300}" rows="3" placeholder="${esc(f.placeholder)}">${esc(f.value)}</textarea>`
            : `<input name="${f.name}" maxlength="${f.max ?? 80}" value="${esc(f.value)}" placeholder="${esc(f.placeholder)}" autocomplete="off" />`}
        </label>`).join('')}
      <p class="field-error" role="alert">${icon('alert', 18)}<span class="field-error-text"></span></p>
      <div class="dialog-actions">
        <button type="button" class="btn" value="cancel">${esc(cancel)}</button>
        <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(confirm)}</button>
      </div>
    </form>`;
  document.body.appendChild(dialog);
  const form = $('form', dialog);
  form.onsubmit = (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const missing = fields.find((f) => f.required && !values[f.name].trim());
    if (missing) {
      $('.field-error-text', dialog).textContent = `${missing.label} can't be empty.`;
      form.elements[missing.name].focus();
      return;
    }
    dialog.close();
    onConfirm(values);
  };
  $('[value="cancel"]', dialog).onclick = () => dialog.close();
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    const box = $('#toasts', dialog);
    if (box) document.body.appendChild(box);
    dialog.remove();
  });
  dialog.showModal();
  $('input, textarea', dialog)?.select();
}
