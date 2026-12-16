// Kundenprojekt als eine Datei (.poolmaris): Konfiguration + Gartenfotos + alles, was die KI dazu berechnet hat
// (Tiefe, ergänzte Bereiche, Lage der Fotos). Beim Öffnen wird nichts neu gerechnet – der Garten steht in Sekunden.
// Alles bleibt lokal: Die Datei wird heruntergeladen bzw. vom eigenen Rechner geöffnet, nichts wird gesendet.
//
// Aufbau der Datei:
//   8 Byte Kennung „PMPRJ01\n“ · 4 Byte Länge des Kopfes (little endian) · Kopf (JSON, UTF-8) · Datenteile
// Der Kopf nennt jeden Datenteil mit Start, Länge, Prüfsumme (CRC-32) und Art: „roh“ (Bild) oder „f32gz“ (Tiefe:
// Bytes nach Stellen sortiert und mit gzip gepackt – verlustfrei). Eine beschädigte Datei wird so sicher erkannt.

import { VERSION } from './version.js';

const KENNUNG = 'PMPRJ01\n';
export const PROJEKT_FORMAT = 'poolmaris-projekt';
export const PROJEKT_ENDUNG = '.poolmaris';
const MAX_KOPF = 8 * 1024 * 1024, MAX_SEITE = 8192;

/** Ist das eine Projektdatei? (an der Kennung erkennbar, unabhängig vom Dateinamen) */
export async function istProjekt(datei) {
  const b = new Uint8Array(await datei.slice(0, KENNUNG.length).arrayBuffer());
  return new TextDecoder().decode(b) === KENNUNG;
}

/** Dateiname aus Kunde/Projekt, z. B. „Mueller-2026-12-16.poolmaris“ (Zeichen, die Windows nicht erlaubt, entfernt). */
export function projektDateiname(kunde) {
  const k = String(kunde ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '').slice(0, 60);
  return `${k || 'poolmaris-projekt'}-${new Date().toISOString().slice(0, 10)}${PROJEKT_ENDUNG}`;
}

// ---------- Prüfsumme (CRC-32, wie in ZIP/PNG) ----------
const CRC_TAB = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(u8) { let c = -1; for (let i = 0; i < u8.length; i++) c = CRC_TAB[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }

// ---------- Packen und Entpacken der Tiefe ----------
const gzipDa = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

async function f32Packen(f32) {
  const n = f32.length, b = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength), s = new Uint8Array(b.length);
  for (let i = 0; i < n; i++) { const j = i * 4; s[i] = b[j]; s[n + i] = b[j + 1]; s[2 * n + i] = b[j + 2]; s[3 * n + i] = b[j + 3]; }
  if (!gzipDa) return { art: 'f32', daten: s };
  return { art: 'f32gz', daten: new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()) };
}
/** Entpackt genau n Zahlen; liefert die Datei mehr oder weniger, gilt sie als beschädigt (auch Schutz vor „Zip-Bomben“). */
async function f32Entpacken(teil, art, n) {
  const soll = n * 4;
  let s;
  if (art === 'f32') s = teil;
  else if (art === 'f32gz') {
    if (!gzipDa) throw new Error('Dieser Browser kann die Projektdatei nicht entpacken – bitte die Desktop-App oder Chrome verwenden.');
    const leser = new Blob([teil]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    s = new Uint8Array(soll); let pos = 0;
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      if (pos + value.length > soll) { leser.cancel(); throw new Error('beschädigt'); }
      s.set(value, pos); pos += value.length;
    }
    if (pos !== soll) throw new Error('beschädigt');
  } else throw new Error('beschädigt');
  if (s.length !== soll) throw new Error('beschädigt');
  const aus = new Float32Array(n), b = new Uint8Array(aus.buffer);
  for (let i = 0; i < n; i++) { const j = i * 4; b[j] = s[i]; b[j + 1] = s[n + i]; b[j + 2] = s[2 * n + i]; b[j + 3] = s[3 * n + i]; }
  return aus;
}

// ---------- Bilder ----------
const canvasZuBlob = (c, typ, q) => new Promise((ok, f) => c.toBlob((b) => (b ? ok(b) : f(new Error('Bild konnte nicht gespeichert werden.'))), typ, q));
/** Foto als Datei: das geladene Original (bzw. die verkleinerte Fassung); Formate, die nicht jeder Browser kann (HEIC), als JPG. */
async function fotoBlob(b) {
  if (b.datei && /^image\/(jpeg|png|webp)$/.test(b.datei.type)) return b.datei;
  const c = document.createElement('canvas'); c.width = b.bild.naturalWidth; c.height = b.bild.naturalHeight;
  c.getContext('2d').drawImage(b.bild, 0, 0);
  return canvasZuBlob(c, 'image/jpeg', 0.92);
}
function bildAusBlob(blob) {
  const url = URL.createObjectURL(blob);
  return new Promise((ok, f) => { const i = new Image(); i.onload = () => ok({ img: i, url }); i.onerror = () => { URL.revokeObjectURL(url); f(new Error('beschädigt')); }; i.src = url; });
}

/**
 * Projektdatei schreiben. fotos: Gartenfotos der KI-Ansicht ({ bild, datei, name, exif, tiefe, hgTiefe, fuellBild,
 * yaw, pos, kippung, quelle, abgleich, raumKamera }). Rückgabe: Blob.
 */
export async function projektSchreiben({ kunde, konfiguration, genau, raumRichtung, fotos }) {
  const teile = [], daten = [];
  let start = 0;
  const teil = async (name, art, x) => {
    const bytes = x instanceof Blob ? new Uint8Array(await x.arrayBuffer()) : x;
    teile.push({ name, art, typ: x.type || undefined, start, laenge: bytes.length, crc: crc32(bytes) }); daten.push(bytes); start += bytes.length;
    return name;
  };
  const tiefeTeil = async (name, t) => { const { daten: d, ...meta } = t, p = await f32Packen(d); return { teil: await teil(name, p.art, p.daten), meta }; };
  const kopfFotos = [];
  for (let i = 0; i < fotos.length; i++) {
    const b = fotos[i], f = `foto${i + 1}`;
    const eintrag = {
      name: b.name, exif: b.exif ?? null, yaw: b.yaw, pos: b.pos, kippung: b.kippung ?? 0, quelle: b.quelle ?? null,
      abgleich: b.abgleich ?? null, raumKamera: b.raumKamera ?? null,
      bild: await teil(`${f}/bild`, 'roh', await fotoBlob(b)),
      tiefe: await tiefeTeil(`${f}/tiefe`, b.tiefe),
    };
    if (b.hgTiefe) eintrag.hgTiefe = await tiefeTeil(`${f}/hintergrund-tiefe`, b.hgTiefe);
    if (b.fuellBild) eintrag.fuellBild = await teil(`${f}/ergaenzt`, 'roh', await canvasZuBlob(b.fuellBild, 'image/png'));
    kopfFotos.push(eintrag);
  }
  // version = Aufbau der Datei; programm = Programmversion, mit der gespeichert wurde (nur zur Nachverfolgung)
  const kopf = { format: PROJEKT_FORMAT, version: 1, programm: VERSION, gespeichert: new Date().toISOString(), kunde: kunde || '', konfiguration,
    ki: { genau: !!genau, raumRichtung: raumRichtung || 0, fotos: kopfFotos }, teile };
  const json = new TextEncoder().encode(JSON.stringify(kopf));
  const laenge = new Uint8Array(4); new DataView(laenge.buffer).setUint32(0, json.length, true);
  return new Blob([KENNUNG, laenge, json, ...daten], { type: 'application/octet-stream' });
}

/**
 * Projektdatei lesen und alles prüfen, bevor etwas übernommen wird. Rückgabe: { kunde, gespeichert, konfiguration,
 * genau, raumRichtung, fotos } – fotos fertig für die KI-Ansicht (Bild geladen, Tiefe als Zahlenfeld).
 * Fehler: verständliche Meldung; die laufende Ansicht bleibt dann unverändert.
 */
export async function projektLesen(datei) {
  const meldung = (text) => Object.assign(new Error(text), { nutzer: true }); // erwarteter Fall: Meldung zeigen, nicht als Programmfehler protokollieren
  const kaputt = () => meldung(`„${datei.name}“ ist beschädigt oder keine vollständige poolmaris-Projektdatei.`);
  const fotos = [];
  try {
    if (datei.size < 12 || !(await istProjekt(datei))) throw kaputt();
    const k = KENNUNG.length, n = new DataView(await datei.slice(k, k + 4).arrayBuffer()).getUint32(0, true);
    if (!(n > 0 && n <= MAX_KOPF && k + 4 + n <= datei.size)) throw kaputt();
    let kopf;
    try { kopf = JSON.parse(new TextDecoder().decode(await datei.slice(k + 4, k + 4 + n).arrayBuffer())); } catch { throw kaputt(); }
    if (!kopf || kopf.format !== PROJEKT_FORMAT || !Array.isArray(kopf.teile) || !Array.isArray(kopf.ki?.fotos)) throw kaputt();
    if (kopf.version !== 1) throw meldung(`„${datei.name}“ stammt aus einer neueren Version der App – bitte die App aktualisieren.`);
    if (kopf.ki.fotos.length > 4) throw kaputt();
    const basis = k + 4 + n, teile = new Map();
    for (const t of kopf.teile) {
      if (typeof t?.name !== 'string' || !Number.isSafeInteger(t.start) || !Number.isSafeInteger(t.laenge) || t.start < 0 || t.laenge < 0
        || basis + t.start + t.laenge > datei.size || teile.has(t.name) || !Number.isInteger(t.crc)) throw kaputt();
      teile.set(t.name, t);
    }
    const bytesVon = async (t) => { // Teil lesen und Prüfsumme vergleichen
      const u8 = new Uint8Array(await datei.slice(basis + t.start, basis + t.start + t.laenge).arrayBuffer());
      if (crc32(u8) !== t.crc) throw kaputt();
      return u8;
    };
    const blobVon = async (name) => {
      const t = teile.get(name); if (!t || t.art !== 'roh') throw kaputt();
      return new Blob([await bytesVon(t)], { type: /^image\/(jpeg|png|webp)$/.test(t.typ) ? t.typ : '' });
    };
    const tiefeVon = async (e) => {
      const t = teile.get(e?.teil), m = e?.meta;
      if (!t || !m || !Number.isInteger(m.breite) || !Number.isInteger(m.hoehe) || m.breite < 2 || m.hoehe < 2 || m.breite > MAX_SEITE || m.hoehe > MAX_SEITE) throw kaputt();
      return { ...m, daten: await f32Entpacken(await bytesVon(t), t.art, m.breite * m.hoehe) };
    };
    const zahl = (x) => typeof x === 'number' && Number.isFinite(x);
    for (const e of kopf.ki.fotos) {
      if (!zahl(e?.yaw) || !zahl(e?.pos?.x) || !zahl(e?.pos?.z)) throw kaputt();
      const blob = await blobVon(e.bild), { img, url } = await bildAusBlob(blob);
      const foto = { bild: img, url, datei: blob, name: String(e.name ?? `Foto ${fotos.length + 1}`), exif: e.exif && typeof e.exif === 'object' ? e.exif : null,
        yaw: e.yaw, pos: { x: e.pos.x, z: e.pos.z }, kippung: zahl(e.kippung) ? e.kippung : 0, kalib: null };
      fotos.push(foto);                                               // schon hier, damit im Fehlerfall alle URLs freigegeben werden
      if (typeof e.quelle === 'string') foto.quelle = e.quelle;
      if (e.abgleich && typeof e.abgleich === 'object') foto.abgleich = e.abgleich;
      if (zahl(e.raumKamera?.neigung) && zahl(e.raumKamera?.roll)) foto.raumKamera = { neigung: e.raumKamera.neigung, roll: e.raumKamera.roll };
      foto.tiefe = await tiefeVon(e.tiefe);
      if (e.hgTiefe) foto.hgTiefe = await tiefeVon(e.hgTiefe);
      if (e.fuellBild) { // ergänztes Bild wieder als Zeichenfläche (wie direkt nach der Berechnung)
        const { img: f, url: fu } = await bildAusBlob(await blobVon(e.fuellBild));
        const c = document.createElement('canvas'); c.width = f.naturalWidth; c.height = f.naturalHeight; c.getContext('2d').drawImage(f, 0, 0);
        URL.revokeObjectURL(fu); foto.fuellBild = c;
      }
    }
    if (!kopf.konfiguration || typeof kopf.konfiguration !== 'object') throw kaputt();
    return { kunde: typeof kopf.kunde === 'string' ? kopf.kunde.slice(0, 80) : '', gespeichert: kopf.gespeichert, konfiguration: kopf.konfiguration,
      genau: kopf.ki.genau === true, raumRichtung: Number.isInteger(kopf.ki.raumRichtung) ? kopf.ki.raumRichtung : 0, fotos };
  } catch (err) {
    fotos.forEach((f) => URL.revokeObjectURL(f.url));
    if (err.message === 'beschädigt') throw kaputt();
    throw err;
  }
}
