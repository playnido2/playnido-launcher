// Heurísticas de primera partida. Ninguna de estas cifras es una medición ni
// un límite del motor. El historial local del juego tiene prioridad.
'use strict';

const path = require('node:path');
const os = require('node:os');
// Un .exe suelto en Descargas no da permiso para tratar todos los
// archivos vecinos como si fueran ajustes de ese juego.
const commonFolders = new Set([os.homedir(),os.tmpdir(),process.env.APPDATA,process.env.LOCALAPPDATA,
  process.env.USERPROFILE,process.env.OneDrive,process.env.ProgramFiles,process.env.ProgramData,
  process.env['ProgramFiles(x86)'],process.env.SystemRoot].filter(Boolean).map(d=>path.resolve(d).toLowerCase()));
function installFolder(dir) {
  if (!dir || typeof dir !== 'string' || !path.isAbsolute(dir)) return null;
  const full = path.resolve(dir), lower = full.toLowerCase(), root = path.parse(full).root;
  if (commonFolders.has(lower) || full === root ||
      /^(?:desktop|downloads|documents|saved games|appdata|escritorio|descargas|documentos|steamapps|gog games|xboxgames|epic games)$/i.test(path.basename(full)) ||
      /[\\/]steamapps[\\/]common$/i.test(full) ||
      (path.dirname(full) === root && /^(?:windows|users|program files(?: \(x86\))?|programdata|games|juegos|steamlibrary)$/i.test(path.basename(full)))) return null;
  return full;
}

function chooseAdapter(list, index) {
  const score = g => {
    const known = index(g.name);
    if (known) return known;
    const discrete = /\b(?:RX|RTX|GTX|Quadro|Titan|Arc [AB]\d{3}|PRO W\d*)\b/i.test(g.name);
    return discrete ? Math.max(.32, Math.min(1.1, (g.vram || 0) / 10240)) : .1;
  };
  return list.filter(g => g?.name && !/basic (?:render|display)|remote display|virtual display|software adapter/i.test(g.name))
    .sort((a,b) => score(b) - score(a) || b.vram - a.vram)[0] || null;
}

// Perfil orientativo cuando DXGI solo dice «AMD Radeon Graphics».
function handheld(device, cpu) {
  const name = (device || '')+' '+(cpu || '');
  if (/steam deck|valve\s+(?:jupiter|galileo)|AMD Custom APU (?:0405|0932)|AMD (?:Aerith|Sephiroth)/i.test(name)) return 'Steam Deck';
  if (/rog (?:xbox )?ally|\bRC(?:71L|72LA|73XA|73YA)\b/i.test(name)) return 'ROG Ally';
  if (/legion\s*go|legion\s+8apu1|lenovo\s+(?:83E1|83L3|83N6)\b/i.test(name)) return 'Legion Go';
  if (/MSI\s+Claw|\bClaw (?:A1M|[78] AI)/i.test(name)) return 'MSI Claw';
  if (/ayaneo|aya neo/i.test(name)) return 'AYANEO';
  if (/one[x ]player|onexfly|onexmini/i.test(name)) return 'ONEXPLAYER';
  if (/\bGPD\b.*(?:WIN|G16|G161|G162)/i.test(name)) return 'GPD Win';
  if (/Ryzen (?:AI )?Z[12]\b/i.test(name)) return 'Ryzen Z';
  return null;
}
function apuIndex(label, cpu, gpu) {
  if (!label || !gpu || !['amd','intel'].includes(gpu.vendor) ||
      /\b(?:RX|PRO|Arc [AB]\d{3})\b/i.test(gpu.name)) return null;
  if (label === 'Steam Deck') return .16;
  if (/Z2 Extreme|HX 37[05]|890M|140V/i.test(cpu+' '+gpu.name)) return .39;
  if (/Z1 Extreme|Z2\b(?! (?:Go|A)\b)|7840|8840|780M/i.test(cpu+' '+gpu.name)) return .30;
  if (/Z1\b|Z2 A\b/i.test(cpu)) return .17;
  return .23;
}
function portableTarget(hz, battery) {
  if (!battery) return Math.min(60,hz);
  // Divisores del refresco para repartir los fotogramas de manera uniforme.
  const options = [40,45,48,36,30];
  return options.find(n=>n<=hz && Math.abs(hz - n*Math.round(hz/n))<=1) || Math.min(40,hz);
}

function cpuIndex(cpu) {
  const name = String(cpu?.name || '');
  const ryzen = name.match(/\bRyzen(?:\s+(?:AI|PRO))?\s+[3579]\s+(?:PRO\s+)?([1-9])\d{3}/i);
  const core = name.match(/\bi[3579][ -]+(\d{1,2})\d{3}/i);
  let speed = null;
  if (ryzen) {
    const series = +ryzen[1];
    speed = series >= 9 ? 1.2 : series >= 7 ? 1.07 : series >= 5 ? .87 : series >= 3 ? .69 : .52;
    if (/X3D/i.test(name)) speed *= 1.12;
  } else if (core) {
    const gen = +core[1];
    speed = gen >= 13 ? 1.07 : gen >= 12 ? 1 : gen >= 10 ? .74 : gen >= 8 ? .63 : .48;
  } else if (/Core Ultra|Ryzen AI/i.test(name)) speed = 1;
  const threads = +cpu?.threads || 0, cores = +cpu?.cores || Math.ceil(threads / 2);
  if (!speed && !cores) return null;
  const resources = cores <= 0 ? 1 : cores <= 2 ? .54 : cores <= 4 ? .8 : cores <= 6 ? .94 : 1;
  return (speed || .84) * resources * (/\d(?:U|Y)\b|Celeron|Pentium/i.test(name) ? .8 : 1);
}

function cpuBudget(cpu, req, battery) {
  const idx = cpuIndex(cpu);
  if (!idx) return null;
  const reference = cpuIndex({name:req?.cpu});
  const referenceFps = req?.fps || 60;
  // Hay margen por encima del perfil recomendado. No atribuir a la GPU
  // toda la mejora al reducir la resolución de un juego limitado por CPU.
  const nominal = reference ? referenceFps * (req.min ? 1.35 : 1.8) / reference : 145;
  const memory = cpu.ramMB && cpu.ramMB < 9000 ? .82 : 1;
  return Math.max(15, Math.round(nominal * idx * memory * (battery ? .8 : 1)));
}

function fallbackRequirement(tech, profile) {
  // Sin requisitos publicados, el motor y las opciones de este juego dan
  // una pista mejor que dar el mismo coste a todo el catálogo.
  const modern = tech?.dlssg || tech?.fsrfg || tech?.xefg || profile?.rt;
  const basic = tech?.api?.d3d9 && !tech.api.d3d12 && !tech.api.d3d11;
  const idx = modern ? 1 : basic ? .22 : profile?.engine === 'unity' ? .48
    : tech?.api?.d3d12 || tech?.dlss || tech?.xess ? .85 : .7;
  return {idx, res:1080, fps:60, heuristic:true};
}

// Recuperar el tamaño elegido por el jugador, sin confundirlo con una bajada
// temporal del propio plan en la sesión anterior.
function savedSize(size, values, previous) {
  if (!size) return null;
  const original = k => {
    const v = values[k];
    const record = previous?.sets?.find(item=>item.k === k);
    if (record && String(v) === String(record.v) && record.prev != null) return Number(record.prev);
    return Number(v);
  };
  const w = original(size.w), h = original(size.h);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 640 || h < 360 ||
      w > 16384 || h > 16384 || w/h < 1 || w/h > 4) return null;
  return {w,h};
}

function dimensions(screen, height, modes) {
  if (height === screen.h) return [screen.w, screen.h];
  const aspect = screen.w / screen.h;
  const match = modes?.find(m => m[1] === height && Math.abs(m[0]/m[1] - aspect) < .02 && m[2] >= screen.hz - 1);
  if (match) return match.slice(0,2);
  // Si el controlador ha dado una lista, no presuponer otros modos.
  if (modes?.length) return null;
  if (Math.abs(aspect - 1.6) < .01 && [800,1000,1200,1600].includes(height)) return [Math.round(1.6*height), height];
  if (Math.abs(aspect - 16/9) > .01 || ![720,900,1080,1440,2160].includes(height)) return null;
  return [Math.round(aspect * height), height];
}

function scaleChoices(d) {
  const values = d?.options?.[d.res?.key];
  if (!values) return null;
  const ratios = values.filter(v=>/^\d+(\.\d+)?%?$/.test(v))
    .map(v=>+(parseFloat(v)*(d.res.div || 1)).toFixed(3))
    .filter(n=>n >= 25 && n <= 100);
  return [...new Set(ratios)].sort((a,b)=>b-a);
}
function savedScale(d,values,previous) {
  const k = d?.res?.key;
  if (!k || d.res.cv) return null;
  const rec = previous?.sets?.find(item=>item.k===k);
  const v = rec && rec.prev!=null && String(values[k])===String(rec.v) ? rec.prev : values[k];
  const percent = parseFloat(v)*(d.res.div || 1);
  return percent>=d.res.min && percent<100 ? percent : null;
}

function supportedSize(d, size) {
  if (!size || !d?.size) return null;
  return [d.size.w,d.size.h].every((k,i)=>!d.options?.[k] || d.options[k].includes(String(size[i]))) ? size : null;
}

// Las lecturas son instantáneas de la telemetría, no tiempos por fotograma.
// Descartar sólo un valor extremo aislado entre dos lecturas semejantes.
// Se conservan las caídas sostenidas y las secuencias de carga alta de GPU.
function cleanSession(rows, target) {
  const valid = rows.filter(z => Number.isFinite(z?.fps) && z.fps > 0 && z.fps <= 2000)
    .map(z => Number.isFinite(z.gpu) && z.gpu >= 0 && z.gpu <= 100 ? z : {...z,gpu:-1});
  // Un menú a 30/60 con muy poca carga al principio puede ocultar la partida.
  // Exigir un cambio de régimen claro y una ventana completa de juego posterior.
  const cap=valid[0]?.fps < 45 ? 30 : 60;
  const change=valid.findIndex(z => Math.abs(z.fps-cap)>1 || z.gpu < 0 || z.gpu > 30);
  const play=valid.slice(change,change+45);
  let start=change>=15 && play.length===45 && play.filter(z=>z.gpu>=65 && Math.abs(z.fps-cap)>cap*.1).length>=32 ? change : 0;
  // El arranque puede alternar entre vídeo y menú. Recortar únicamente
  // los extremos de poca carga y cadencia baja si hay juego entre ellos.
  let stop=valid.length;
  if (target>60) {
    const idle=z=>z.gpu>=0 && z.gpu<=25 && z.fps<=Math.min(61,target*.85);
    const playing=group=>group.length===GPU_WINDOW && group.every(z=>
      z.gpu>=35 && z.fps>=target*.95 && z.fps<=target*1.03);
    let a=0, b=stop;
    while (a<b && idle(valid[a])) a++;
    while (b>a && idle(valid[b-1])) b--;
    if (a>=5 && playing(valid.slice(a,a+GPU_WINDOW))) start=Math.max(start,a);
    if (stop-b>=5 && b>=GPU_WINDOW && playing(valid.slice(b-GPU_WINDOW,b))) stop=b;
  }
  // Pausas con limitador propio entre dos tramos de juego. Hace falta
  // evidencia a ambos lados para no descartar una sección exigente de CPU.
  const playing=valid.slice(start,stop), idle=new Set();
  const active = (rows,rate) => rows.length===18 &&
    rows.filter(z=>(z.gpu>=65 || (target>60 && z.gpu>=35 && Math.abs(z.fps-target)<=target*.03)) &&
      Math.abs(z.fps-rate)>rate*.12).length>=14;
  for(let i=18;i<playing.length-18;) {
    const rate=[30,40,45,50,60,90,120].find(f=>Math.abs(f-playing[i].fps)<=1);
    if(!rate || playing[i].gpu<0 || playing[i].gpu>25) {i++; continue;}
    let end=i;
    while(end<playing.length && playing[end].gpu>=0 && playing[end].gpu<=25 && Math.abs(rate-playing[end].fps)<=1) end++;
    if (end-i>=12 && active(playing.slice(i-18,i),rate) && active(playing.slice(end,end+18),rate))
      for(let j=i;j<end;j++) idle.add(j);
    i=end;
  }
  return playing.filter((z,i,valid) => {
    if (idle.has(i)) return false;
    const a=valid[i-1], b=valid[i+1];
    if (!a || !b || Math.abs(a.fps-b.fps) > Math.min(a.fps,b.fps)*.15) return true;
    return !(z.fps > Math.max(a.fps,b.fps)*3 ||
      (z.gpu >= 0 && z.gpu < 25 && z.fps < Math.min(a.fps,b.fps)*.22));
  });
}


const OK_FRAC = .95, OK_FLOOR = .97;
const GPU_GOAL = Object.freeze({min:90, max:95});
const GPU_WINDOW = 24;
// Las sesiones cortas solo permiten probar calidad cuando hay margen claro
// y todas las muestras activas mantienen el objetivo. La verificación de
// una prueba ya aplicada también puede detectar una caída sostenida.
function shortGpuRun(rows,target,trial=false) {
  if (rows.length<GPU_WINDOW || !(target>0) ||
      !rows.every(z=>Number.isFinite(z.gpu) && z.gpu>=35 && z.gpu<=100 && z.fps>0 && z.fps<=target*1.02)) return false;
  if (trial && rows.slice(-12).every(z=>z.gpu>=90 && z.fps<target*.95)) return true;
  if (!rows.every(z=>z.fps>=target*.97)) return false;
  return trial || (rows.every(z=>z.gpu<90) && gpuBudget(rows,[]).load<=80);
}

// Usar la carga del tramo exigente y comprobar por separado las caídas de FPS.
// Los huecos en la telemetría y los ceros del contador no son margen libre.
function gpuBudget(rows, below) {
  const readings = group => group.map(z=>z.gpu).filter(v=>Number.isFinite(v) && v>=5 && v<=100).sort((a,b)=>a-b);
  const p75 = a => a[Math.floor((a.length-1)*.75)];
  const all = readings(rows), slow = readings(below);
  const valid = all.length >= Math.max(10,rows.length*.75) &&
    (below.length < 5 || slow.length >= below.length*.75);
  if (!valid) return {load:null, spare:false};
  const load = Math.max(p75(all), below.length >= 5 ? p75(slow) : 0);
  const peaks = all.filter(v=>v>GPU_GOAL.max).length;
  return {load, spare:load < GPU_GOAL.min && peaks <= all.length*.1};
}

// Una configuración por partida. Si dos opciones llegan a la franja, preferir
// la más cercana al centro. Con pasos grandes, quedarse en el mejor que cabe.
function gpuUpgrade(load, options) {
  if (!(load>=5 && load<GPU_GOAL.min)) return null;
  const goal = (GPU_GOAL.min+GPU_GOAL.max)/2;
  let best = null;
  for (const option of options) {
    const expected = load * option.cost;
    if (!(expected>load && expected<=GPU_GOAL.max)) continue;
    if (!best || Math.abs(expected-goal)<Math.abs(best.expected-goal))
      best = {...option,expected};
  }
  return best;
}

// (18-12-2026, el usuario: «si el juego me va a menos del 95 % de uso de GPU casi todo el rato al FPS objetivo, que aumente la calidad del
// reescalado») gpuUnder: la GPU por debajo de GPU_GOAL.max en casi todas las lecturas (GPU_MOST). upscaleUpgrade: el paso de escalado de
// más calidad más cercano -el de menor coste-, aunque la previsión pase del 95 %: se prueba y, si deja de llegar, se devuelve (gpuTrial)
const GPU_MOST = .9;
// (18-12-2026, el usuario, con Crimson Desert: «tiene que ser la mayoría del tiempo, que es in-game») GPU_MAJORITY: la parte de la partida
// que basta -en el objetivo y con la GPU por debajo de GPU_GOAL.max- aunque el resto (cinemáticas, escenas sueltas) no llegue
const GPU_MAJORITY = .7;
// (18-12-2026, The Witcher 3: menús y cargas con la GPU al 3-7 % y a 28-60 FPS contaban como «no llega») solo cuenta lo jugado: la GPU
// al 25 % o más (como active en lib/fpsobjetivo.js)
function gpuMostly(rows, outs, threshold) {
  const valid = rows.filter(z=>Number.isFinite(z.gpu) && z.gpu>=0 && z.gpu<=100).length;
  if (!(threshold>0) || valid < Math.max(10,rows.length*.75)) return false;
  const live = rows.flatMap((z,i)=>Number.isFinite(z.gpu) && z.gpu>=25 && z.gpu<=100 ? [i] : []);
  if (live.length < Math.max(10,rows.length*.4)) return false;
  const ok = live.filter(i=>outs[i]>=threshold && rows[i].gpu<GPU_GOAL.max).length;
  return ok >= live.length*GPU_MAJORITY;
}
// (la carga de la parte jugada en el objetivo -P75-: con ella se elige el paso en una prueba por mayoría; la de los bajones no cuenta)
function gpuMostlyLoad(rows, outs, threshold) {
  const a = rows.flatMap((z,i)=>outs[i]>=threshold && Number.isFinite(z.gpu) && z.gpu>=25 && z.gpu<=100 ? [z.gpu] : []).sort((x,y)=>x-y);
  return a.length ? a[Math.floor((a.length-1)*.75)] : null;
}
function gpuUnder(rows) {
  const a = rows.map(z=>z.gpu).filter(v=>Number.isFinite(v) && v>=5 && v<=100);
  if (a.length < Math.max(10,rows.length*.75)) return false;
  return a.filter(v=>v<GPU_GOAL.max).length >= a.length*GPU_MOST;
}
function upscaleUpgrade(load, options) {
  if (!(load>=5)) return null;
  let best = null;
  for (const option of options)
    if (option.cost>1 && (!best || option.cost<best.cost)) best = option;
  return best && {...best,expected:load*best.cost};
}

function sessionStats(real, target, slow) {
  const threshold = target * (slow ? OK_FLOOR : OK_FRAC);
  const pct = (key,n) => {
    const a = real.map(z => z[key]).sort((a,b) => a-b);
    return Math.round(a[Math.floor((a.length-1)*n)] || 0);
  };
  let run=0, sustained=0, longest=0;
  let runBases=[], stressBase=Infinity;
  function endRun() {
    // Un tramo largo puede desaparecer del percentil 10 de una partida.
    // Separa su mediana de la cifra que se muestra como percentil.
    if (runBases.length>=Math.max(15,Math.ceil(real.length*.05))) {
      runBases.sort((a,b)=>a-b);
      stressBase=Math.min(stressBase,runBases[Math.floor(runBases.length/2)]);
    }
    runBases=[];
  }
  for (const z of real) {
    run=z.out < threshold ? run+1 : 0;
    if (run) { longest=Math.max(longest,run); runBases.push(z.base); }
    else if (runBases.length) endRun();
    if (run >= 3) sustained += run === 3 ? 3 : 1;
  }
  endRun();
  const n=real.length, reached=real.filter(z => z.out>=threshold).length / Math.max(1,n);
  const low=pct('out',.1);
  const rough = Number.isFinite(stressBase) || sustained >= Math.max(6, Math.ceil(n*.12)) ||
    (n >= 45 && low < target * .90);
  return {low,lowBase:pct('base',.1),high:pct('out',.9), threshold, reached, rough,
    longest, stressBase:Number.isFinite(stressBase) ? Math.round(stressBase) : 0,
    sustained, ready:!rough && reached >= .9 && low >= target * .9};
}

function effectiveTarget(p) {
  return Math.min(p.T, p.gameMax || Infinity, p.driverMax || Infinity,
    p.lock ? p.lock * p.pick.mult : Infinity);
}

function matchingSample(p) {
  const m = p.sameMeasurement && p.observed;
  return m && (!m.target || m.target === effectiveTarget(p)) ? m : null;
}

// Sólo proponer una meta alternativa si la limita el juego o hay mediciones
// recientes con el MISMO plan. No cambiar nunca la meta sin la elección del jugador.
function targetSuggestion(p, choices) {
  let budget=effectiveTarget(p), reason='cap';
  if (!(budget < p.T*OK_FRAC)) {
    const m=matchingSample(p);
    if (!m || m.n<45 || !(m.low>0) || !(m.out>0) || !(m.reached<.8 || m.rough)) return null;
    budget=Math.min(m.out,Math.max(m.out*.75, m.low));
    reason='session';
  }
  const fps = Math.max(0,...choices.filter(n=>n>=Math.max(30,p.slow ? p.floor : 0) && n <= budget*1.025 && n<p.T*OK_FRAC));
  return fps ? {fps,reason} : null;
}

function forecast(p) {
  const sample = matchingSample(p);
  const measured = !!sample || ['meas','learn'].includes(p.src);
  // Medir otra resolución o calidad sirve para extrapolar, con menos precisión.
  const projected = measured && (!p.sameMeasurement || !!p.observed && !sample);
  const error = measured ? (projected ? .22 : .09) : p.src === 'est0' ? .32 : .2;
  const top = effectiveTarget(p);
  const out = Math.max(1, Math.min(top, p.pick.out || 1));
  if (sample?.low > 0 && sample.high >= sample.low && sample.n >= 45) {
    return {low:sample.low,high:sample.high,
      base:sample.base,mult:p.pick.mult,generated:!!p.pick.fg,measured:true,
      projected:false,observed:true,source:p.src,gameMax:p.gameMax || 0,
      short:sample.out < p.T*OK_FRAC || sample.rough || sample.reached < .75};
  }
  return {
    low: Math.max(1, Math.floor(out * (1 - error))),
    high: Math.min(top, Math.ceil(out * (1 + error))),
    base: Math.max(1, Math.min(Math.ceil(out / p.pick.mult), p.pick.base)),
    mult:p.pick.mult, generated:!!p.pick.fg,
    measured, projected, gameMax:p.gameMax || 0, source:p.src, short:out < p.T * OK_FRAC
  };
}

module.exports = {OK_FRAC, OK_FLOOR, GPU_GOAL, GPU_WINDOW, shortGpuRun, gpuBudget, gpuUpgrade, GPU_MOST, GPU_MAJORITY, gpuMostly, gpuMostlyLoad, gpuUnder, upscaleUpgrade, targetSuggestion, cleanSession, sessionStats, handheld, apuIndex, portableTarget, installFolder, chooseAdapter, cpuBudget, fallbackRequirement, dimensions, savedSize, savedScale, scaleChoices, supportedSize, forecast};
