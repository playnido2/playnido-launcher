const fs = require('node:fs');
const wp = require('../lib/wpmc');
const file = require.resolve('../assets/metacritic-wp.json');
const db = JSON.parse(fs.readFileSync(file,'utf8'));
const rows = db.g.filter(g=>g[3].includes('u0:') && g[3].includes(' '));
const group = {pc:'c',ps:'p',xbox:'x',switch:'s'};
const wait = ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
  let count=0, failed=0;
  for(let i=0;i<rows.length;i+=20){
    const batch = rows.slice(i,i+20);
    const params=new URLSearchParams({action:'query',prop:'revisions',rvprop:'content',rvslots:'main',format:'json',formatversion:2,maxlag:5,titles:batch.map(g=>g[0]).join('|')});
    try{
      const r=await fetch('https://en.wikipedia.org/w/api.php?'+params,{headers:{'User-Agent':'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)'},signal:AbortSignal.timeout(20000)});
      if(!r.ok){ if(r.status===429) break; throw Error(r.status); }
      const j=await r.json();
      for(const page of j.query.pages){
        const g=batch.find(g=>g[0]===page.title);
        const info=wp.parse(page.revisions?.[0]?.slots?.main?.content || '');
        if(!g || !info) continue;
        const old=g[3].split(' ');
        // No cambiar notas ni orden. Completar etiquetas solo si coincide la tabla entera.
        if(old.length!==info.l.length || old.some((v,i)=>+v.split(':')[1]!==info.l[i].s)) continue;
        const next=old.map((v,i)=>{
          const x=info.l[i];
          return v.startsWith('u0:') && group[x.p] ? group[x.p]+x.gen+':'+x.s : v;
        }).join(' ');
        if(next!==g[3]){ g[3]=next; count++; console.log(page.title,next); }
      }
    }catch(e){console.error(e.message); if(++failed>=3) break;}
    await wait(850);
  }
  if(count) fs.writeFileSync(file,JSON.stringify(db));
  console.log({count,failed});
}
main().catch(e=>{console.error(e);process.exitCode=1;});
