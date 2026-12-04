// Geschlossener Poolkörper für das freie 3D-Modell und den GLB-Export.
// Je nach Aufbau (Feld "aufbau" in der JSON-Datei):
//   "steine"          Systemstein-/Kompaktpool: Wand aus einzelnen Styroporsteinen im Läuferverband
//   "pp_fertigbecken" Polypropylen-Fertigbecken: Außenhaut mit Versteifungsrippen und Rohren (nach Baustellenfotos)
//   sonst             einfacher, glatter Betonkörper
import * as THREE from 'three';
import { rauTextur } from './materialien.js';
import { umrissPunkte, flaecheGeo, wandOrte } from './pool.js';

/** Dicke der Außenwand (m): so weit ragt der Körper über den Beckenrand hinaus. */
export function koerperDicke(aufbau, off = 0.12) {
  if (aufbau?.typ === 'steine') return aufbau.wanddicke_m;
  if (aufbau?.typ === 'pp_fertigbecken') return (aufbau.wand_platte_mm + aufbau.daemmung_mm) / 1000;
  return off;
}

/** Baut den Körper passend zum Aufbau des Pools. */
export function baueKoerper(m, aufbau, off = 0.12, technik = null) {
  if (aufbau?.typ === 'steine') return steinKoerper(m, aufbau);
  if (aufbau?.typ === 'pp_fertigbecken') return ppKoerper(m, aufbau, technik);
  if (m.form !== 'rechteck') return stahlwandKoerper(m);
  return allgemeinKoerper(m, off);
}

const mat = (hex, r = 0.9, met = 0) => new THREE.MeshStandardMaterial({ color: hex, roughness: r, metalness: met });

function allgemeinKoerper(m, off) {
  const group = new THREE.Group(), material = mat(0xbfc3c6);
  // 3 mm Abstand zur Beckenhaut: sonst liegen Flächen genau aufeinander und „flimmern“ (besonders durchs Spiegelwasser)
  const aussen = umrissPunkte(m, off), innen = umrissPunkte(m, 0.003);
  const ring = new THREE.Mesh(new THREE.ExtrudeGeometry(flaecheGeo(aussen, [innen]), { depth: m.T + 0.05, bevelEnabled: false }).rotateX(-Math.PI / 2), material);
  ring.position.y = -(m.T + 0.05);
  const platte = new THREE.Mesh(new THREE.ExtrudeGeometry(flaecheGeo(aussen), { depth: 0.05, bevelEnabled: false }).rotateX(-Math.PI / 2), material);
  platte.position.y = -(m.T + 0.053);
  ring.name = 'Poolkoerper_Wand'; platte.name = 'Poolkoerper_Boden';
  group.add(ring, platte);
  return group;
}

/**
 * Oval-/Rundpool: dünne Stahlwand (verzinkt), oben Metallring mit Kunststoff-Handlauf, darunter ein Betonfundament.
 * Keine Detailarbeit – das Becken wird im Garten ohnehin eingelassen gezeigt.
 */
function stahlwandKoerper(m) {
  const g = new THREE.Group(), stahl = mat(0xb9bec2, 0.45, 0.55), handlauf = mat(0xeceeef, 0.4), beton = mat(0xa3a39e, 0.95);
  const ring = (off0, off1, y0, y1, material) => {
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(flaecheGeo(umrissPunkte(m, off1, 144), [umrissPunkte(m, off0, 144)]), { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2), material);
    mesh.position.y = y0; g.add(mesh); return mesh;
  };
  ring(0.003, 0.008, -m.T, -0.02, stahl).name = 'Stahlwand';              // 5 mm Stahlmantel
  ring(0.003, 0.045, -0.06, 0.0, handlauf).name = 'Handlauf';              // Metallring mit Kunststoff-Handlauf oben
  const fundament = new THREE.Mesh(new THREE.ExtrudeGeometry(flaecheGeo(umrissPunkte(m, 0.25, 144)), { depth: 0.15, bevelEnabled: false }).rotateX(-Math.PI / 2), beton);
  fundament.position.y = -m.T - 0.153; fundament.name = 'Betonfundament'; g.add(fundament);
  // Stützen der Stahlwand alle ca. 1,2 m
  const pts = umrissPunkte(m, 0.02, 144), umfang = pts.reduce((a, q, i) => a + q.distanceTo(pts[(i + 1) % pts.length]), 0);
  const anz = Math.round(umfang / 1.2), schritt = Math.max(1, Math.floor(pts.length / anz));
  for (let i = 0; i < pts.length; i += schritt) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.04, m.T - 0.08, 0.04), stahl); st.position.set(pts[i].x, -m.T / 2 - 0.04, pts[i].y); g.add(st);
  }
  return g;
}

/** Stoßfugen: teilt eine Länge in Steinsegmente; "versatz" verschiebt die erste Fuge (Läuferverband). */
function reihe(laenge, sl, versatz) {
  const fugen = [0];
  for (let p = versatz > 0 ? versatz : sl; p < laenge - 1e-6; p += sl) fugen.push(p);
  fugen.push(laenge);
  const segmente = [];
  for (let i = 0; i < fugen.length - 1; i++) if (fugen[i + 1] - fugen[i] > 0.02) segmente.push([fugen[i], fugen[i + 1]]);
  return segmente;
}

/** Styroporsteine: Lagen im Läuferverband, an den Ecken abwechselnd durchgehend (Eckverband). */
function steinKoerper(m, a) {
  const { L, B, T } = m;
  const [sl, t, sh0] = a.stein_m;                 // Länge, Dicke, Höhe eines Steins
  const n = Math.max(1, Math.round(T / sh0)), sh = T / n;
  const gruppe = new THREE.Group();
  const teile = [];
  for (let k = 0; k < n; k++) {
    const y = -T + sh * (k + 0.5), gerade = k % 2 === 0, versatz = gerade ? 0 : sl / 2;
    const lx = gerade ? L + 2 * t : L;           // lange Seiten laufen in geraden Lagen über die Ecken
    for (const sz of [-1, 1]) for (const [p, q] of reihe(lx, sl, versatz)) teile.push({ x: -lx / 2 + (p + q) / 2, y, z: sz * (B / 2 + t / 2), len: q - p, rot: 0 });
    const lz = gerade ? B : B + 2 * t;           // kurze Seiten in den ungeraden Lagen
    for (const sx of [-1, 1]) for (const [p, q] of reihe(lz, sl, versatz)) teile.push({ x: sx * (L / 2 + t / 2), y, z: -lz / 2 + (p + q) / 2, len: q - p, rot: Math.PI / 2 });
  }
  const steineMat = mat(0xffffff, 0.95); steineMat.bumpMap = rauTextur(2); steineMat.bumpScale = 0.8; // körniges Styropor
  const steine = new THREE.InstancedMesh(new THREE.BoxGeometry(1, sh - 0.008, t - 0.006), steineMat, teile.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  teile.forEach((s, i) => {
    o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.rot, 0); o.scale.set(s.len - 0.008, 1, 1); o.updateMatrix();
    steine.setMatrixAt(i, o.matrix);
    steine.setColorAt(i, c.set(0xe9ebe6).offsetHSL(0, 0, (((i * 53) % 13) / 13 - 0.5) * 0.05)); // leichte Farbstreuung
  });
  steine.name = 'Styroporsteine';
  const bd = a.boden.dicke_m;                    // Bodenplatte (bauseits, Richtwert)
  const boden = new THREE.Mesh(new THREE.BoxGeometry(L + 2 * t, bd, B + 2 * t), mat(0x9a9d9f));
  boden.position.y = -T - bd / 2 - 0.003; boden.name = 'Bodenplatte'; // knapp unter der Beckenhaut
  gruppe.add(steine, boden);
  return gruppe;
}

/**
 * PP-Fertigbecken wie bei der Anlieferung (Fotos IMG_3413–3416): helle Außenhaut, graue senkrechte Stahlprofile,
 * schwarze Spannbänder, gedämmte Rohre (dunkelgrau) waagerecht ums Becken mit Bögen an den Ecken, oben eine
 * umlaufende weiße Kante (Abschlussprofil), unten die weiße Bodenplatte etwas überstehend.
 */
function ppKoerper(m, a, technik) {
  const { L, B, T } = m;
  const tw = (a.wand_platte_mm + a.daemmung_mm) / 1000, bp = (a.boden_platte_mm + a.daemmung_mm) / 1000;
  const r = a.rippen, gruppe = new THREE.Group();
  const haut = mat(0xebe6d6, 0.8), profil = mat(0x8e9396, 0.5, 0.4), daemm = mat(0x4b4f53, 0.85), band = mat(0x141516, 0.7), weiss = mat(0xf4f4f1, 0.5);
  const ring = new THREE.Mesh(new THREE.ExtrudeGeometry(flaecheGeo(umrissPunkte(m, tw), [umrissPunkte(m, 0.003)]), { depth: T + bp, bevelEnabled: false }).rotateX(-Math.PI / 2), haut);
  ring.position.y = -(T + bp); ring.name = 'PP_Aussenhaut';
  const boden = new THREE.Mesh(new THREE.ExtrudeGeometry(flaecheGeo(umrissPunkte(m, tw + 0.06)), { depth: bp, bevelEnabled: false }).rotateX(-Math.PI / 2), weiss);
  boden.position.y = -(T + bp) - 0.003; boden.name = 'PP_Boden';
  const kante = new THREE.Mesh(new THREE.ExtrudeGeometry(flaecheGeo(umrissPunkte(m, tw + 0.05), [umrissPunkte(m, 0.003)]), { depth: 0.04, bevelEnabled: false }).rotateX(-Math.PI / 2), weiss);
  kante.position.y = -0.045; kante.name = 'PP_Abschlusskante';
  gruppe.add(ring, boden, kante);

  const aussen = tw + r.tiefe_m / 2;
  const seiten = [[L, 0, -(B / 2 + aussen), Math.PI], [L, 0, B / 2 + aussen, 0], [B, -(L / 2 + aussen), 0, -Math.PI / 2], [B, L / 2 + aussen, 0, Math.PI / 2]];
  const rohrY = [-T * 0.55, -T * 0.78];                                 // zwei waagerechte Rohrleitungen
  seiten.forEach(([len, cx, cz, rot]) => {
    const anz = Math.max(2, Math.round(len / r.abstand_m)), alle = new THREE.Group();
    for (let i = 0; i <= anz; i++) { // senkrechte U-Profile (Stahl, grau)
      const x = -len / 2 + (len * i) / anz;
      const steg = new THREE.Mesh(new THREE.BoxGeometry(r.breite_m, T - 0.05, 0.006), profil); steg.position.set(x, -T / 2 - 0.02, r.tiefe_m / 2); alle.add(steg);
      for (const sx of [-1, 1]) { const flansch = new THREE.Mesh(new THREE.BoxGeometry(0.006, T - 0.05, r.tiefe_m), profil); flansch.position.set(x + sx * r.breite_m / 2, -T / 2 - 0.02, 0); alle.add(flansch); }
    }
    for (let k = 1; k <= 3; k++) { // schwarze Spannbänder waagerecht
      const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.012, 0.003), band); b.position.set(0, -T * k / 4, -r.tiefe_m / 2 + 0.004); alle.add(b);
    }
    for (const y of rohrY) { // gedämmte Rohre vor den Profilen
      const rr = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, len, 14).rotateZ(Math.PI / 2), daemm);
      rr.position.set(0, y, r.tiefe_m / 2 + 0.045); alle.add(rr);
    }
    alle.position.set(cx, 0, cz); alle.rotation.y = rot;
    gruppe.add(alle);
  });
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) for (const y of rohrY) { // Rohrbögen an den Ecken (grau, PVC)
    const d = aussen + r.tiefe_m / 2 + 0.045;
    const bogen = new THREE.Mesh(new THREE.TorusGeometry(d * 0.0 + 0.06, 0.042, 10, 16, Math.PI / 2), mat(0x5d6b78, 0.5));
    bogen.rotation.x = Math.PI / 2; bogen.rotation.z = Math.atan2(ez, ex) - Math.PI / 4;
    bogen.position.set(ex * (L / 2 + d - 0.06), y, ez * (B / 2 + d - 0.06)); gruppe.add(bogen);
  }
  if (technik) ppTechnik(gruppe, m, a, technik);
  return gruppe;
}

/**
 * Technik außen am PP-Becken (wie auf den Baustellenfotos): Skimmer-Gehäuse mit Fallrohr,
 * Rohre der Einlaufdüsen und weiße Lampengehäuse mit Kabelrohr.
 */
function ppTechnik(gruppe, m, a, technik) {
  const tw = (a.wand_platte_mm + a.daemmung_mm) / 1000, rt = a.rippen.tiefe_m;
  const orte = wandOrte(m, technik.skimmerAnzahl ?? 1);
  const silber = mat(0xcfd3d6, 0.35, 0.6), grau = mat(0x3f4448, 0.6, 0.2), weiss = mat(0xf6f6f4, 0.45);
  const aussen = (o, d) => new THREE.Vector3(o.x - o.nx * d, 0, o.z - o.nz * d);   // Punkt außerhalb der Wand
  const drehen = (mesh, o) => { mesh.rotation.y = Math.atan2(o.nx, o.nz); return mesh; };
  for (const o of orte.skimmer) {                       // Skimmer-Gehäuse (silbern gedämmt) + Fallrohr nach unten
    const p = aussen(o, tw + rt + 0.17);
    const g = drehen(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.3), silber), o); g.position.set(p.x, -0.22, p.z); gruppe.add(g);
    const q = aussen(o, tw + rt + 0.1);
    const rohr = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, m.T * 0.55, 12), grau); rohr.position.set(q.x, -0.43 - m.T * 0.275, q.z); gruppe.add(rohr);
    const bogen = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), grau); bogen.position.set(q.x, -0.43, q.z); gruppe.add(bogen);
  }
  for (const o of technik.duesen ?? []) {               // Düsenanschlüsse außen (gleiche Lage wie innen)
    const p = aussen(o, tw + 0.05);
    const d = drehen(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 12).rotateX(Math.PI / 2), grau), o); d.position.set(p.x, o.y, p.z); gruppe.add(d);
  }
  if (technik.led && technik.ledOrte?.length) {         // Lampengehäuse außen: weiße Dosen mit Kabelrohr
    for (const o of technik.ledOrte) {
      const p = aussen(o, tw + 0.04), y = technik.ws - (technik.ledTiefe ?? 0.6);
      const dose = drehen(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 20).rotateX(Math.PI / 2), weiss), o); dose.position.set(p.x, y, p.z); gruppe.add(dose);
      const kabel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.35, 8), weiss); kabel.position.set(p.x, y + 0.2, p.z); gruppe.add(kabel);
    }
  }
}
