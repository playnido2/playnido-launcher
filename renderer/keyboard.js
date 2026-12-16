
'use strict';
// Misma distribución, estados y atajos en el launcher y el menú rápido.
window.PlayKeys = (() => {
  const esc = text => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function layout(title, help, { quick = false, secret = false, back = false } = {}) {
    const rows = ['1234567890','qwertyuiop','asdfghjklñ','zxcvbnm-_.',quick ? '!@#$%&*?+/' : '@#:/+&?!*='];
    const key = (token, content, cls = '') => {
      const act = quick ? `data-c="${esc(token)}"` : `data-act="key|${esc(token)}"`;
      return `<button type="button" class="keyCap ${quick ? 'k' : 'key f'} ${cls}" ${act}>${content}</button>`;
    };
    const tool = (token, label, glyph, cls = '') => key(token,
      (glyph ? `<b class="keyHint" data-noi18n>${glyph}</b>` : '') + `<span>${label}</span>`, 'keyTool ' + cls);
    const tools = [
      tool(quick ? '⇧' : 'SHIFT', 'Mayús', 'LT', 'shift'),
      tool(quick ? ' ' : 'SP', 'Espacio', 'Y', 'space'),
      secret ? tool(quick ? '👁' : 'SHOW', 'Ver', quick ? '' : 'Vista', 'showKey') : quick ? '' : tool('PASTE', 'Pegar', 'Vista'),
      tool(quick ? '⌫' : 'DEL', 'Borrar', 'X', 'erase'),
      tool(quick ? '⏎' : 'OK', 'Aceptar', quick ? 'Start' : 'RT', 'accept')
    ].join('');
    return `<section class="keySheet">
      <div class="keyHead">${window.ICONS?.[secret ? 'lock' : 'keyboard'] || ''}<h2>${esc(title)}</h2>
      <span class="keyBack"><b class="keyHint" data-noi18n>B</b><span>${back ? 'Volver' : 'Cerrar'}</span></span></div>
      ${help ? `<p>${help}</p>` : ''}
      <div class="keyValue" id="${quick ? 'oskV' : 'kbf'}" data-noi18n dir="auto"></div>
      <div class="keyGrid ${quick ? 'keys' : 'kb'}" ${quick ? 'id="oskK"' : ''}>
        ${rows.map((row,i) => [...row].map(c => key(c, `<span data-noi18n>${esc(c)}</span>`, i===0 ? 'number' : i===4 ? 'symbol' : 'letter')).join('')).join('')}
        ${tools}</div></section>`;
  }
  function update(field, value, upper, secret, reveal) {
    if (!field) return;
    const sheet = field.closest('.keySheet');
    const text = secret && !reveal ? '•'.repeat(Array.from(value).length) : value;
    if (text !== field.textContent) field.textContent = text;
    field.scrollLeft = field.scrollWidth;
    if (sheet.dataset.upper !== String(upper)) {
      sheet.dataset.upper = String(upper);
      sheet.querySelector('.shift').setAttribute('aria-pressed', upper);
      for (const b of sheet.querySelectorAll('.letter')) {
        const c = b.dataset.c || b.dataset.act.slice(4);
        b.firstElementChild.textContent = upper ? c.toUpperCase() : c;
      }
    }
    if (secret && sheet.dataset.reveal !== String(reveal)) {
      sheet.dataset.reveal = String(reveal);
      const b = sheet.querySelector('.showKey');
      b.setAttribute('aria-pressed', reveal);
      b.lastElementChild.textContent = reveal ? 'Ocultar' : 'Ver';
    }
  }
  return { layout, update };
})();
