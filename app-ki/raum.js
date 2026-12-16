// Fotos räumlich zueinander einordnen – mit dem Raum-Modell „Depth Anything 3“ (Base, 4 Ansichten, Apache-2.0).
// Lokal, ohne Internet: Das Modell liegt in modelle/ und rechnet im Browser (raum-worker.js).
//
// Was das Modell kann: Es bekommt 4 Bilder gleichzeitig und schätzt aus dem Bildinhalt, wo jede Kamera stand und
// wohin sie geschaut hat (Drehung und Standort, Maßstab unbekannt). GPS und Kompass braucht es dafür nicht.
//
// Wie wir es nutzen (alle Werte begründet, nichts an einzelne Fotos angepasst):
//  – Jedes Bild geht als quadratischer Mittelausschnitt hinein (so wurde das Modell trainiert; gestauchte
//    Querformate waren im Test deutlich ungenauer).
//  – Jedes 4er-Fenster enthält das Hauptfoto, bis zu 2 weitere Fotos und eine vergrößerte Kopie (Zoom) des
//    Hauptfotos als KONTROLLE: Deren richtige Antwort ist bekannt (gleicher Standort, Blickrichtung 0°). Weicht das
//    Modell dort ab, ist das ganze Fenster unzuverlässig – das wird ehrlich als „unsicher“ angezeigt.
//  – Ist noch ein Platz frei, kommt ein schon eingeordnetes Foto als Anker dazu (echte zusätzliche Ansicht);
//    gibt es keins (nur 2 Fotos), ein Zoom des neuen Fotos – ebenfalls mit bekannter Antwort, also zweite Kontrolle.
//  – Kopien desselben Bildes verwirren das Modell (im Test bis 75° falsch) – deshalb Zoom statt Kopie.
//  – „Oben“ ist die Senkrechte der Bodenebene, die das Modell selbst rekonstruiert (Rasen/Terrasse im unteren
//    Bildteil aller Fotos) – nicht das Mittel der Kamera-Achsen, das bei gleichen Blickrichtungen mitkippt.
//  – Aus dieser Bodenebene kommen auch Neigung und Seitenkippung jeder Kamera. Die App übernimmt sie für die
//    Darstellung, statt sie je Foto aus dem Horizont zu raten (bei verdecktem Horizont, z. B. vor einer Hauswand,
//    lag diese Schätzung im Test 10° daneben – der Boden erschien dann doppelt so weit weg).
//  – Maßstab: Kamerahöhe über dem Boden im Modell ↔ Kamerahöhe der App (Meter). Im Test mit GPS genauer als der
//    frühere Vergleich der Tiefen. Rückfall: Tiefe des Hauptfotos (Meter) gegen Tiefe des Modells.
//  – Standort-Prüfung: Alle Fotos werden aus Hand- bzw. Augenhöhe gemacht (etwa 1,3–1,9 m). Liefert das Modell
//    Kamerahöhen, die stärker als um den Faktor HOEHEN_SPANNE voneinander abweichen, passt seine Geometrie nicht –
//    der Standort gilt dann als unsicher (die Richtung kann trotzdem stimmen).

const MODELL_URL = new URL('./modelle/da3-base-4view-fp16.onnx', import.meta.url).href;
const N = 504;                                   // Bildgröße des Modells
const ZOOM = 0.7;                                // Kontroll-Ausschnitt: 70 % der Mitte
const PRUEF_GRENZE = 5;                          // Grad: Kontrolle weicht mehr ab → Ergebnis „unsicher“ (festgelegt, nicht angepasst)
const HOEHEN_SPANNE = 1.5;                       // höchste/niedrigste Kamerahöhe: 1,9 m / 1,3 m ≈ 1,46 (Hand-/Augenhöhe, festgelegt)
const MITTEL = [0.485, 0.456, 0.406], STREU = [0.229, 0.224, 0.225]; // ImageNet-Normierung des Modells

let vorhanden = null, rechner = null, naechsteId = 1;
const offen = new Map();

/** Liegt das Raum-Modell vor? (Auf GitHub Pages nicht – die Datei ist zu groß; dann gilt die bisherige Verknüpfung.) */
export async function raumModellDa() {
  if (vorhanden === null) {
    try { vorhanden = (await fetch(MODELL_URL, { method: 'HEAD', cache: 'no-store' })).ok; } catch { vorhanden = false; }
  }
  return vorhanden;
}

// Rechenkerne: In der Desktop-App (abgeschottete Laufzeit, crossOriginIsolated) bis zu 4 – im Test 81 s statt 147 s bei
// gleichem Ergebnis. Im Browser blieb das Laden mit mehreren Kernen hängen, dort bleibt es bei 1. Hängt es doch
// (kein Rechenbeginn nach 3 Minuten), wird mit einem Kern neu gestartet.
let kerneWunsch = self.crossOriginIsolated && /Electron/.test(navigator.userAgent)
  ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
const WACHE_MS = 180000;

function rechnerHolen() {
  if (rechner) return rechner;
  rechner = new Worker(new URL(`./raum-worker.js?kerne=${kerneWunsch}`, import.meta.url), { type: 'module' });
  rechner.onmessage = (e) => { const o = offen.get(e.data.id); if (!o) return;
    if (e.data.art === 'status') o.status(e.data);
    else { offen.delete(e.data.id); e.data.art === 'fertig' ? o.ok(e.data) : o.fehler(new Error(e.data.text)); } };
  rechner.onerror = (e) => { for (const o of offen.values()) o.fehler(new Error(e.message || 'Raum-Modell: Fehler im Hintergrund-Rechner')); offen.clear(); };
  return rechner;
}
/** Hintergrund-Rechner beenden: gibt den Speicher des Modells frei (wird danach bei Bedarf neu geladen). */
function rechnerBeenden() { rechner?.terminate(); rechner = null; }
/** Laufende Rechnung abbrechen (Fotos wurden geändert – das Ergebnis würde nicht mehr gebraucht). true = es lief etwas. */
export function raumAbbrechen() {
  if (!offen.size) return false;
  for (const o of offen.values()) o.fehler(new Error('abgebrochen'));
  offen.clear(); rechnerBeenden(); return true;
}

function rechnen(bilder, status) {
  return new Promise((ok, fehler) => {
    const id = naechsteId++, kopie = kerneWunsch > 1 ? bilder.slice() : null;     // Kopie für einen Neustart mit 1 Kern
    let wache = null;
    const ende = () => clearTimeout(wache);
    offen.set(id, { ok: (d) => { ende(); ok(d); }, fehler: (e) => { ende(); fehler(e); }, status: (s) => { if (s.text === 'rechnet') ende(); status(s); } });
    if (kopie) wache = setTimeout(() => { // mehrere Kerne: Laden hängt → mit einem Kern neu
      if (!offen.has(id)) return;
      offen.delete(id); rechnerBeenden(); kerneWunsch = 1;
      rechnen(kopie, status).then(ok, fehler);
    }, WACHE_MS);
    rechnerHolen().postMessage({ id, bilder, alle: true }, [bilder.buffer]);   // alle Tiefen: Bodenebene, Kamerahöhen
  });
}

/** Ausschnitt eines Fotos (in Pixeln): quadratische Mitte, beim Zoom 70 % davon. */
function ausschnitt(img, zoom) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = Math.min(w, h) * (zoom ? ZOOM : 1);
  return { x: (w - k) / 2, y: (h - k) / 2, k, w, h };
}

/** Die 4 Einträge eines Fensters als Eingabe des Modells (1 × 4 × 3 × 504 × 504, normiert). */
function eingabe(fenster, bilder) {
  const d = new Float32Array(4 * 3 * N * N), c = new OffscreenCanvas(N, N), g = c.getContext('2d', { willReadFrequently: true });
  fenster.forEach((e, i) => {
    const img = bilder[e.i].bild, a = ausschnitt(img, e.zoom);
    g.clearRect(0, 0, N, N); g.drawImage(img, a.x, a.y, a.k, a.k, 0, 0, N, N);
    const px = g.getImageData(0, 0, N, N).data;
    for (let p = 0; p < N * N; p++) for (let ch = 0; ch < 3; ch++) d[(i * 3 + ch) * N * N + p] = (px[p * 4 + ch] / 255 - MITTEL[ch]) / STREU[ch];
  });
  return d;
}

/**
 * Fenster planen. Eintrag = { i: Fotonummer (0 = Hauptfoto), zoom?, anker? }.
 * Jedes Fenster: Hauptfoto, bis zu 2 neue Fotos, ggf. Anker (schon eingeordnet) oder Zoom, Kontrolle (Zoom Hauptfoto).
 */
export function fensterPlanen(anzahl, neue) {
  const fenster = [];
  for (let s = 0; s < neue.length; s += 2) {
    const teil = neue.slice(s, s + 2), f = [{ i: 0 }, ...teil.map((i) => ({ i }))];
    if (f.length < 3) {
      // Anker: bevorzugt ein Foto, das nicht neu ist; sonst eins, das in einem früheren Fenster schon dran war
      const anker = [...Array(anzahl).keys()].find((i) => i > 0 && !teil.includes(i) && !neue.includes(i))
        ?? neue.slice(0, s).find((i) => !teil.includes(i));
      f.push(anker !== undefined ? { i: anker, anker: true } : { i: teil[0], zoom: true });
    }
    f.push({ i: 0, zoom: true });
    fenster.push(f);
  }
  return fenster;
}

// kleine Vektorhilfen
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const skalar = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const winkel = (w) => ((w % 360) + 540) % 360 - 180;
const grad = (r) => (r * 180) / Math.PI;

/**
 * Ergebnis eines Fensters in die Lage der App umrechnen: Hauptfoto im Ursprung, Blick nach −z, yaw + = rechts.
 * Die Kameralagen des Modells sind „Welt → Kamera“ (OpenCV: x rechts, y unten, z vorne) in einem Bezug, den das
 * Modell selbst wählt – deshalb wird immer auf Eintrag 0 (Hauptfoto) umgerechnet.
 */
function auswerten(fenster, aus) {
  const R = (i) => [0, 1, 2].map((r) => [0, 1, 2].map((c) => aus.extr[i * 12 + r * 4 + c]));
  const t = (i) => [0, 1, 2].map((r) => aus.extr[i * 12 + r * 4 + 3]);
  const vor = (i) => R(i)[2];                                                            // Blickachse der Kamera in Weltlage
  const mitte = (i) => { const r = R(i), tt = t(i); return [0, 1, 2].map((k) => -(r[0][k] * tt[0] + r[1][k] * tt[1] + r[2][k] * tt[2])); };
  // Senkrechte: zuerst Mittel der „oben“-Achsen, dann genauer aus der Bodenebene des Modells
  const obenKam = norm([0, 1, 2].map((k) => -fenster.reduce((a, _, i) => a + R(i)[1][k], 0)));
  const bod = bodenEbene(fenster, aus, R, t, obenKam), oben = bod?.oben ?? obenKam;
  const v0 = norm(vor(0).map((x, k) => x - skalar(vor(0), oben) * oben[k])), rechts0 = kreuz(v0, oben), m0 = mitte(0);
  const asin = (x) => grad(Math.asin(Math.max(-1, Math.min(1, x))));
  return fenster.map((e, i) => {
    const f = vor(i), d = mitte(i).map((x, k) => x - m0[k]);
    return { ...e, yaw: winkel(grad(Math.atan2(skalar(f, rechts0), skalar(f, v0)))), rechts: skalar(d, rechts0), vor: skalar(d, v0),
      neigung: asin(skalar(f, oben)),                        // Grad, negativ = nach unten
      roll: -asin(skalar(R(i)[0], oben)),                    // Grad, wie kalib.roll der App: positiv = Kamera rechts tiefer
      hoehe: bod?.niveaus[i] != null ? skalar(mitte(i), oben) - bod.niveaus[i] : null, // Kamerahöhe über dem Boden vor dieser Kamera
      brennweite: aus.intr[i * 9] };
  });
}

/**
 * Bodenebene aus den Tiefen des Modells: Punkte der unteren 30 % jedes Fotos (nur sichere Bildpunkte), robust
 * eingepasst (Ausreißer wie Büsche fallen über den Median-Abstand heraus). Ihre Senkrechte ist „oben“ – im Test auch
 * bei einem um 10° gekippten Foto richtig (die Annahme „Fotos sind nicht gekippt“ lag dort 6° daneben).
 * niveaus[i]: Bodenhöhe vor Kamera i (Median ihrer eigenen Bodenpunkte) – so stimmt die Kamerahöhe auch bei Gefälle.
 * Rückgabe { oben, niveaus } oder null.
 */
function bodenEbene(fenster, aus, R, t, obenKam) {
  if (!aus.tiefe || aus.tiefe.length < 4 * N * N) return null;
  const pts = [], jeKamera = fenster.map(() => []);
  fenster.forEach((e, i) => {
    const k = { fx: aus.intr[i * 9], fy: aus.intr[i * 9 + 4], cx: aus.intr[i * 9 + 2], cy: aus.intr[i * 9 + 5] }, r = R(i), tt = t(i);
    const kon = aus.konf.subarray(i * N * N, (i + 1) * N * N), kGrenze = median(Array.from({ length: 400 }, (_, j) => kon[(j * 631) % (N * N)]));
    for (let py = Math.round(N * 0.7); py < N; py += 6) for (let px = 3; px < N; px += 6) {
      const p = py * N + px, d = aus.tiefe[i * N * N + p];
      if (!(d > 0) || kon[p] < kGrenze) continue;
      const c = [((px + 0.5 - k.cx) / k.fx) * d - tt[0], ((py + 0.5 - k.cy) / k.fy) * d - tt[1], d - tt[2]];
      const q = [0, 1, 2].map((a) => r[0][a] * c[0] + r[1][a] * c[1] + r[2][a] * c[2]);
      jeKamera[i].push(q); if (!e.zoom) pts.push(q);                                     // Zoom = gleiche Kamera, zählt nicht doppelt
    }
  });
  if (pts.length < 150) return null;
  let oben = obenKam, drin = pts;
  for (let runde = 0; runde < 3; runde++) {
    const h = pts.map((q) => skalar(q, oben)), med = median(h), streu = median(h.map((x) => Math.abs(x - med))) || 1e-6;
    drin = pts.filter((_, j) => Math.abs(h[j] - med) <= 3 * streu);
    if (drin.length < 100) return null;
    const n = ebenenNormale(drin); if (!n) return null;
    oben = skalar(n, obenKam) < 0 ? n.map((x) => -x) : n;
  }
  if (grad(Math.acos(Math.min(1, skalar(oben, obenKam)))) > 20) return null;            // unplausibel: lieber Kamera-Achsen
  const niveaus = jeKamera.map((l) => { if (l.length < 30) return null;
    const h = l.map((q) => skalar(q, oben)), med = median(h), streu = median(h.map((x) => Math.abs(x - med))) || 1e-6;
    return median(h.filter((x) => Math.abs(x - med) <= 3 * streu)); });                 // Büsche/Steine vor der Kamera fallen heraus
  return { oben, niveaus };
}
/** Normale einer Punktwolke (kleinste Hauptachse der Streuung), per Potenzverfahren auf (Spur·E − C). */
function ebenenNormale(pts) {
  const m = [0, 1, 2].map((k) => pts.reduce((a, q) => a + q[k], 0) / pts.length), C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const q of pts) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (q[a] - m[a]) * (q[b] - m[b]);
  const sp = C[0][0] + C[1][1] + C[2][2], M = C.map((z, a) => z.map((w, b) => (a === b ? sp : 0) - w));
  let v = [0.3, 1, 0.2];
  for (let it = 0; it < 60; it++) v = norm([0, 1, 2].map((a) => M[a][0] * v[0] + M[a][1] * v[1] + M[a][2] * v[2]));
  return v.every(Number.isFinite) ? v : null;
}
const median = (q) => { const s = Float64Array.from(q).sort(); return s.length ? s[s.length >> 1] : NaN; };

/**
 * Maßstab (Meter je Modell-Einheit): Kamerahöhe der App (m) / mittlere Kamerahöhe im Modell, dazu die Spanne der
 * Kamerahöhen (höchste/niedrigste) für die Standort-Prüfung. Rückfall ohne Bodenebene: Tiefe des Hauptfotos.
 */
function massstab(erg, aus, img, kameraHoehe, meterTiefe) {
  const h = erg.filter((e) => !e.zoom && e.hoehe !== null).map((e) => e.hoehe);
  if (h.length >= 2 && Math.min(...h) > 0) return { s: kameraHoehe / median(h), spanne: Math.max(...h) / Math.min(...h), quelle: 'hoehe' };
  return { s: tiefenMassstab(aus, img, meterTiefe), spanne: null, quelle: 'tiefe' };
}
/** Rückfall: Median von „Tiefe in Metern / Tiefe des Modells“ im Hauptfoto. */
function tiefenMassstab(aus, img, meterTiefe) {
  const a = ausschnitt(img, false), q = [];
  let kSumme = 0; for (let p = 0; p < N * N; p++) kSumme += aus.konf0[p];
  const kMittel = kSumme / (N * N);
  for (let py = 4; py < N; py += 8) for (let px = 4; px < N; px += 8) {
    const p = py * N + px, dm = aus.tiefe0[p];
    if (!(dm > 0) || aus.konf0[p] < kMittel) continue;                                  // nur sichere Bildpunkte
    const m = meterTiefe((a.x + ((px + 0.5) / N) * a.k) / a.w, (a.y + ((py + 0.5) / N) * a.k) / a.h);
    if (m > 0.5 && m < 40) q.push(m / dm);
  }
  if (q.length < 20) return null;
  q.sort((x, y) => x - y);
  return q[q.length >> 1];
}

/** Mittel von Winkeln (Grad), richtig über ±180° hinweg. */
const winkelMittel = (w) => grad(Math.atan2(w.reduce((a, x) => a + Math.sin((x * Math.PI) / 180), 0), w.reduce((a, x) => a + Math.cos((x * Math.PI) / 180), 0)));

/**
 * Fotos einordnen. bilder: [{ bild: HTMLImageElement, yaw, pos }], neue: Fotonummern (> 0), die berechnet werden;
 * kameraHoehe: Kamerahöhe der App (m, Maßstab); meterTiefe(u, v): Tiefe des Hauptfotos in Metern (Rückfall-Maßstab).
 * fortschritt(anteil 0…1, text).
 * Rückgabe: { lagen: Map(Fotonummer → { yaw, pos: {x, z}, neigung, roll (Grad), pruef (Grad), sicher (Richtung),
 *   standortSicher, spanne }), kamera0: { neigung, roll } | null (Hauptfoto), dauer (s), kerne }.
 */
export async function raumEinordnen(bilder, neue, kameraHoehe, meterTiefe, fortschritt = () => {}) {
  const fenster = fensterPlanen(bilder.length, neue), start = performance.now();
  const funde = new Map(), haupt = [];                                                    // Fotonummer → Liste von Einzelergebnissen
  let kerne = 1, dauerFenster = 60;                 // erste Schätzung: ca. 1 Minute je Schritt (1 Rechenkern)
  try {
    for (let n = 0; n < fenster.length; n++) {
      const f = fenster[n], text = `Schritt ${n + 1} von ${fenster.length}`;
      let t0 = performance.now(), uhr = null;
      const anzeigen = () => { // Restzeit aus der Dauer des letzten Schritts; dauert es länger, ehrlich die bisherige Zeit zeigen
        const seit = (performance.now() - t0) / 1000;
        fortschritt(Math.min(0.98, (n + Math.min(0.95, seit / dauerFenster)) / fenster.length),
          seit < dauerFenster - 3 ? `${text}, noch ca. ${Math.round(dauerFenster - seit)} s` : `${text}, läuft seit ${Math.round(seit)} s`);
      };
      const aus = await rechnen(eingabe(f, bilder), (s) => {
        if (s.text !== 'rechnet') { fortschritt(n / fenster.length, s.text); return; }
        kerne = s.kerne; t0 = performance.now(); clearInterval(uhr); uhr = setInterval(anzeigen, 1000); anzeigen();
      }).finally(() => clearInterval(uhr));
      dauerFenster = (performance.now() - t0) / 1000;                                       // Schätzung für die nächsten Schritte
      const erg = auswerten(f, aus), mass = massstab(erg, aus, bilder[0].bild, kameraHoehe, meterTiefe), s = mass.s;
      // Standort nur, wenn Maßstab da ist und die Kamerahöhen zusammenpassen (Rückfall ohne Bodenebene: nicht prüfbar)
      const standortOk = !!s && mass.spanne !== null && mass.spanne <= HOEHEN_SPANNE;
      // Kontrollen: Zoom des Hauptfotos muss 0° ergeben, Zoom eines neuen Fotos dessen Richtung,
      // ein Anker die Richtung aus einem früheren Fenster.
      let pruef = 0;
      erg.forEach((e) => {
        if (e.zoom) pruef = Math.max(pruef, Math.abs(winkel(e.yaw - erg.find((x) => x.i === e.i && !x.zoom).yaw)));
        if (e.anker) { // schon eingeordnetes Foto: bekannte Richtung (früheres Fenster oder bestehende Lage)
          const bekannt = neue.includes(e.i) ? funde.get(e.i)?.[0]?.yaw : bilder[e.i].yaw;
          if (bekannt !== undefined) pruef = Math.max(pruef, Math.abs(winkel(e.yaw - bekannt)));
        }
      });
      erg.filter((e) => e.i > 0 && !e.zoom).forEach((e) => {
        const liste = funde.get(e.i) ?? []; funde.set(e.i, liste);
        liste.push({ yaw: e.yaw, pos: s ? { x: e.rechts * s, z: -e.vor * s } : null, neigung: e.neigung, roll: e.roll, pruef, standortOk, spanne: mass.spanne });
      });
      const e0 = erg.find((e) => e.i === 0 && !e.zoom); haupt.push({ neigung: e0.neigung, roll: e0.roll, pruef });
    }
  } finally { rechnerBeenden(); }
  const mittel = (l, k) => l.reduce((a, x) => a + x[k], 0) / l.length;
  const lagen = new Map();
  for (const i of neue) {
    const l = funde.get(i); if (!l?.length) continue;
    const mitPos = l.filter((x) => x.pos), pruef = Math.max(...l.map((x) => x.pruef)), sicher = pruef <= PRUEF_GRENZE;
    lagen.set(i, {
      yaw: winkelMittel(l.map((x) => x.yaw)), neigung: mittel(l, 'neigung'), roll: mittel(l, 'roll'),
      pos: mitPos.length ? { x: mittel(mitPos.map((x) => x.pos), 'x'), z: mittel(mitPos.map((x) => x.pos), 'z') } : { x: 0, z: 0 },
      pruef, sicher,
      standortSicher: sicher && mitPos.length === l.length && l.every((x) => x.standortOk),   // jedes Fenster muss passen
      spanne: Math.max(...l.map((x) => x.spanne ?? Infinity)),
    });
  }
  const h0 = haupt.filter((x) => x.pruef <= PRUEF_GRENZE);
  const kamera0 = h0.length ? { neigung: mittel(h0, 'neigung'), roll: mittel(h0, 'roll') } : null;
  return { lagen, kamera0, dauer: (performance.now() - start) / 1000, kerne };
}
