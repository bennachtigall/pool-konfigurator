// Teleskop-Überdachungen (Azure Flat Compact Boxsystem, Parade High/Low): Größenwahl und 3D-Aufbau.
// Alle Maße stammen aus der JSON-Datei. Gewählt wird die kleinste Größe, in die der Pool
// samt Umrandung passt (Regel vom 2026-11-15).
import * as THREE from 'three';

const fmt = (z) => String(Math.round(z * 100) / 100).replace('.', ',');

/** Einheitliche Größenliste: { B: Breite quer, L: Länge längs, h: Höhe, schiene } oder null (Größen fehlen/individuell). */
function groessenListe(u) {
  if (!Array.isArray(u.groessen)) return null;
  return u.groessen.map((g, idx) => ({ idx,
    B: g.innen_breite ?? g.breite, L: g.innen_laenge ?? g.laenge, h: g.hoehe,
    Ba: g.aussen_breite, La: g.aussen_laenge, // Außenmaße (nur für die Darstellung), falls bekannt
    schiene: g.schiene_laenge ?? (g.innen_laenge ?? g.laenge) + 3,
  }));
}

/** Kleinste passende Größe. Rückgabe { ok, groesse } oder { ok: false, grund }. */
export function waehleGroesse(u, m, randBreite) {
  if (u.bedingungen?.grund_offen && u.offen) return { ok: false, grund: u.bedingungen.grund_offen };
  const aussenL = m.L + 2 * randBreite, aussenB = m.B + 2 * randBreite;
  const liste = groessenListe(u);
  if (!liste) { // "individuell": wird passend zum Becken gefertigt
    return { ok: true, groesse: { B: aussenB + 0.2, L: aussenL + 0.2, h: 0.75, schiene: aussenL + 3.2 }, individuell: true };
  }
  const passend = liste.filter((g) => g.B >= aussenB - 1e-6 && g.L >= aussenL - 1e-6).sort((a, b) => a.B * a.L - b.B * b.L);
  if (passend.length) return { ok: true, groesse: passend[0] };
  const gross = liste[liste.length - 1];
  return { ok: false, grund: `Der Pool mit Umrandung (${fmt(aussenL)} × ${fmt(aussenB)} m) passt in keine Größe dieser Überdachung (größte: ${fmt(gross.L)} × ${fmt(gross.B)} m).` };
}

/**
 * Querschnitt eines Elements als Linienzug in der Ebene (z = quer, y = Höhe), von Fuß zu Fuß.
 *  bogen                 Azure Flat Compact: voller, weicher Bogen ab der Schiene
 *  bogen_mit_seitenwand  Parade High: hohe Glas-Seitenwände (ca. 3/4 der Höhe), darüber ein flacher Bogen mit Kante
 *  flach_mit_seitenwand  Parade Low: kurze Seitenwände, Dach nur ganz leicht gewölbt
 * Rückgabe { pts, hw }: hw = Höhe der Seitenwand (Traufe), 0 beim reinen Bogen.
 * Formen nach den Fotos des Herstellers (alukov.at / alukov.com) und den Datenblättern.
 */
const FUSS = 0.045; // Unterkante der Rahmen über dem Boden (auf der Laufschiene)
function querschnitt(art, W, h) {
  const pts = [], n = 28;
  if (art === 'bogen') { // etwas „voller“ als ein Kreisbogen: an den Seiten steiler
    for (let i = 0; i <= n; i++) { const u = i / n; pts.push([-W / 2 + W * u, FUSS + (h - FUSS) * (1 - Math.abs(2 * u - 1) ** 2.5)]); }
    return { pts, hw: 0 };
  }
  const hw = art === 'flach_mit_seitenwand' ? h - Math.min(0.014 * W, 0.15 * h) : 0.75 * h;
  pts.push([-W / 2, FUSS]);
  for (let i = 0; i <= n; i++) { const u = i / n; pts.push([-W / 2 + W * u, hw + (h - hw) * (1 - (2 * u - 1) ** 2)]); }
  pts.push([W / 2, FUSS]);
  return { pts, hw };
}
/** Höhe des Querschnitts an der Stelle z (für Pfosten und Längsprofile). */
function hoeheBei(pts, z) {
  for (let k = 0; k < pts.length - 1; k++) {
    const [z0, y0] = pts[k], [z1, y1] = pts[k + 1];
    if (z1 !== z0 && (z0 - z) * (z1 - z) <= 0) return y0 + ((z - z0) / (z1 - z0)) * (y1 - y0); // senkrechte Wandstücke überspringen
  }
  return 0;
}
/** Linienzug um `d` nach innen versetzen (mit Gehrung an den Knicken). */
function versetzt(pts, d) {
  const norm = (a, b) => { const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1; return [dy / l, -dz / l]; };
  return pts.map((p, i) => {
    const n1 = i > 0 ? norm(pts[i - 1], p) : norm(p, pts[i + 1]);
    const n2 = i < pts.length - 1 ? norm(p, pts[i + 1]) : n1;
    let mz = n1[0] + n2[0], my = n1[1] + n2[1];
    const l = Math.hypot(mz, my) || 1; mz /= l; my /= l;
    const k = d / Math.max(mz * n1[0] + my * n1[1], 0.5);
    return [p[0] + mz * k, p[1] + my * k];
  });
}

/** Fläche entlang x (Länge len) über einem Linienzug – die Polycarbonat-Scheibe. */
function scheibe(pts, len, material) {
  const pos = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, y0] = pts[i], [z1, y1] = pts[i + 1];
    pos.push(-len / 2, y0, z0, len / 2, y0, z0, len / 2, y1, z1, -len / 2, y0, z0, len / 2, y1, z1, -len / 2, y1, z1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
/**
 * Gebogenes Rahmenprofil quer zum Becken als EIN Körper: folgt dem Linienzug, `breite` in Längsrichtung,
 * `dicke` nach innen. `aussen` hebt es leicht über die Scheibe (z. B. Türrahmen).
 */
function rahmen(pts, x, breite, dicke, material, aussen = 0) {
  const a = aussen ? versetzt(pts, -aussen) : pts, innen = versetzt(a, dicke);
  const form = new THREE.Shape(a.map(([z, y]) => new THREE.Vector2(z, y)));
  for (let i = innen.length - 1; i >= 0; i--) form.lineTo(innen[i][0], innen[i][1]);
  const geo = new THREE.ExtrudeGeometry(form, { depth: breite, bevelEnabled: false });
  geo.rotateY(-Math.PI / 2); geo.translate(breite / 2, 0, 0); // Form-x → Welt-z, Ausziehrichtung → Welt-x
  const m = new THREE.Mesh(geo, material); m.position.x = x; return m;
}
/** Ausschnitt des Linienzugs zwischen z0 und z1 (für Türrahmen). */
function teilstueck(pts, z0, z1) {
  const [a, b] = z0 < z1 ? [z0, z1] : [z1, z0];
  return [[a, hoeheBei(pts, a)], ...pts.filter(([z]) => z > a + 1e-3 && z < b - 1e-3), [b, hoeheBei(pts, b)]];
}
function kasten(lx, ly, lz, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, lz), material); m.position.set(x, y, z); return m;
}
/** Bügelgriff (zwei Füße + Stange längs), liegt auf der Fläche bei (x, y, z). */
function griff(material, x, y, z, laenge = 0.18) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) g.add(kasten(0.02, 0.035, 0.025, material, s * (laenge / 2 - 0.012), 0.012, 0));
  g.add(kasten(laenge, 0.018, 0.028, material, 0, 0.036, 0));
  g.position.set(x, y, z); return g;
}

/** Profilstärken je Bauart (m): Endrahmen (längs × Dicke), Mittelsprosse, Fußprofil, Zahl der Dach-Längsfugen. */
const BAUART = {
  bogen: { rb: 0.05, rd: 0.055, mb: 0.032, md: 0.035, fuss: 0.065, fugen: [] },
  bogen_mit_seitenwand: { rb: 0.065, rd: 0.065, mb: 0.032, md: 0.038, fuss: 0.075, fugen: [1 / 3, 2 / 3] },
  flach_mit_seitenwand: { rb: 0.095, rd: 0.065, mb: 0, md: 0, fuss: 0.07, fugen: [0.25, 0.5, 0.75] },
};

/**
 * Baut die Überdachung (liegt auf dem Boden, Becken in der Mitte).
 * opts: { profilHex (immer anthrazit), schiene: 'links'|'rechts', oeffnung: 0..1, elemente }
 * Zusammengeschoben stehen alle Module bündig übereinander (gleiche Länge, gleiche Endkante).
 */
export function baueUeberdachung(u, g, opts) {
  const group = new THREE.Group();
  const n = opts.elemente ?? (typeof u.elemente === 'number' ? u.elemente : 4);
  const einseitig = /nur auf einer Seite/.test(u.typ);
  const art = u.querschnitt ?? 'bogen';
  const bau = BAUART[art] ?? BAUART.bogen;
  const azure = art === 'bogen', flach = art === 'flach_mit_seitenwand';
  // Außenmaße; fehlen sie (Parade Low), wird der Rahmen wie bei den übrigen Modellen etwas größer als das Innenmaß gezeichnet
  const W = g.Ba ?? g.B + 0.4, Lc = g.La ?? g.L + 0.08, hMax = g.h;

  const profil = new THREE.MeshStandardMaterial({ color: opts.profilHex, roughness: 0.42, metalness: 0.4 });
  const glas = new THREE.MeshPhysicalMaterial({ color: 0xd8eef8, transparent: true, opacity: 0.2, roughness: 0.03, metalness: 0, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.8 });
  const dunkel = new THREE.MeshStandardMaterial({ color: 0x1d2023, roughness: 0.7 });
  const alu = new THREE.MeshStandardMaterial({ color: 0xc2c7cb, roughness: 0.32, metalness: 0.75 });
  const fuge = new THREE.MeshStandardMaterial({ color: 0x848b91, roughness: 0.45, metalness: 0.6 }); // Dachfugen: dezent grau

  const ueberlapp = 0.09;
  const elLen = Lc / n + ueberlapp;                               // alle Module gleich lang → zusammengeschoben bündig
  const ext = Math.max(g.schiene - g.L, 0.5);                     // Schienenverlängerung am Ende (x+)
  const xZu = (i) => -Lc / 2 + elLen / 2 + (i * (Lc - elLen)) / Math.max(n - 1, 1);
  const xAuf = Lc / 2 + ext - elLen / 2;                          // gemeinsame Parkposition: Endkanten fluchten
  const t = THREE.MathUtils.clamp(opts.oeffnung ?? 0, 0, 1);
  const spur = 0.05;                                              // Versatz der Module (= eine Laufrinne)
  const tuerSeite = einseitig ? (opts.schiene === 'rechts' ? -1 : 1) : 1; // Parade: Eingang gegenüber der Schiene

  for (let i = 0; i < n; i++) {
    // Teleskop: jedes Modul etwas schmaler und niedriger als das vorige, damit es darunter passt
    const Wi = W - i * 2 * spur, hi = hMax - i * (flach ? 0.03 : 0.045);
    const { pts, hw } = querschnitt(art, Wi, hi);
    const innen = versetzt(pts, 0.012);
    const el = new THREE.Group();
    el.add(scheibe(innen, elLen - 0.02, glas));
    for (const sx of [-1, 1]) el.add(rahmen(pts, sx * (elLen / 2 - bau.rb / 2), bau.rb, bau.rd, profil)); // Endrahmen
    if (bau.mb) el.add(rahmen(pts, 0, bau.mb, bau.md, profil));                                          // Mittelsprosse
    for (const sz of [-1, 1]) {
      el.add(kasten(elLen, bau.fuss, 0.05, profil, 0, FUSS + bau.fuss / 2 - 0.012, sz * (Wi / 2 - 0.025))); // Fußprofil
      if (hw && !flach) el.add(kasten(elLen, 0.035, 0.04, profil, 0, hw - 0.012, sz * (Wi / 2 - 0.02)));    // Traufprofil (Parade High)
    }
    for (const f of bau.fugen) { // Längsfugen der Dachplatten (silbrig)
      const z = (f - 0.5) * Wi;
      el.add(kasten(elLen - 2 * bau.rb, 0.01, flach ? 0.03 : 0.022, fuge, 0, hoeheBei(pts, z) + 0.003, z));
    }

    // Seitliche Schiebetür im größten Element (rechts oder links)
    if (i === 0 && !flach) {
      const s = tuerSeite, x0 = -elLen / 2 + bau.rb, x1 = -bau.mb / 2, tb = x1 - x0, xm = (x0 + x1) / 2;
      if (azure) { // Azure: unterer Teil der Bogenseite bis zum Türholm, läuft längs
        const zAussen = s * (Wi / 2 - 0.03), zOben = s * (Wi / 2 - 0.3 * Wi);
        const bogenStueck = teilstueck(pts, zAussen, zOben);
        for (const x of [x0 + 0.015, x1 - 0.015]) el.add(rahmen(bogenStueck, x, 0.03, 0.03, profil, 0.016));
        el.add(kasten(tb, 0.032, 0.045, profil, xm, hoeheBei(pts, zOben) + 0.006, zOben)); // oberer Türholm
        const zg = s * (Wi / 2 - 0.11 * Wi);
        const gr = griff(dunkel, x1 - 0.14, hoeheBei(pts, zg) + 0.012, zg, 0.13);
        gr.rotation.x = Math.atan2(hoeheBei(pts, zg + 0.02) - hoeheBei(pts, zg - 0.02), 0.04) * -1;
        el.add(gr);
      } else { // Parade High: Schiebeflügel in der Seitenwand mit Griff unten und Schloss oben
        const zw = s * (Wi / 2 + 0.014), y0 = FUSS + bau.fuss, y1 = hw - 0.045, rb = 0.035;
        el.add(kasten(tb, rb, 0.025, profil, xm, y0 + rb / 2, zw), kasten(tb, rb, 0.025, profil, xm, y1 - rb / 2, zw));
        for (const x of [x0 + rb / 2, x1 - rb / 2]) el.add(kasten(rb, y1 - y0, 0.025, profil, x, (y0 + y1) / 2, zw));
        const bg = griff(dunkel, x1 - 0.17, y0 + 0.12, zw + s * 0.012, 0.16); bg.rotation.x = s * Math.PI / 2; el.add(bg);
        el.add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 14).rotateX(Math.PI / 2), dunkel).translateX(xm).translateY(y1 - rb / 2).translateZ(zw + s * 0.016));
      }
    }
    // Griff zum Schieben auf dem Endrahmen des ersten Moduls
    if (i === 0) {
      const zg = (einseitig ? -tuerSeite : tuerSeite) * Wi * (azure ? 0.38 : 0.3);
      el.add(griff(dunkel, -elLen / 2 + bau.rb / 2, hoeheBei(pts, zg) - 0.004, zg));
    }

    const stirn = (sx) => { // Stirnwand: verglast im Querschnitt, unteres Riegelprofil, Gummilippe und Pfosten
      const sh = new THREE.Shape(innen.map(([z, y]) => new THREE.Vector2(z, y))); sh.closePath();
      const f = new THREE.Mesh(new THREE.ShapeGeometry(sh).rotateY(-Math.PI / 2), glas); f.position.x = sx * (elLen / 2 - bau.rb / 2); el.add(f);
      const xs = sx * (elLen / 2 - bau.rb / 2);
      el.add(kasten(bau.rb, bau.fuss, Wi - 0.04, profil, xs, FUSS + bau.fuss / 2 - 0.012, 0));
      el.add(kasten(0.015, 0.035, Wi - 0.1, dunkel, sx * (elLen / 2 - 0.004), FUSS - 0.012, 0));
      const pfosten = azure ? (W > 3.9 ? 3 : 2) : (W > 3.6 ? 2 : 1);
      for (let k = 1; k <= pfosten; k++) {
        const z = (k / (pfosten + 1) - 0.5) * Wi, hz = hoeheBei(pts, z) - bau.rd * 0.6;
        el.add(kasten(bau.rb * 0.7, hz - FUSS, flach ? 0.03 : 0.04, profil, xs, (hz + FUSS) / 2, z));
      }
    };
    if (i === 0) stirn(-1);
    if (i === n - 1) stirn(1);
    el.position.x = THREE.MathUtils.lerp(xZu(i), xAuf, t);
    group.add(el);
  }

  // Laufschienen aus Aluminium mit einer Rinne je Modul (14 mm, begehbar); bei Parade nur auf einer Seite
  const schienenLaenge = Lc + ext, cx = -Lc / 2 + schienenLaenge / 2;
  const breite = n * spur + 0.06;
  const seiten = einseitig ? [opts.schiene === 'rechts' ? 1 : -1] : [-1, 1];
  for (const sz of seiten) {
    const sch = new THREE.Group();
    sch.add(kasten(schienenLaenge, 0.016, breite, alu, 0, 0.008, 0));
    for (let k = 0; k < n; k++) { // Laufrinnen von außen nach innen, je mit zwei hellen Stegen
      const z = sz * (breite / 2 - 0.04 - k * spur);
      sch.add(kasten(schienenLaenge, 0.004, 0.02, dunkel, 0, 0.017, z));
      for (const d of [-0.014, 0.014]) sch.add(kasten(schienenLaenge, 0.012, 0.006, alu, 0, 0.019, z + d));
    }
    for (const ex of [-schienenLaenge / 2, schienenLaenge / 2]) sch.add(kasten(0.02, 0.03, breite, dunkel, ex, 0.015, 0));
    sch.position.set(cx, 0.012, sz * (W / 2 + 0.015 - breite / 2));
    group.add(sch);
  }
  group.traverse((o) => { if (o.isMesh && o.material === profil) o.castShadow = true; });
  return group;
}
