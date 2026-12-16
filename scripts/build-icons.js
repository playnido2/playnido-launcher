// Genera renderer/icons.js con los iconos de interfaz (Phosphor, licencia MIT) y los logotipos de marca (Simple Icons, CC0).
// Iconos rellenos, como los de las consolas (los de línea fina que había, Lucide, son los de cualquier web). En la app se
// siguen llamando por su nombre de siempre (I('gamepad-2')…): aquí se dice cuál de Phosphor es cada uno.
const fs = require('fs');
const path = require('path');
const si = require('simple-icons');

const root = path.join(__dirname, '..');
// nombre en la app → [icono de Phosphor, grosor]. Los que son solo un trazo (marca, cruz, flechas…) van en «bold»: rellenos no cambian
const UI = {
  'price-tag': 'tag', 'discount': 'seal-percent', 'news': 'newspaper-clipping', 'palette': 'palette',
  'brush': 'paint-brush', 'redo': 'arrow-clockwise', 'idea': 'lightbulb', 'compass': 'compass',
  'gamepad-2': 'game-controller', 'refresh-cw': ['arrows-clockwise', 'bold'], 'power': ['power', 'bold'], 'maximize': ['arrows-out', 'bold'],
  'monitor-play': 'monitor-play', 'languages': 'translate', 'globe': 'globe', 'settings-2': 'gear-six', 'settings': 'gear-six', 'volume-2': 'speaker-high', 'volume-x': 'speaker-x',
  'user-round-plus': 'user-plus', 'bell': 'bell', 'smile': 'smiley', 'eye': 'eye', 'message-circle': 'chat-circle', 'scissors': 'scissors', 'shirt': 't-shirt', 'crown': 'crown', 'image': 'image', 'shuffle': 'shuffle', 'undo-2': 'arrow-counter-clockwise', 'minus': ['minus', 'bold'], 'tv': 'television-simple', 'clock': 'clock', 'store': 'storefront', 'search': 'magnifying-glass',
  'shopping-cart': 'shopping-cart', 'play': 'play', 'download': 'download-simple', 'circle-check': 'check-circle', 'triangle-alert': 'warning',
  'log-in': 'sign-in', 'log-out': 'sign-out', 'keyboard': 'keyboard', 'zap': 'lightning', 'sparkles': 'sparkle', 'gauge': 'gauge', 'moon': 'moon',
  'layers': 'stack', 'monitor': 'monitor', 'power-off': 'plugs', 'chevron-right': ['caret-right', 'bold'], 'badge-check': 'seal-check',
  'map-pin': 'map-pin', 'landmark': 'bank', 'trending-up': 'trend-up', 'cpu': 'cpu', 'flask-conical': 'flask', 'clapperboard': 'film-slate',
  'wifi-off': ['wifi-slash', 'bold'], 'network': 'network', 'hard-drive': 'hard-drive', 'usb': 'usb', 'disc': 'disc', 'trophy': 'trophy', 'star': 'star', 'check': ['check', 'bold'], 'plus': ['plus', 'bold'],
  'sliders-horizontal': 'sliders-horizontal', 'eye-off': 'eye-slash', 'bluetooth': ['bluetooth', 'bold'], 'bluetooth-searching': ['bluetooth', 'bold'],
  'bluetooth-connected': ['bluetooth-connected', 'bold'], 'bluetooth-off': ['bluetooth-slash', 'bold'], 'headphones': 'headphones', 'mouse': 'mouse',
  'smartphone': 'device-mobile', 'watch': 'watch', 'laptop': 'laptop', 'link': ['link', 'bold'], 'unlink': ['link-break', 'bold'], 'trash-2': 'trash',
  'x': ['x', 'bold'], 'house': 'house', 'library': 'books', 'layout-grid': 'squares-four', 'list': ['list', 'bold'], 'users': 'users',
  'wifi': ['wifi-high', 'bold'], 'cast': 'screencast', 'memory-stick': 'memory', 'timer': 'timer', 'rotate-ccw': ['arrow-counter-clockwise', 'bold'],
  'music': 'music-notes', 'pause': 'pause', 'play-pause': 'play-pause', 'skip-forward': 'skip-forward', 'skip-back': 'skip-back', 'volume-1': 'speaker-low',
  'chat': 'chat', 'key': 'key', 'ticket': 'ticket', 'app-window': 'app-window', 'file': 'file', 'folder-open': 'folder-open', 'film': 'film-slate', 'x-circle': 'x-circle', 'lock': 'lock',
  'arrow-back': ['arrow-u-up-left', 'bold'], 'wallet': 'wallet', 'shield-check': 'shield-check', 'shield-alert': 'shield-warning', 'key-round': 'key',
  'chevron-left': ['caret-left', 'bold'], 'info': 'info', 'scale': 'scales', 'file-text': 'file-text',
  'mail': 'envelope-simple', 'square': ['square', 'bold'], 'square-check': 'check-square',
};

const icons = {};
for (const [n, v] of Object.entries(UI)) {
  const [name, weight] = Array.isArray(v) ? v : [v, ['play','pause','star','square','skip-forward','skip-back','heart','play-pause'].includes(n) ? 'fill' : 'bold'];
  const file = path.join(root, 'node_modules', '@phosphor-icons', 'core', 'assets', weight, `${name}-${weight}.svg`);
  let svg = fs.readFileSync(file, 'utf8');
  svg = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/\s*\n\s*/g, ' ').replace(' xmlns="http://www.w3.org/2000/svg"', ' class="ico" aria-hidden="true"').trim();
  icons[n] = svg;
}
const brands = {};
for (const [k, key] of [['steam', 'siSteam'], ['epic', 'siEpicgames'], ['gog', 'siGogdotcom'], ['playstation', 'siPlaystation'], ['riot', 'siRiotgames'], ['rockstar', 'siRockstargames'], ['ea', 'siEa'], ['ubisoft', 'siUbisoft'], ['battlenet', 'siBattledotnet'],
  ['spotify', 'siSpotify'], ['discord', 'siDiscord'], ['youtube', 'siYoutube'], ['twitch', 'siTwitch'], ['netflix', 'siNetflix'], ['hbomax', 'siHbomax'], ['dazn', 'siDazn'],
  ['crunchyroll', 'siCrunchyroll'], ['movistar', 'siMovistar'], ['humble', 'siHumblebundle']]) {
  brands[k] = `<svg class="brand" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${si[key].path}"/></svg>`;
}
// Xbox y Switch no están en Simple Icons: iconos sencillos propios
brands.xbox = '<svg class="brand" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="9.6" stroke-width="2.2"/><path d="M8 8l8 8M16 8l-8 8" stroke-width="2.8" stroke-linecap="round"/></svg>';
brands.switch = '<svg class="brand" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2" width="8.6" height="20" rx="4.3" fill="currentColor"/><rect x="13.9" y="3" width="7.6" height="18" rx="3.8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6.8" cy="7.6" r="1.9" fill="#000" fill-opacity=".55"/><circle cx="17.7" cy="15.2" r="1.9" fill="currentColor"/></svg>';
const out = `// Generado por scripts/build-icons.js. No editar a mano.\n` +
  `// Iconos de interfaz: Phosphor Icons (https://phosphoricons.com), Copyright (c) 2023 Phosphor Icons, licencia MIT (texto en renderer/licenses.html).\n` +
  `// Logotipos: Simple Icons (https://simpleicons.org), CC0 1.0. Cada marca y logotipo pertenece a su dueño; aquí solo identifican su servicio.\n` +
  `window.ICONS = ${JSON.stringify(icons)};\nwindow.BRANDS = ${JSON.stringify(brands)};\n`;
fs.writeFileSync(path.join(root, 'renderer', 'icons.js'), out);
console.log(`icons.js: ${Object.keys(UI).length} iconos, ${Object.keys(brands).length} marcas`);
