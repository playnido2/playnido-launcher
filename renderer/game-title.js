// Nombre de presentación compartido con el proceso principal. Mantener sin cambios
// los identificadores de compra, las rutas de lanzamiento y los nombres de los DLC.
(() => {
  const platform = /(?:^|\s+|\s*[-–—:|]\s*|\s*[(\[])\s*(?:(?:edition|edición|versión|version|para|for|edición para|versión para)\s+)?(?:nintendo switch(?:\s*2)?|switch 2|playstation\s*[345]|ps[345](?:\s*(?:&|y|and|\/)\s*ps[45])?|xbox (?:one|series [xs](?:\s*[|/]\s*s)?)|windows pc|pc|steam|epic games store|gog)(?:\s+(?:edition|version|edición|versión))?\s*[)\]]?$/i;
  function baseTitle(value) {
    const raw = String(value || '').trim();
    const clean = raw.replace(/[®™©]/g, '').replace(/\s+/g,' ').trim();
    let title = clean;
    do {
      if (!platform.test(title)) break;
      const next = title.replace(platform,'').replace(/\s*[-–—:|]\s*$/, '').trim();
      if (!next || next === title) break;
      title = next;
    } while (title);
    return title === clean ? raw : title;
  }
  baseTitle.key = value => baseTitle(value).replace(/[®™©]/g,'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  baseTitle.group = items => {
    const groups = new Map();
    for (const item of items) {
      const key = baseTitle.key(item.title) || item.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return [...groups.values()].flatMap(rows => {
      // Dos productos en la misma tienda pueden ser juegos homónimos.
      if (new Set(rows.map(x => x.store || '1')).size !== rows.length) return rows;
      return [rows.find(x => !x.store) || rows[0]];
    });
  };
  if (typeof module !== 'undefined') module.exports = baseTitle;
  else window.baseTitle = baseTitle;
})();
