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
//  – Der Maßstab kommt aus der schon vorhandenen Tiefe des Hauptfotos (Meter) im Vergleich zur Tiefe des Modells.

const MODELL_URL = new URL('./modelle/da3-base-4view-fp16.onnx', import.meta.url).href;
const N = 504;                                   // Bildgröße des Modells
const ZOOM = 0.7;                                // Kontroll-Ausschnitt: 70 % der Mitte
const PRUEF_GRENZE = 5;                          // Grad: Kontrolle weicht mehr ab → Ergebnis „unsicher“ (festgelegt, nicht angepasst)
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

function rechnerHolen() {
  if (rechner) return rechner;
  rechner = new Worker(new URL('./raum-worker.js', import.meta.url), { type: 'module' });
  rechner.onmessage = (e) => { const o = offen.get(e.data.id); if (!o) return;
    if (e.data.art === 'status') o.status(e.data);
    else { offen.delete(e.data.id); e.data.art === 'fertig' ? o.ok(e.data) : o.fehler(new Error(e.data.text)); } };
  rechner.onerror = (e) => { for (const o of offen.values()) o.fehler(new Error(e.message || 'Raum-Modell: Fehler im Hintergrund-Rechner')); offen.clear(); };
  return rechner;
}
/** Hintergrund-Rechner beenden: gibt den Speicher des Modells frei (wird danach bei Bedarf neu geladen). */
function rechnerBeenden() { rechner?.terminate(); rechner = null; }

function rechnen(bilder, status) {
  return new Promise((ok, fehler) => {
    const id = naechsteId++;
    offen.set(id, { ok, fehler, status });
    rechnerHolen().postMessage({ id, bilder }, [bilder.buffer]);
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
  // Senkrechte: Mittel der „oben“-Achsen aller Kameras – hängt nicht an der Neigung eines einzelnen Fotos
  const oben = norm([0, 1, 2].map((k) => -fenster.reduce((a, _, i) => a + R(i)[1][k], 0)));
  const v0 = norm(vor(0).map((x, k) => x - skalar(vor(0), oben) * oben[k])), rechts0 = kreuz(v0, oben), m0 = mitte(0);
  return fenster.map((e, i) => {
    const f = vor(i), d = mitte(i).map((x, k) => x - m0[k]);
    return { ...e, yaw: winkel(grad(Math.atan2(skalar(f, rechts0), skalar(f, v0)))), rechts: skalar(d, rechts0), vor: skalar(d, v0), brennweite: aus.intr[i * 9] };
  });
}

/** Maßstab (Meter je Modell-Einheit): Median von „Tiefe in Metern / Tiefe des Modells“ im Hauptfoto. */
function massstab(aus, img, meterTiefe) {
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
 * meterTiefe(u, v): Tiefe des Hauptfotos in Metern (für den Maßstab). fortschritt(anteil 0…1, text).
 * Rückgabe: { lagen: Map(Fotonummer → { yaw, pos: {x, z}, pruef (Grad), sicher }), dauer (s), kerne }.
 */
export async function raumEinordnen(bilder, neue, meterTiefe, fortschritt = () => {}) {
  const fenster = fensterPlanen(bilder.length, neue), start = performance.now();
  const funde = new Map();                                                                // Fotonummer → Liste von Einzelergebnissen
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
      const erg = auswerten(f, aus), s = massstab(aus, bilder[0].bild, meterTiefe);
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
        liste.push({ yaw: e.yaw, pos: s ? { x: e.rechts * s, z: -e.vor * s } : null, pruef });
      });
    }
  } finally { rechnerBeenden(); }
  const lagen = new Map();
  for (const i of neue) {
    const l = funde.get(i); if (!l?.length) continue;
    const mitPos = l.filter((x) => x.pos), pruef = Math.max(...l.map((x) => x.pruef));
    lagen.set(i, {
      yaw: winkelMittel(l.map((x) => x.yaw)),
      pos: mitPos.length ? { x: mitPos.reduce((a, x) => a + x.pos.x, 0) / mitPos.length, z: mitPos.reduce((a, x) => a + x.pos.z, 0) / mitPos.length } : { x: 0, z: 0 },
      pruef, sicher: pruef <= PRUEF_GRENZE,
    });
  }
  return { lagen, dauer: (performance.now() - start) / 1000, kerne };
}
