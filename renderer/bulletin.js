
// Modelo de lectura compartido por la portada, la cronología y los marcadores locales.
(() => {
  function canonical(link) {
    try {
      const url = new URL(link);
      if (!['https:','http:'].includes(url.protocol)) return '';
      for (const key of [...url.searchParams.keys()]) if (/^(utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
      url.hash='';
      return url.href;
    } catch { return ''; }
  }
  function article(obj,category) {
    if (!obj || typeof obj.title!=='string' || typeof obj.link!=='string' || obj.link.length>4096) return null;
    const link=obj.link.trim(), title=obj.title.trim().slice(0,480), url=canonical(link);
    if (!url || !title) return null;
    const time=Number(obj.when);
    return {link,url,title,category,src:String(obj.src || new URL(url).hostname).slice(0,120),sum:String(obj.sum || '').slice(0,700),
      img:typeof obj.img==='string' && obj.img.length<4096 && /^https:\/\//i.test(obj.img) ? obj.img : '',
      when:Number.isFinite(time) && time>0 && time<8640000000000000 ? time : 0};
  }
  function unique(stories) {
    const links=new Set(),titles=new Set();
    return stories.filter(n=>{
      if(!n) return false;
      const title=n.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      const long=title.length>28;
      if(links.has(n.url) || (long && titles.has(title))) return false;
      links.add(n.url); titles.add(title);
      return true;
    });
  }
  const latest = lists=>unique(lists.flat().filter(Boolean).sort((a,b)=>b.when-a.when));
  function read(saved,topics) {
    try {
      const items=JSON.parse(saved);
      return Array.isArray(items)?unique(items.slice(0,100).map(n=>n && topics.includes(n.category) ? article(n,n.category):null)):[];
    } catch { return []; }
  }
  const api={article,unique,latest,read};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  else window.PNBulletin=api;
})();

