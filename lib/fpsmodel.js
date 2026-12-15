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

function supportedSize(d, size) {
  if (!size || !d?.size) return null;
  return [d.size.w,d.size.h].every((k,i)=>!d.options?.[k] || d.options[k].includes(String(size[i]))) ? size : null;
}

function forecast(p) {
  const measured = ['meas','learn'].includes(p.src);
  // Medir otra resolución o calidad sirve para extrapolar, con menos precisión.
  const projected = measured && !p.sameMeasurement;
  const error = measured ? (projected ? .22 : .09) : p.src === 'est0' ? .32 : .2;
  const top = Math.min(p.T, p.lock ? p.lock * p.pick.mult : Infinity,
    p.gameMax || Infinity,p.driverMax || Infinity);
  const out = Math.max(1, Math.min(top, p.pick.out || 1));
  return {
    low: Math.max(1, Math.floor(out * (1 - error))),
    high: Math.min(top, Math.ceil(out * (1 + error))),
    base: Math.max(1, Math.min(Math.ceil(out / p.pick.mult), p.pick.base)),
    mult:p.pick.mult, generated:!!p.pick.fg,
    measured, projected, gameMax:p.gameMax || 0, source:p.src, short:out < p.T * .95
  };
}

module.exports = {handheld, apuIndex, portableTarget, installFolder, chooseAdapter, cpuBudget, fallbackRequirement, dimensions, savedSize, scaleChoices, supportedSize, forecast};
