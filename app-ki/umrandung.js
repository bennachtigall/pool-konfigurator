// Umrandung aus Beckenrandsteinen. Steinmaße und Farben kommen aus der JSON-Datei.
// Rechteckbecken: Steine werden an jeder Seite auf die Länge verteilt (Eckstein-Optik).
// Oval-/Rundbecken: durchgehender Ring aus Radiensteinen mit Querfugen, bündig an der Beckenwand.
// Außerdem: optionale WPC-Terrasse rund um den Pool (baueWpc).
import * as THREE from 'three';
import { rauTextur } from './materialien.js';
import { masse, umrissPunkte, flaecheGeo } from './pool.js';

/** Steinmaße (m) aus dem Datenblatt-Eintrag. */
export function steinMasse(u) {
  if (u.masse_mm) {
    const mm = u.masse_mm;
    return { l: mm.laenge / 1000, b: mm.breite / 1000, h: (mm.hoehe ?? mm.hoehe_hinten) / 1000, nase: mm.hoehe_schwallkante ? { h: mm.hoehe_schwallkante / 1000, v: (mm.ueberstand_kante ?? 20) / 1000 } : null };
  }
  const g = u.steine.find((x) => x.typ === 'gerade');
  return { l: g.masse_cm[0] / 100, b: g.masse_cm[1] / 100, h: u.staerke_cm / 100, nase: null };
}

/** Farbwert eines Umrandungsfarbe-Eintrags (id oder Objekt mit id). */
export function umrandungsFarbe(daten, f) {
  return daten.farben_3d.umrandung[typeof f === 'string' ? f : f.id];
}

/**
 * Baut die Umrandung.
 * Rückgabe: { group, breite } – "breite" ist die Steinbreite (Abstand Becken bis Außenkante).
 */
export function baueUmrandung(pool, groesse, u, hex, skimmerOrte = null, skimmer = null) {
  const m = masse(pool, groesse);
  const st = steinMasse(u);
  const bw = st.b;
  const group = new THREE.Group();

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, bumpMap: rauTextur(1), bumpScale: 0.6 });
  const fugeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex).multiplyScalar(0.55), roughness: 1 });
  const basis = new THREE.Color(hex), farbe = new THREE.Color();
  const obenY = 0.02;                                   // Steinoberkante 2 cm über dem Boden (Steinstärke laut Datenblatt)
  const fuge = 0.003;                                   // schmale, bündige Fuge

  if (m.form === 'rechteck') {
    // Lange Seiten laufen über die Ecken (Eckstein), kurze Seiten dazwischen – Steine bündig an der Beckenwand
    const platz = [];
    const seite = (laenge, cx, cz, rot) => {
      const anz = Math.max(1, Math.round(laenge / st.l)), len = laenge / anz;
      for (let i = 0; i < anz; i++) {
        const t = -laenge / 2 + len * (i + 0.5);
        platz.push({ x: cx + (rot ? 0 : t), z: cz + (rot ? t : 0), rot, len: len - fuge });
      }
    };
    seite(m.L + 2 * bw, 0, -(m.B / 2 + bw / 2), 0);
    seite(m.L + 2 * bw, 0, +(m.B / 2 + bw / 2), 0);
    seite(m.B - fuge, -(m.L / 2 + bw / 2), 0, Math.PI / 2);
    seite(m.B - fuge, +(m.L / 2 + bw / 2), 0, Math.PI / 2);
    const steine = new THREE.InstancedMesh(new THREE.BoxGeometry(1, st.h, bw - fuge), mat, platz.length);
    const tmp = new THREE.Object3D();
    platz.forEach((p, i) => {
      tmp.position.set(p.x, obenY - st.h / 2, p.z); tmp.rotation.set(0, p.rot, 0); tmp.scale.set(p.len, 1, 1); tmp.updateMatrix();
      steine.setMatrixAt(i, tmp.matrix);
      farbe.copy(basis).offsetHSL(0, 0, (((i * 37) % 11) / 11 - 0.5) * 0.04); // leichte Farbabweichung je Stein
      steine.setColorAt(i, farbe);
    });
    steine.receiveShadow = true;
    group.add(steine);
  } else {
    // Oval/Rund: durchgehender Ring (Radiensteine) bündig an der Beckenwand, Fugen quer zur Kante
    const innen = umrissPunkte(m, 0, 144), aussen = umrissPunkte(m, bw, 144);
    const ringGeo = new THREE.ExtrudeGeometry(flaecheGeo(aussen, [innen]), { depth: st.h, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, mat.clone()); ring.material.color.copy(basis);
    ring.position.y = obenY - st.h; ring.receiveShadow = true; group.add(ring);
    // Fugen: alle ca. 60 cm (gemessen auf der Mittellinie der Steinreihe)
    const mitte = umrissPunkte(m, bw / 2, 288), seg = mitte.map((q, i) => q.distanceTo(mitte[(i + 1) % mitte.length]));
    const gesamt = seg.reduce((x, y) => x + y, 0), anz = Math.max(8, Math.round(gesamt / st.l)), schritt = gesamt / anz;
    const fugen = new THREE.InstancedMesh(new THREE.BoxGeometry(fuge, 0.002, bw), fugeMat, anz), tmp = new THREE.Object3D();
    for (let k = 0; k < anz; k++) {
      let rest = k * schritt, i = 0;
      while (rest > seg[i]) { rest -= seg[i]; i++; }
      const a = mitte[i], b = mitte[(i + 1) % mitte.length], f = rest / seg[i];
      tmp.position.set(a.x + (b.x - a.x) * f, obenY + 0.0005, a.y + (b.y - a.y) * f);
      tmp.rotation.set(0, -Math.atan2(b.y - a.y, b.x - a.x), 0); tmp.updateMatrix();
      fugen.setMatrixAt(k, tmp.matrix);
    }
    group.add(fugen);
  }

  // Über dem Skimmer. Standard und High-Level: nur eine dezente Fuge in Skimmergröße, als könnte man den Stein dort
  // herausheben. Premium Skimmer (Datenblatt-Bilder): bündiger Deckel, mit dem Randmaterial gefüllt, schmaler Rahmen
  // in Einschubfarbe und ein dunkler Griffschlitz am äußeren Ende.
  // Lokale Achsen: x entlang der Wand, z von der Wand weg nach außen.
  const premium = skimmer?.typ === 'premium';
  const deckelMat = premium ? new THREE.MeshStandardMaterial({ color: skimmer.hex, roughness: skimmer.metall ? 0.3 : 0.55, metalness: skimmer.metall ? 0.75 : 0 }) : null;
  const schlitzMat = new THREE.MeshStandardMaterial({ color: 0x15191c, roughness: 0.8 });
  for (const o of skimmerOrte ?? []) {
    const rahmen = new THREE.Group();
    const w = premium ? 0.34 : 0.42, t = premium ? Math.min(0.27, bw - 0.03) : Math.min(0.26, bw - 0.03);
    const d = premium ? 0.008 : 0.004, linienMat = premium ? deckelMat : fugeMat;
    for (const [sx, sz, lx, lz] of [[0, -t / 2, w, d], [0, t / 2, w, d], [-w / 2, 0, d, t], [w / 2, 0, d, t]]) {
      const linie = new THREE.Mesh(new THREE.BoxGeometry(lx, premium ? 0.003 : 0.002, lz), linienMat); linie.position.set(sx, 0, sz); rahmen.add(linie);
    }
    if (premium) { // Griffschlitz am äußeren Ende, mit Rahmen
      const sl = 0.16, sb = 0.022, sz = t / 2 - 0.045;
      const schlitz = new THREE.Mesh(new THREE.BoxGeometry(sl, 0.0035, sb), schlitzMat); schlitz.position.set(0, 0, sz); rahmen.add(schlitz);
      for (const [px, pz, lx, lz] of [[0, sz - sb / 2 - 0.004, sl + 0.016, 0.008], [0, sz + sb / 2 + 0.004, sl + 0.016, 0.008], [-sl / 2 - 0.004, sz, 0.008, sb], [sl / 2 + 0.004, sz, 0.008, sb]]) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(lx, 0.004, lz), deckelMat); r.position.set(px, 0, pz); rahmen.add(r);
      }
    }
    rahmen.position.set(o.x - o.nx * (bw / 2), obenY + 0.0006, o.z - o.nz * (bw / 2));
    rahmen.rotation.y = Math.atan2(-o.nx, -o.nz);
    group.add(rahmen);
  }
  return { group, breite: bw };
}

/**
 * Dielen-Textur (Graustufen, wird mit der Farbe multipliziert): 4 Dielen nebeneinander, Höhe = 4 Dielenlängen.
 * Jede Diele hat Längsrillen und leichte Maserung; die Stöße (Brettenden) liegen je Reihe versetzt
 * (Versatz 0 · ½ · ¼ · ¾ Brettlänge), so wie WPC-Dielen verlegt werden.
 */
function dielenTextur() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024; const g = c.getContext('2d');
  const bl = 256, versatz = [0, 0.5, 0.25, 0.75];                                               // 1 Brettlänge = 256 px
  for (let k = 0; k < 4; k++) {
    const x0 = k * 64;
    g.fillStyle = '#e6e6e6'; g.fillRect(x0, 0, 64, 1024);
    for (let x = 8; x < 58; x += 8) { g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(x0 + x, 0, 2, 1024); } // Rillen der WPC-Diele
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(x0 + 60, 0, 4, 1024);                          // Fuge zur nächsten Diele
    for (let y = versatz[k] * bl; y < 1024; y += bl) {                                         // Stoß am Brettende (versetzt)
      const ton = 225 + Math.random() * 25; g.fillStyle = `rgb(${ton},${ton},${ton})`; g.globalCompositeOperation = 'multiply';
      g.fillRect(x0, y + 2, 60, bl - 2); g.globalCompositeOperation = 'source-over';           // jedes Brett leicht anders im Ton
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x0, y, 60, 2);
    }
  }
  for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * 256, Math.random() * 1024, 1, 20 + Math.random() * 80); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/**
 * WPC-Terrasse: direkt an den Randsteinen ein ca. 30 cm breiter Rahmen („Bilderrahmen“, Dielen ringsum, an den Ecken
 * auf Gehrung), außen herum die Terrassenfläche mit Dielen in Längsrichtung. Einfache Visualisierung.
 * r: Daten aus "wpc_terrasse", off: Abstand Beckenwand bis Außenkante der Randsteine, hex: Dielenfarbe.
 */
export function baueWpc(m, r, off, hex) {
  const group = new THREE.Group(), dicke = 0.025, oben = 0.02;
  const tex = dielenTextur();
  const mat = () => { const t = tex.clone(); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ color: hex, roughness: 0.75, map: t }); };
  const kante = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex).multiplyScalar(0.7), roughness: 0.85 });
  const platte = (shape, m2, uvLaengs) => { // flache Platte; UVs in Metern, Dielen entlang x (uvLaengs) oder z
    const geo = new THREE.ExtrudeGeometry(shape, { depth: dicke, bevelEnabled: false, curveSegments: 48 }).rotateX(-Math.PI / 2);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (uvLaengs ? p.getZ(i) : p.getX(i)) / (4 * (r.diele_breite_m + r.fuge_m)), (uvLaengs ? p.getX(i) : p.getZ(i)) / (4 * (r.diele_laenge_m ?? 2)));
    const mesh = new THREE.Mesh(geo, [m2, kante]); mesh.position.y = oben - dicke; mesh.receiveShadow = true; return mesh;
  };
  const rb = r.rahmen_breite_m, dw = r.diele_breite_m, fg = r.fuge_m;
  if (m.form === 'rechteck') {
    // Rahmen: je Seite zwei Dielen parallel zur Kante, Enden auf Gehrung (45°)
    for (let k = 0; k < 2; k++) {
      const a = off + k * (dw + fg), b = Math.min(a + dw, off + rb);
      const hl = (d) => m.L / 2 + d, hb = (d) => m.B / 2 + d;
      const trapez = (pts) => new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
      group.add(platte(trapez([[-hl(a), -hb(a)], [hl(a), -hb(a)], [hl(b), -hb(b)], [-hl(b), -hb(b)]]), mat(false), true));
      group.add(platte(trapez([[-hl(b), hb(b)], [hl(b), hb(b)], [hl(a), hb(a)], [-hl(a), hb(a)]]), mat(false), true));
      group.add(platte(trapez([[-hl(b), -hb(b)], [-hl(a), -hb(a)], [-hl(a), hb(a)], [-hl(b), hb(b)]]), mat(true), false));
      group.add(platte(trapez([[hl(a), -hb(a)], [hl(b), -hb(b)], [hl(b), hb(b)], [hl(a), hb(a)]]), mat(true), false));
    }
  } else {
    // Oval/Rund: Rahmen als zwei Dielenringe
    for (let k = 0; k < 2; k++) {
      const a = off + k * (dw + fg), b = Math.min(a + dw, off + rb);
      group.add(platte(flaecheGeo(umrissPunkte(m, b, 144), [umrissPunkte(m, a, 144)]), mat(false), true));
    }
  }
  // Terrassenfläche außen herum, Dielen längs (entlang der Beckenlänge)
  const ue = r.terrasse_ueberstand_m, X = m.L / 2 + off + rb + ue, Z = m.B / 2 + off + rb + ue;
  const aussen = [new THREE.Vector2(-X, -Z), new THREE.Vector2(X, -Z), new THREE.Vector2(X, Z), new THREE.Vector2(-X, Z)];
  group.add(platte(flaecheGeo(aussen, [umrissPunkte(m, off + rb + 0.003, 144)]), mat(false), true));
  group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return group;
}
