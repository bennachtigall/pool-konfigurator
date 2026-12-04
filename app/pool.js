// Parametrischer Aufbau eines Beckens (rechteck / rund / oval) inkl. Einstieg und Einbauteilen.
// Koordinaten: x = Länge, z = Breite, y = Höhe. Beckenkante liegt bei y = 0, der Boden bei y = -Tiefe.
// Alle Maße in Metern. Maße, Farben und Treppen-Richtwerte kommen aus der JSON-Datei.
import * as THREE from 'three';
import { wasserNormal, wasserWellen, kaustikTextur, rauTextur } from './materialien.js';
import { Water } from './lib/Water2.js';

export const WASSERSTAND = -0.10; // Vorgabe: Wasserspiegel unter der Beckenkante (m); je nach Skimmer überschrieben (cfg.wasserstand)

/** Einheitliche Beckenmaße aus einem Größeneintrag der JSON-Datei. */
export function masse(pool, g) {
  if (pool.form === 'rund') return { form: 'rund', L: g.durchmesser, B: g.durchmesser, T: g.tiefe };
  return { form: pool.form, L: g.laenge, B: g.breite, T: g.tiefe };
}

/** Beckenumriss als Punkte (x, z), um "off" Meter nach außen versetzt. */
export function umrissPunkte(m, off = 0, seg = 72) {
  const pts = [];
  if (m.form === 'rechteck') {
    const x = m.L / 2 + off, z = m.B / 2 + off;
    return [new THREE.Vector2(-x, -z), new THREE.Vector2(x, -z), new THREE.Vector2(x, z), new THREE.Vector2(-x, z)];
  }
  if (m.form === 'rund') {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, r = m.L / 2 + off;
      pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
    }
    return pts;
  }
  // oval: gerade Seiten, halbrunde Enden (Radius = Breite / 2)
  const r = m.B / 2 + off, hl = (m.L - m.B) / 2, half = Math.round(seg / 2);
  for (let i = 0; i <= half; i++) { const a = -Math.PI / 2 + (i / half) * Math.PI; pts.push(new THREE.Vector2(hl + Math.cos(a) * r, Math.sin(a) * r)); }
  for (let i = 0; i <= half; i++) { const a = Math.PI / 2 + (i / half) * Math.PI; pts.push(new THREE.Vector2(-hl + Math.cos(a) * r, Math.sin(a) * r)); }
  return pts;
}

/** Flache Form (x/z-Punkte) als Geometrie in der x/z-Ebene (Normale nach oben). */
export function flaecheGeo(pts, loecher = []) {
  const toShape = (arr, S) => new (S)(arr.map((p) => new THREE.Vector2(p.x, -p.y)));
  const shape = toShape(pts, THREE.Shape);
  loecher.forEach((h) => shape.holes.push(toShape(h, THREE.Path)));
  return shape;
}

/** Senkrechte Wand über dem Umriss (von y = oben bis y = unten), beidseitig sichtbar. */
function wandGeo(pts, oben, unten) {
  const pos = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    pos.push(a.x, oben, a.y, a.x, unten, a.y, b.x, unten, b.y, a.x, oben, a.y, b.x, unten, b.y, b.x, oben, b.y);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Wandpunkt an einem Beckenende (vorz = +1: Ende bei +x, -1: Ende bei -x) auf Höhe z, Normale zeigt nach innen. */
function endpunkt(m, vorz, z) {
  const { L, B, form } = m;
  if (form === 'rechteck') return { x: vorz * L / 2, z, nx: -vorz, nz: 0 };
  const r = form === 'rund' ? L / 2 : B / 2, mitte = form === 'rund' ? 0 : vorz * (L - B) / 2;
  const x = mitte + vorz * Math.sqrt(Math.max(r * r - z * z, 0));
  const l = Math.hypot(x - mitte, z) || 1;
  return { x, z, nx: -(x - mitte) / l, nz: -z / l };
}

/** Beckenfläche in m² (Rechteck, Oval = Rechteck + Kreis, Rund). */
export function beckenflaeche(m) {
  if (m.form === 'rund') return Math.PI * (m.L / 2) ** 2;
  if (m.form === 'oval') return (m.L - m.B) * m.B + Math.PI * (m.B / 2) ** 2;
  return m.L * m.B;
}

/** Anzahl Skimmer: Standard 1, bei größeren Becken 2 (Schwelle aus der JSON-Datei). */
export function skimmerAnzahl(m, regel) {
  return beckenflaeche(m) >= regel.zwei_skimmer_ab_flaeche_m2 ? 2 : 1;
}

/**
 * Orte für die Beleuchtung: gleichmäßig über die gewählte Wand verteilt (nicht dicht nebeneinander).
 * seite: lang_a, lang_b, beide, kurz_einstieg, kurz_gegenueber. lage (0..1) verschiebt die Verteilung leicht.
 * frei: { xVon } – an den Längsseiten beginnt der freie Bereich erst hinter der Treppe.
 */
export function ledOrte(m, seite, lage, anzahl, frei = {}, rand = 0.5) {
  const { L, B, form } = m;
  if (form === 'rund') {
    const basis = { lang_a: 270, lang_b: 90, kurz_einstieg: 180, kurz_gegenueber: 0, beide: 270 }[seite] ?? 270;
    const spanne = seite === 'beide' ? 300 : Math.min(150, anzahl * 50);               // Bogen, über den verteilt wird
    return Array.from({ length: anzahl }, (_, i) => {
      const a = THREE.MathUtils.degToRad(basis + (lage - 0.5) * 60 + (anzahl > 1 ? -spanne / 2 + (spanne * i) / (anzahl - 1) : 0));
      return { x: Math.cos(a) * L / 2, z: Math.sin(a) * L / 2, nx: -Math.cos(a), nz: -Math.sin(a) };
    });
  }
  const verteilen = (von, bis, n) => { // n Punkte gleichmäßig, Abstand zum Rand = halber Abstand untereinander
    const len = Math.max(bis - von, 0.01), versatz = (lage - 0.5) * (len / Math.max(n, 1)) * 0.8;
    return Array.from({ length: n }, (_, i) => THREE.MathUtils.clamp(von + (len * (i + 0.5)) / n + versatz, von, bis));
  };
  if (seite === 'kurz_einstieg' || seite === 'kurz_gegenueber') {
    const r = (form === 'oval' ? B / 2 : B / 2) - rand;
    return verteilen(-r, r, anzahl).map((z) => endpunkt(m, seite === 'kurz_einstieg' ? -1 : 1, z));
  }
  const gerade = form === 'oval' ? L - B : L;
  const von = Math.max(-gerade / 2 + rand, frei.xVon ?? -Infinity), bis = gerade / 2 - rand;
  const langA = (x) => ({ x, z: -B / 2, nx: 0, nz: 1 }), langB = (x) => ({ x, z: B / 2, nx: 0, nz: -1 });
  if (seite === 'beide') return verteilen(von, bis, anzahl).map((x, i) => (i % 2 ? langB(x) : langA(x)));
  return verteilen(von, bis, anzahl).map(seite === 'lang_b' ? langB : langA);
}

/**
 * Belegung der Einstiegsseite (Schmalseite bei −x) durch Treppe/Leiter/Sitzbank, damit Düsen und Licht ausweichen.
 * Rückgabe: { oben: [[z0,z1]…], unten: [[z0,z1]…], tiefe } – gesperrte Bereiche für die obere/untere Düsenreihe,
 * tiefe = wie weit die Treppe ins Becken ragt (für Teile an den Längsseiten).
 */
export function einstiegsBelegung(m, einstieg, seite, r) {
  const { B, T } = m, s = seite === 'rechts' ? 1 : -1;
  if (!einstieg || /leiter/.test(einstieg)) {
    const zc = leiterZ(m, seite);
    return { oben: [[zc - 0.4, zc + 0.4]], unten: [[zc - 0.4, zc + 0.4]], tiefe: 0.5, leiter: zc };
  }
  const n = stufenAnzahl(T, r);
  if (VOLLE_BREITE.includes(einstieg)) return { oben: [[-B, B]], unten: [[-B, B]], tiefe: n * r.stufentiefe_m + 0.2, volle: true };
  const breite = treppenBreite(einstieg, m, r), tiefe = Math.max(n * r.stufentiefe_m, breite) + 0.2;
  const ecke = s < 0 ? [-B / 2, -B / 2 + breite + 0.15] : [B / 2 - breite - 0.15, B / 2];
  const frei = s < 0 ? [-B / 2 + breite, B / 2] : [-B / 2, B / 2 - breite];
  return { oben: [ecke], unten: [ecke], tiefe, frei, bank: /sitz/.test(einstieg), breite };
}

const VOLLE_BREITE = ['stufen_volle_breite', 'durchgehende_treppe', 'stufenanlage'];
/** Anzahl Stufen bis zum Boden (Richtwerte). */
const stufenAnzahl = (T, r) => Math.max(1, Math.min(r.stufenanzahl_bei_1_5m_tiefe, Math.floor((T - 0.2) / r.stufenhoehe_m)));
/** Breite der Treppe an der Schmalseite: seitliche Treppe ca. 70–75 cm, Ecktreppen mit gleichen Schenkeln. */
function treppenBreite(art, m, r) {
  if (/^seitliche_treppe/.test(art)) return Math.min(r.seitliche_treppe_breite_m, m.B * 0.45);
  return Math.min(r.ecktreppe_schenkel_m, m.B * 0.6);
}
/** Lage der Leiter an der Schmalseite: mittig, etwas zur gewählten Seite versetzt (Platz für die Einlaufdüsen). */
export function leiterZ(m, seite) { return (seite === 'rechts' ? 1 : -1) * Math.min(0.15, m.B / 12); }

// Lage der Leiterholme (Abstand von der Beckenwand, + = ins Becken): Bodenhülse außen im Rand und senkrechter Holm im Becken
export const LEITER_HUELSE = -0.30, LEITER_HOLM_INNEN = 0.11;
/** Punkte (x, z), an denen die Leiterrohre auf Höhe des Beckenrands stehen – für Aussparungen in Abdeckungen. */
export function leiterRohre(m, seite, r) {
  const breite = r?.leiter?.breite_m ?? 0.5, zc = leiterZ(m, seite), w = endpunkt(m, -1, zc);
  const pkt = [];
  for (const q of [-breite / 2, breite / 2]) for (const innen of [LEITER_HUELSE, LEITER_HOLM_INNEN]) {
    pkt.push([w.x + w.nx * innen - w.nz * q, w.z + w.nz * innen + w.nx * q]);
  }
  return pkt;
}

/** Freie Abschnitte in [von, bis] ohne die gesperrten Bereiche. */
function freieAbschnitte(von, bis, gesperrt) {
  let teile = [[von, bis]];
  for (const [a, b] of gesperrt) teile = teile.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, Math.min(a, q)], [Math.max(b, p), q]]).filter(([x, y]) => y - x > 0.05));
  return teile;
}
/** k Punkte gleichmäßig über mehrere Abschnitte verteilen (Abstand ≥ minAbstand, sonst weniger Punkte). */
function aufAbschnitte(teile, k, minAbstand) {
  const gesamt = teile.reduce((s, [a, b]) => s + b - a, 0);
  k = Math.min(k, Math.max(0, Math.floor(gesamt / minAbstand)));
  const pos = [];
  for (let i = 0; i < k; i++) {
    let t = (gesamt * (i + 0.5)) / k;
    for (const [a, b] of teile) { if (t <= b - a) { pos.push(a + t); break; } t -= b - a; }
  }
  return pos;
}

/**
 * Einlaufdüsen an der Einstiegsseite (gegenüber dem Skimmer). anordnung: '2_oben' (Standard) oder '4_quadrat'.
 *  – Leiter: Düsen links und rechts neben der (leicht versetzten) Leiter
 *  – Eck-/seitliche Treppe: zwei Düsen oben über der Sitzbank (freier Teil der Schmalseite), eng zusammen
 *  – durchgehende Treppe: Düsen in der Stirnseite der obersten Stufe
 * Abstände wachsen mit der Beckenbreite. Rückgabe: [{ x, z, nx, nz, y }].
 */
export function duesenOrte(m, anordnung, belegung, regel, r) {
  const { L, B, T, form } = m, vier = anordnung === '4_quadrat';
  const yOben = -regel.obere_reihe_unter_kante_m, maxTief = -T + regel.untere_reihe_ueber_boden_m;
  if (form === 'rund') {
    const R = L / 2, ort = (deg, y) => { const a = THREE.MathUtils.degToRad(deg); return { x: Math.cos(a) * R, z: Math.sin(a) * R, nx: -Math.cos(a), nz: -Math.sin(a), y }; };
    const w = THREE.MathUtils.radToDeg(Math.min(0.5, 0.75 / R));
    const oben = [180 - w, 180 + w].map((d) => ort(d, yOben));
    return vier ? [...oben, ...[180 - w, 180 + w].map((d) => ort(d, Math.max(yOben - 2 * w * Math.PI / 180 * R, maxTief)))] : oben;
  }
  const paar = (zs, y) => zs.map((z) => ({ ...endpunkt(m, -1, z), y }));
  if (belegung.volle) { // in die Stirnseite der obersten (und für 4 Düsen der zweiten) Stufe
    const h = r.stufenhoehe_m, d = r.stufentiefe_m, x0 = -L / 2 + (form === 'oval' ? 0 : 0), dz = Math.min(0.9, B / 4);
    const riser = (i) => [-dz, dz].map((z) => ({ x: x0 + i * d, z, nx: 1, nz: 0, y: -(i + 0.5) * h }));
    return vier ? [...riser(1), ...riser(2)] : riser(1);
  }
  if (belegung.frei) { // über der Sitzbank: freier Teil der Schmalseite, Düsen eng zusammen
    const [a, b] = belegung.frei, mitte = (a + b) / 2, dz = Math.min(regel.abstand_ueber_sitzbank_m ?? 0.6, (b - a) * 0.6) / 2;
    const oben = paar([mitte - dz, mitte + dz], yOben);
    return vier ? [...oben, ...paar([mitte - dz, mitte + dz], Math.max(yOben - 2 * dz, maxTief))] : oben;
  }
  // Leiter: Düsen symmetrisch, Abstand mit der Beckenbreite; die Leiter steht leicht versetzt dazwischen
  const dz = THREE.MathUtils.clamp(B / 4.5, 0.6, 1.0);
  const oben = paar([-dz, dz], yOben);
  return vier ? [...oben, ...paar([-dz, dz], Math.max(yOben - 2 * dz, maxTief))] : oben;
}

/** Anzahl Einlaufdüsen nach gewählter Anordnung. */
export function duesenAnzahl(anordnung) { return anordnung === '4_quadrat' ? 4 : 2; }

/** Einlaufdüse (Wanddurchführung): flacher Flansch, Schraubring, schwenkbare „Augenkugel“ mit Austrittsöffnung. */
function duesenModell(mat) {
  const g = new THREE.Group();
  const dunkel = new THREE.MeshStandardMaterial({ color: 0x20282c, roughness: 0.7 });
  const flansch = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.008, 32), mat); flansch.position.y = 0.004;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.006, 8, 28).rotateX(Math.PI / 2), mat); ring.position.y = 0.011;
  const kugel = new THREE.Mesh(new THREE.SphereGeometry(0.024, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat); kugel.position.y = 0.008;
  const loch = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 16), dunkel); loch.position.y = 0.031;
  g.add(flansch, ring, kugel, loch);
  return g;
}

/** Unterwasserscheinwerfer (flacher LED-Spot, ca. Ø 17 cm): Flansch, Reflektorring, leuchtende Linse. */
function ledModell(hex, durchmesser) {
  const r = durchmesser / 2, g = new THREE.Group();
  const weiss = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.35 });
  const flansch = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.03, 0.014, 40), weiss); flansch.position.y = 0.007;
  const reflektor = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.004, 40), new THREE.MeshStandardMaterial({ color: 0xdfe6ea, metalness: 0.8, roughness: 0.2 })); reflektor.position.y = 0.015;
  const linse = new THREE.Mesh(new THREE.SphereGeometry(r * 0.72, 32, 8, 0, Math.PI * 2, 0, 0.35).scale(1, 0.25, 1),
    new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 2.2, roughness: 0.15 }));
  linse.position.y = 0.006;
  g.add(flansch, reflektor, linse);
  const licht = new THREE.PointLight(hex, 1.6, 4.5, 2); licht.position.y = 0.25; g.add(licht); // Lichtkegel ins Wasser
  return g;
}

/**
 * Orte für Skimmer, Düsen und Licht an der Beckenwand (x, z, Normale nach innen).
 * Skimmer: Schmalseite gegenüber dem Einstieg (Einstieg bei -x). Düsen: an den Längsseiten nahe dem Einstieg.
 */
export function wandOrte(m, anzSkimmer) {
  const { L, B, form } = m;
  const skimmer = anzSkimmer === 2 ? [-B / 4, B / 4].map((z) => endpunkt(m, 1, z)) : [endpunkt(m, 1, 0)];
  let duesen, led;
  if (form === 'rund') {
    const ort = (deg) => { const a = (deg * Math.PI) / 180; return { x: Math.cos(a) * L / 2, z: Math.sin(a) * L / 2, nx: -Math.cos(a), nz: -Math.sin(a) }; };
    duesen = [180 - 85, 180 - 55, 180 + 55, 180 + 85].map(ort);
    led = [90, 270, 120, 240].map(ort);
  } else {
    const x0 = -L / 2, zw = B / 2;
    const lang = (x, z) => ({ x, z, nx: 0, nz: z > 0 ? -1 : 1 });
    const gerade = form === 'oval' ? (L - B) : L; // Länge der geraden Wand
    const xa = x0 + (form === 'oval' ? B / 2 : 0);
    duesen = [xa + 1.6, xa + 2.6].flatMap((x) => [lang(Math.min(x, xa + gerade - 0.3), zw), lang(Math.min(x, xa + gerade - 0.3), -zw)]);
    led = [0.5, 0.5, 0.75, 0.75].map((f, i) => lang(xa + gerade * f, i % 2 ? -zw : zw));
  }
  return { skimmer, duesen, led };
}

const HOCH = new THREE.Vector3(0, 1, 0);

/**
 * Baut das Becken.
 * cfg: { pool, groesse, wandHex, rauigkeit, einstieg, seite, richtwerte, einbauHex,
 *        spiegelWasser, spiegelAufloesung, sonne (Richtung), himmel (Funktion → Hintergrund für die Spiegelung),
 *        mitRand, skimmer: {typ: 'standard'|'high_level'|'premium', hex, metall}, led: {typ, anzahl}|null }
 */
export function buildPool(cfg) {
  const m = masse(cfg.pool, cfg.groesse);
  const { L, B, T } = m;
  const WS = cfg.wasserstand ?? WASSERSTAND; // Wasserspiegel (y), hängt vom Skimmer-Typ ab
  const group = new THREE.Group();
  const outline = umrissPunkte(m);

  const wand = new THREE.MeshPhysicalMaterial({ color: cfg.wandHex, roughness: cfg.rauigkeit ?? 0.5, clearcoat: 0.25, clearcoatRoughness: 0.35, side: THREE.DoubleSide });
  const einbau = new THREE.MeshStandardMaterial({ color: cfg.einbauHex, roughness: 0.5 });
  const edelstahl = new THREE.MeshStandardMaterial({ color: 0xe6eaec, metalness: 0.25, roughness: 0.35 });

  // Becken innen: Boden + Wand
  const boden = new THREE.Mesh(new THREE.ShapeGeometry(flaecheGeo(outline)).rotateX(-Math.PI / 2), wand);
  boden.position.y = -T; boden.receiveShadow = true;
  const waende = new THREE.Mesh(wandGeo(outline, 0, -T), wand);
  waende.receiveShadow = true;
  group.add(boden, waende);

  // Wasser: drei Stufen
  //  – Spiegelwasser (Hoch/Ultra im Garten): echte Spiegelung von Himmel, Haus und Hecke und echte Lichtbrechung
  //    (Wand, Stufen und Boden erscheinen durch die Wellen leicht verzerrt), Anteil je nach Blickwinkel (Fresnel),
  //    dazu Sonnenglitzern auf den Wellen. Kostet zwei zusätzliche Bilder je Rendern.
  //  – sonst: halbtransparente Fläche mit Umgebungsspiegelung (schnell, auch für Foto-Montage und Querschnitt)
  const wasserFarbe = new THREE.Color(cfg.wasserHex ?? 0x2e9fd8);
  // Unter Wasser: Wand, Boden und Treppen werden mit der Tiefe gleichmäßig in Wasserfarbe getönt
  if (cfg.realistisch) unterWasserToenung(wand, wasserFarbe, WS);
  if (cfg.realistisch) eckenVerdeckung(wand, m, group, boden); // weiche Schatten in Ecken und Kanten
  const wasserGeo = new THREE.ShapeGeometry(flaecheGeo(umrissPunkte(m, -0.01)));
  let wasser;
  if (cfg.spiegelWasser) {
    // Spiegel und Brechung berechnen ihre Ebene aus der Lage des Objekts: Fläche daher als Objekt drehen, nicht die Geometrie
    const n0 = wasserWellen(1), n1 = wasserWellen(2); // zwei verschiedene Wellenbilder, die ineinander überblenden
    wasser = new Water(wasserGeo, {
      color: new THREE.Color(0xffffff).lerp(wasserFarbe, 0.18), // leichte Tönung; die Tiefenfarbe kommt von der Unterwasser-Tönung
      scale: 0.42, flowDirection: new THREE.Vector2(0.6, 0.35), flowSpeed: 0.012, reflectivity: 0.02,
      textureWidth: cfg.spiegelAufloesung ?? 512, textureHeight: cfg.spiegelAufloesung ?? 512,
      normalMap0: n0, normalMap1: n1, verzerrung: 0.02, spiegelStaerke: 0.7, sonne: cfg.sonne, himmel: cfg.himmel,
    });
    wasser.rotation.x = -Math.PI / 2;
    wasser.userData.entsorgen = () => wasser.dispose(); // Wellenbilder bleiben (werden wiederverwendet)
  } else {
    const wasserMat = new THREE.MeshPhysicalMaterial({
      color: wasserFarbe, transparent: true, opacity: cfg.realistisch ? 0.22 : 0.7,
      roughness: 0.02, metalness: 0, ior: 1.333, specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.02,
      envMapIntensity: cfg.realistisch ? 0.8 : 0.45, depthWrite: false,
      normalMap: wasserNormal(), normalScale: new THREE.Vector2(0.06, 0.06) });
    wasser = new THREE.Mesh(wasserGeo.rotateX(-Math.PI / 2), wasserMat);
  }
  // Lichtmuster am Boden (nur bei hoher Qualität)
  if (cfg.realistisch) {
    const k = kaustikTextur().clone(); k.needsUpdate = true; k.repeat.set(L / 1.6, B / 1.6);
    const kaustik = new THREE.Mesh(new THREE.ShapeGeometry(flaecheGeo(umrissPunkte(m, -0.02))).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: k, color: 0x9fd8ff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    // UVs in Weltmetern, damit das Muster nicht gestreckt ist
    const pos = kaustik.geometry.attributes.position, uv = kaustik.geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / L + 0.5, pos.getZ(i) / B + 0.5);
    kaustik.position.y = -T + 0.012; kaustik.name = 'Kaustik'; kaustik.userData.kaustik = k;
    group.add(kaustik);
  }
  wasser.name = 'Wasser'; wasser.position.y = WS; wasser.renderOrder = 2;
  group.add(wasser);

  // Schlichte Beckenkante, solange keine Umrandung gewählt ist
  if (cfg.mitRand) {
    const rand = new THREE.Mesh(
      new THREE.ExtrudeGeometry(flaecheGeo(umrissPunkte(m, 0.12), [outline]), { depth: 0.04, bevelEnabled: false }).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.85, bumpMap: rauTextur(1), bumpScale: 0.5 }) // feine Steinstruktur
    );
    rand.position.y = -0.01; rand.receiveShadow = true;
    group.add(rand);
  }

  // Oval- und Rundpool (Stahlwandbecken): oben ein Metallring mit Kunststoff-Handlauf, innen sichtbar unter dem Randstein
  if (m.form !== 'rechteck') {
    const handlauf = new THREE.Mesh(wandGeo(umrissPunkte(m, -0.004, 144), -0.005, -0.045), new THREE.MeshStandardMaterial({ color: 0xe9ebec, roughness: 0.4, side: THREE.DoubleSide }));
    handlauf.name = 'Handlauf'; group.add(handlauf);
  }

  // Skimmer, Einlaufdüsen, Beleuchtung
  const orte = wandOrte(m, cfg.skimmerAnzahl ?? 1);
  const dunkel = new THREE.MeshStandardMaterial({ color: 0x1b2a33, roughness: 0.6 });
  const ausrichten = (mesh, o, tiefe) => {
    mesh.position.set(o.x + o.nx * 0.01, tiefe, o.z + o.nz * 0.01);
    mesh.quaternion.setFromUnitVectors(HOCH, new THREE.Vector3(o.nx, 0, o.nz));
    group.add(mesh);
  };
  // Teil an der Wand: Mitte (x,z) + Abstand "nach innen" (+) bzw. nach außen (-), gedreht wie die Wand
  const anWand = (mesh, o, innen, y) => {
    mesh.position.set(o.x + o.nx * innen, y, o.z + o.nz * innen);
    mesh.rotation.y = Math.atan2(o.nx, o.nz);
    group.add(mesh);
  };
  // Skimmer ohne Deckel/Klappe auf dem Rand (dort nur eine dezente Fuge im Randstein, siehe umrandung.js)
  const rahmenMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(cfg.wandHex).lerp(new THREE.Color(0xdde3e6), 0.5), roughness: 0.5 });
  const rahmenUm = (o, w, h, y, r) => { // dünner Rahmen (r breit) um eine dunkle Öffnung w × h
    anWand(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.012), dunkel), o, 0.004, y);
    for (const [dx, dy, lw, lh] of [[0, h / 2 + r / 2, w + 2 * r, r], [0, -h / 2 - r / 2, w + 2 * r, r], [-w / 2 - r / 2, 0, r, h], [w / 2 + r / 2, 0, r, h]]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(lw, lh, 0.008), rahmenMat);
      const q = { ...o }; anWand(t, q, 0.007, y + dy);
      t.position.x += -o.nz * dx; t.position.z += o.nx * dx;
    }
  };
  const sk = cfg.skimmer ?? { typ: 'standard' };
  // Premium Skimmer (Datenblatt-Bilder): breiter Einschub mit kräftigem Rahmen in Einschubfarbe direkt unter dem
  // Randstein, darin eine breite, flache dunkle Öffnung, die bis unter den Wasserspiegel reicht.
  const einschubMat = new THREE.MeshStandardMaterial({ color: sk.hex ?? '#f2f2f0', roughness: sk.metall ? 0.3 : 0.55, metalness: sk.metall ? 0.75 : 0 });
  for (const o of orte.skimmer) {
    if (sk.typ === 'high_level') rahmenUm(o, 0.50, 0.03, -0.035, 0.008);  // High-Level-Skimmer: langer, schmaler Schlitz direkt unter dem Rand
    else if (sk.typ === 'premium') {
      const bE = 0.46, hE = 0.13, yE = -0.005 - hE / 2;                     // Einschub außen 46 × 13 cm, Oberkante unter dem Randstein
      anWand(new THREE.Mesh(new THREE.BoxGeometry(bE, hE, 0.02), einschubMat), o, 0.006, yE);
      const bO = 0.38, hO = 0.075, yO = yE + 0.012;                         // Öffnung, leicht nach oben versetzt
      anWand(new THREE.Mesh(new THREE.BoxGeometry(bO, hO, 0.024), dunkel), o, 0.007, yO);
      const lippe = new THREE.Mesh(new THREE.BoxGeometry(bO - 0.02, 0.012, 0.03), einschubMat); anWand(lippe, o, 0.012, yO - hO / 2 + 0.006); // untere Kante (Wehr)
    } else rahmenUm(o, 0.30, 0.10, WS + 0.01, 0.015);                       // Standard: Öffnung auf Wasserhöhe, schmaler Rahmen
  }
  // Einlaufdüsen gegenüber dem Skimmer, Treppe/Leiter werden ausgespart
  const belegung = einstiegsBelegung(m, cfg.einstieg, cfg.seite, cfg.richtwerte);
  const dRegel = cfg.duesenRegel ?? { obere_reihe_unter_kante_m: 0.3, untere_reihe_ueber_boden_m: 0.35, abstand_ueber_sitzbank_m: 0.6 };
  duesenOrte(m, cfg.duesen ?? '2_oben', belegung, dRegel, cfg.richtwerte).forEach((o) => ausrichten(duesenModell(einbau), o, o.y));
  if (cfg.led && cfg.led.anzahl > 0) {
    const lr = cfg.ledRegel ?? { unter_wasserspiegel_m: 0.6, randabstand_m: 0.5, durchmesser_m: 0.17 };
    const frei = { xVon: -L / 2 + (m.form === 'oval' ? B / 2 : 0) + belegung.tiefe + 0.3 };
    ledOrte(m, cfg.led.seite ?? 'lang_a', cfg.led.lage ?? 0.5, cfg.led.anzahl, frei, lr.randabstand_m)
      .forEach((o) => ausrichten(ledModell(cfg.led.hex, lr.durchmesser_m), o, WS - lr.unter_wasserspiegel_m));
  }

  if (!(cfg.leiterAusblenden && /leiter/.test(cfg.einstieg))) baueEinstieg(group, { m, einstieg: cfg.einstieg, seite: cfg.seite, r: cfg.richtwerte, wand, edelstahl, ws: WS });
  group.traverse((o) => { if (o.isMesh && o !== wasser) { o.castShadow = o !== boden && o !== waende && o.parent === group; } }); // Kleinteile werfen keine Schatten
  return group;
}

/** Treppen, Sitzbänke und Leitern nach den bestätigten Richtwerten (PP-Datenblatt S. 3). */
function baueEinstieg(group, { m, einstieg, seite, r, wand, edelstahl }) {
  const { L, B, T } = m;
  const s = seite === 'rechts' ? 1 : -1;      // Ecke an der Schmalseite (z-Richtung)
  const x0 = -L / 2;                          // Schmalseite mit dem Einstieg
  const h = r.stufenhoehe_m, d = r.stufentiefe_m;
  const n = stufenAnzahl(T, r);
  const art = einstieg;
  const doppelt = wand.clone(); doppelt.side = THREE.DoubleSide;
  doppelt.onBeforeCompile = wand.onBeforeCompile; doppelt.customProgramCacheKey = wand.customProgramCacheKey; // Unterwasser-Tönung mitnehmen

  if (/leiter/.test(art) || !art) { baueLeiter(group, m, seite, r, edelstahl); return; }

  const block = (xa, xb, za, zb, oben) => { // massiver Block vom Boden bis zur Oberkante "oben"
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(xb - xa, oben + T, zb - za), wand);
    mesh.position.set((xa + xb) / 2, (oben - T) / 2, (za + zb) / 2);
    group.add(mesh);
  };
  const breite = treppenBreite(art, m, r);
  const zEcke = (b) => (s < 0 ? [-B / 2, -B / 2 + b] : [B / 2 - b, B / 2]);
  const zRest = (b) => (s < 0 ? [-B / 2 + b, B / 2] : [-B / 2, B / 2 - b]);
  const keil = (form, i) => { // Dreieck oder Viertelkreis in der Ecke, Höhe passend zur Stufe i
    const leg = (breite * i) / n, sh = new THREE.Shape();
    sh.moveTo(0, 0);
    if (form === 'rund') { sh.lineTo(leg, 0); sh.absarc(0, 0, leg, 0, (s * Math.PI) / 2, s < 0); }
    else if (s < 0) { sh.lineTo(leg, 0); sh.lineTo(0, -leg); }
    else { sh.lineTo(0, leg); sh.lineTo(leg, 0); }           // gleiche Umlaufrichtung wie links, sonst fehlen die Flächen
    sh.closePath();
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: T - h * i, bevelEnabled: false, curveSegments: 24 }).rotateX(-Math.PI / 2), doppelt);
    mesh.position.set(x0, -T, s * B / 2); // Form-y wird zu Welt -z, Extrusion zu +y
    group.add(mesh);
  };
  const volleBreite = VOLLE_BREITE.includes(art);
  const diagonal = art.includes('diagonal') || art === 'diagonaltreppe';
  const rund = art.includes('rund');
  const mitBank = art.includes('sitzbank') || art.includes('sitzstufe');

  for (let i = 1; i <= n; i++) {
    if (volleBreite) block(x0, x0 + i * d, -B / 2, B / 2, -h * i);
    else if (diagonal) keil('diagonal', i);
    else if (rund) keil('rund', i);
    else { const [za, zb] = zEcke(breite); block(x0, x0 + i * d, za, zb, -h * i); } // seitliche/gerade Treppe an der Schmalseite
  }
  if (mitBank) {
    // Sitzbank auf Höhe der 2. Stufe, so tief wie die Treppe dort – läuft bündig in die zweite Stufe hinein
    // Bei diagonaler/runder Treppe läuft die Bank über die ganze Schmalseite bis in die Ecke und verschmilzt dort
    // mit der 2. Stufe (die oberste Stufe sitzt darauf) – keine Lücke zwischen Bank und Treppe.
    const stufe = Math.min(2, n), tiefe = Math.max(stufe * d, r.sitzstufe_sitzbank?.tiefe_m ?? 0.45);
    const [za, zb] = diagonal || rund ? [-B / 2, B / 2] : zRest(breite);
    block(x0, x0 + tiefe, za, zb, -h * stufe);
  }
}

/**
 * Edelstahlleiter (Weitholm, nach Produktbild): zwei Holme, die außen in Bodenhülsen mit Abdeckrosette im Randstein
 * stecken, in einem großen Bogen über den Beckenrand führen, schräg zur Wand abfallen und dann senkrecht ins Becken
 * gehen. Dazwischen flache Edelstahl-Trittstufen mit schwarzen Endkappen; unten J-förmige Füße mit Wandpuffern.
 * Mittig an der Schmalseite, leicht versetzt (Platz für die Einlaufdüsen).
 */
function baueLeiter(group, m, seite, r, edelstahl) {
  const { T } = m, lr = r.leiter ?? { breite_m: 0.5, stufe_tiefe_m: 0.1 };
  const zc = leiterZ(m, seite);
  const w = endpunkt(m, -1, zc), nx = w.nx, nz = w.nz;         // Wandpunkt und Richtung ins Becken
  const tx = -nz, tz = nx;                                      // entlang der Wand
  const P = (innen, y, quer) => new THREE.Vector3(w.x + nx * innen + tx * quer, y, w.z + nz * innen + tz * quer);
  const unten = -Math.min(T - 0.15, 1.25), rohr = 0.021, iv = LEITER_HOLM_INNEN, ha = LEITER_HUELSE; // iv: Abstand der senkrechten Holme von der Wand
  const schwarz = new THREE.MeshStandardMaterial({ color: 0x151719, roughness: 0.6 });
  for (const q of [-lr.breite_m / 2, lr.breite_m / 2]) {
    const c = new THREE.CurvePath(), L = (a, b) => c.add(new THREE.LineCurve3(a, b)), Q = (a, k, b) => c.add(new THREE.QuadraticBezierCurve3(a, k, b));
    // Form nach Produktbild (weite Tiefbeckenleiter): hinten senkrecht aus der Bodenhülse, oben enger Haarnadelbogen,
    // dann gerade schräg nach vorn bis knapp über den Rand und senkrecht ins Becken
    const hb = 0.70, r0 = 0.08, xa2 = ha + 2 * r0;                                  // Höhe Bogenansatz, Bogenradius
    const schraeg = new THREE.Vector2(iv - 0.02 - xa2, 0.16 - hb).normalize();      // Richtung der Schräge
    L(P(ha, 0.0, q), P(ha, hb, q));                                                 // aus der Bodenhülse senkrecht hoch
    c.add(new THREE.CubicBezierCurve3(P(ha, hb, q), P(ha, hb + r0 * 1.33, q),        // enger Haarnadelbogen oben
      P(xa2 - schraeg.x * r0 * 1.33, hb - schraeg.y * r0 * 1.33, q), P(xa2, hb, q))); // Ende tangential in die Schräge
    L(P(xa2, hb, q), P(iv - 0.02, 0.16, q));                                        // gerade schräg nach vorn
    Q(P(iv - 0.02, 0.16, q), P(iv, 0.11, q), P(iv, 0.04, q));                       // in die Senkrechte
    L(P(iv, 0.04, q), P(iv, unten + 0.08, q));                                      // senkrecht ins Becken
    Q(P(iv, unten + 0.08, q), P(iv, unten - 0.02, q), P(0.03, unten, q));           // J-Fuß zurück zur Wand
    group.add(new THREE.Mesh(new THREE.TubeGeometry(c, 96, rohr, 12), edelstahl));
    const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.012, 20), edelstahl); rosette.position.copy(P(ha, 0.026, q)); group.add(rosette);
    const puffer = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), schwarz); puffer.position.copy(P(0.02, unten, q)); group.add(puffer);
  }
  // Flache Trittstufen (Edelstahl, ca. 8 cm tief) mit schwarzen Endkappen, Abstand ca. 25 cm
  const tritt = new THREE.MeshStandardMaterial({ color: 0xdfe4e7, metalness: 0.55, roughness: 0.35 });
  const dreh = Math.atan2(-nz, nx);
  for (let y = -0.25; y > unten + 0.12; y -= 0.25) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(lr.stufe_tiefe_m * 0.8, 0.018, lr.breite_m - 0.02), tritt);
    st.position.copy(P(iv + 0.02, y, 0)); st.rotation.y = dreh; group.add(st);
    for (const q of [-lr.breite_m / 2, lr.breite_m / 2]) {
      const kappe = new THREE.Mesh(new THREE.BoxGeometry(lr.stufe_tiefe_m * 0.85, 0.035, 0.03), schwarz);
      kappe.position.copy(P(iv + 0.02, y, q - Math.sign(q) * 0.01)); kappe.rotation.y = dreh; group.add(kappe);
    }
  }
}

/**
 * Weiche Verdeckung (wie Umgebungsverdeckung) im Becken: Wo zwei Flächen aufeinandertreffen – Boden und Wand, zwei
 * Wände in der Ecke –, kommt weniger Licht hin; dort wird es sanft dunkler. Wird aus der Lage im Becken berechnet
 * (zweitkleinster Abstand zu Boden und Wänden), kostet also kaum Rechenzeit. Wirkt auch auf Treppen und Bänke.
 */
function eckenVerdeckung(mat, m, group, traeger) {
  const inv = { value: new THREE.Matrix4() };
  traeger.onBeforeRender = () => { inv.value.copy(group.matrixWorld).invert(); }; // Lage des Beckens in der Welt
  const r = m.form === 'rund' ? m.L / 2 : m.form === 'oval' ? m.B / 2 : 0;
  const alt = mat.onBeforeCompile.bind(mat), altSchluessel = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (sh, renderer) => {
    alt(sh, renderer);
    Object.assign(sh.uniforms, { uEckInv: inv, uEckHalb: { value: new THREE.Vector2(m.L / 2, m.B / 2) }, uEckR: { value: r }, uEckT: { value: m.T } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEckWelt;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvEckWelt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEckWelt; uniform mat4 uEckInv; uniform vec2 uEckHalb; uniform float uEckR; uniform float uEckT;')
      .replace('#include <opaque_fragment>', `{
          vec3 q = (uEckInv * vec4(vEckWelt, 1.0)).xyz;
          float dy = max(q.y + uEckT, 0.0), s2;
          if (uEckR > 0.0) { // rund/oval: Abstand zur Wand über abgerundetes Rechteck
            vec2 d = abs(q.xz) - (uEckHalb - uEckR); float dw = max(-(length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uEckR), 0.0);
            s2 = max(dy, dw);
          } else {
            float dx = max(uEckHalb.x - abs(q.x), 0.0), dz = max(uEckHalb.y - abs(q.z), 0.0);
            float a = min(dy, min(dx, dz)), b = max(dy, max(dx, dz)); s2 = dy + dx + dz - a - b; // zweitkleinster Abstand
          }
          outgoingLight *= 1.0 - 0.32 * exp(-s2 / 0.22);
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => altSchluessel() + '|ecken1';
}

/**
 * Tönt ein Material unterhalb des Wasserspiegels wie echtes Wasser (Lambert-Beer):
 * Licht wird auf dem Weg durchs Wasser je Farbe unterschiedlich geschluckt (Rot zuerst, Blau zuletzt) und
 * durch Streulicht in Wasserfarbe ersetzt. Der Weg ist umso länger, je tiefer die Stelle liegt und je flacher
 * man auf das Wasser schaut. Über Wasser bleibt die Farbe unverändert.
 */
function unterWasserToenung(mat, farbe, ws) {
  mat.onBeforeCompile = (shader) => {
    const lin = farbe.clone().convertSRGBToLinear();
    // Schluckrate je Meter: klares Wasser (Rot 0,45 · Grün 0,09 · Blau 0,035 je m) plus etwas Tönung aus der Wasserfarbe
    const rein = [0.45, 0.09, 0.035];
    const schluck = [lin.r, lin.g, lin.b].map((v, i) => rein[i] - Math.log(Math.max(v, 0.03)) * 0.06);
    shader.uniforms.uWasserFarbe = { value: lin };
    shader.uniforms.uSchluck = { value: new THREE.Vector3(...schluck) };
    shader.uniforms.uWS = { value: ws };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWelt;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWelt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWelt;\nuniform vec3 uWasserFarbe;\nuniform vec3 uSchluck;\nuniform float uWS;')
      .replace('#include <opaque_fragment>', `
        float tiefe = max(uWS - vWelt.y, 0.0);
        if (tiefe > 0.0) {
          vec3 blick = normalize(cameraPosition - vWelt);
          // Weg im Wasser: Licht von oben herein (≈ Tiefe) + zurück zum Auge (Tiefe / Sinus des Blickwinkels)
          float weg = tiefe * (1.0 + 1.0 / max(abs(blick.y), 0.25));
          vec3 durch = exp(-uSchluck * weg);
          vec3 streu = uWasserFarbe * 0.35;                       // Streulicht im Wasser
          outgoingLight = outgoingLight * durch + streu * (1.0 - durch);
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'unterwasser3' + ws.toFixed(3) + farbe.getHexString();
}
