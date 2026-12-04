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
 *  bogen                 Azure Flat Compact: Kreisbogen direkt ab der Schiene
 *  bogen_mit_seitenwand  Parade High: senkrechte Glas-Seitenwände (gut halbe Höhe), darüber ein sehr flacher Bogen
 *  flach_mit_seitenwand  Parade Low: senkrechte Seitenwände, Dach praktisch eben (nur ca. 4 cm Wölbung)
 * Rückgabe { pts, hw }: hw = Höhe der Seitenwand (Traufe), 0 beim reinen Bogen.
 */
// Seitenwand als Anteil der Höhe (Parade High, nach Datenblatt-Foto) bzw. feste Dachwölbung in m (Parade Low, Wunsch 2026-12-04: flacher)
const SEITENWAND = { bogen_mit_seitenwand: { anteil: 0.58 }, flach_mit_seitenwand: { stich_m: 0.04 } };
function querschnitt(art, W, h) {
  const pts = [], bogen = (z0, z1, y0, stich, n = 20) => {
    for (let i = 0; i <= n; i++) { const t = i / n, z = z0 + (z1 - z0) * t; pts.push([z, y0 + stich * (1 - (2 * t - 1) ** 2)]); }
  };
  const sw = SEITENWAND[art];
  if (sw) { const hw = sw.stich_m ? h - sw.stich_m : h * sw.anteil; pts.push([-W / 2, 0]); bogen(-W / 2, W / 2, hw, h - hw); pts.push([W / 2, 0]); return { pts, hw }; }
  bogen(-W / 2, W / 2, 0, h, 28);
  return { pts, hw: 0 };
}
/** Höhe des Querschnitts an der Stelle z (für Pfosten und Längsstöße). */
function hoeheBei(pts, z) {
  for (let k = 0; k < pts.length - 1; k++) {
    const [z0, y0] = pts[k], [z1, y1] = pts[k + 1];
    if (z1 !== z0 && (z0 - z) * (z1 - z) <= 0) return y0 + ((z - z0) / (z1 - z0)) * (y1 - y0); // senkrechte Wandstücke überspringen
  }
  return 0;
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

/** Kantiges Rechteckprofil entlang eines Linienzugs (bei x), Querschnitt b × d. */
function profilZug(pts, x, b, d, material) {
  const g = new THREE.Group();
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, y0] = pts[i], [z1, y1] = pts[i + 1], l = Math.hypot(z1 - z0, y1 - y0);
    if (l < 1e-4) continue;
    const st = new THREE.Mesh(new THREE.BoxGeometry(b, l + d * 0.5, d), material);
    st.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2); st.rotation.x = Math.atan2(z1 - z0, y1 - y0);
    g.add(st);
  }
  return g;
}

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
  const mitTuer = u.id.startsWith('azure');
  const W = g.B, Lc = g.L, hMax = g.h;

  const profil = new THREE.MeshStandardMaterial({ color: opts.profilHex, roughness: 0.45, metalness: 0.35 });
  const glas = new THREE.MeshPhysicalMaterial({ color: 0xd8eef8, transparent: true, opacity: 0.22, roughness: 0.04, metalness: 0, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });
  const dunkel = new THREE.MeshStandardMaterial({ color: 0x1d2023, roughness: 0.7 });
  const alu = new THREE.MeshStandardMaterial({ color: 0xb4b9bd, roughness: 0.35, metalness: 0.7 });

  const ueberlapp = 0.08;
  const elLen = Lc / n + ueberlapp;                               // alle Module gleich lang → zusammengeschoben bündig
  const ext = Math.max(g.schiene - Lc, 0.5);                      // Schienenverlängerung am Ende (x+)
  const xZu = (i) => -Lc / 2 + elLen / 2 + (i * (Lc - elLen)) / Math.max(n - 1, 1);
  const xAuf = Lc / 2 + ext - elLen / 2;                          // gemeinsame Parkposition: Endkanten fluchten
  const t = THREE.MathUtils.clamp(opts.oeffnung ?? 0, 0, 1);
  const pb = 0.05, pd = 0.05;                                     // Profil 5 × 5 cm (kantig)

  const parade = art !== 'bogen';
  const flach = art === 'flach_mit_seitenwand';
  // Querprofile an den Modulenden: Parade Low hat breite, flache Profilbänder (Datenblatt-Foto)
  const qb = flach ? 0.07 : 0.05, qd = flach ? 0.085 : 0.06;
  for (let i = 0; i < n; i++) {
    // Teleskop: jedes Modul etwas schmaler und niedriger als das vorige, damit es darunter passt
    const Wi = W - i * 0.07, hi = hMax - i * (flach ? 0.03 : 0.045);
    const { pts, hw } = querschnitt(art, Wi, hi);
    const el = new THREE.Group();
    el.add(scheibe(pts, elLen - 0.02, glas));
    for (const sx of [-1, 1]) el.add(profilZug(pts, sx * (elLen / 2 - qb / 2), parade ? qb : pb, parade ? qd : pd, profil)); // Querprofile an beiden Enden
    for (const sz of [-1, 1]) { // Fußprofile längs (kantig) mit Laufrollen
      const fuss = new THREE.Mesh(new THREE.BoxGeometry(elLen, 0.06, 0.05), profil); fuss.position.set(0, 0.03 + 0.02, sz * (Wi / 2 - 0.025)); el.add(fuss);
      for (const sx of [-1, 1]) { const ro = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.03, 14).rotateX(Math.PI / 2), dunkel); ro.position.set(sx * (elLen / 2 - 0.1), 0.028, sz * (Wi / 2 - 0.025)); el.add(ro); }
      if (parade) { // Traufprofil oben auf der Seitenwand
        const tr = new THREE.Mesh(new THREE.BoxGeometry(elLen, 0.04, 0.045), profil); tr.position.set(0, hw, sz * (Wi / 2 - 0.02)); el.add(tr);
      }
    }
    if (parade) { // feine Längsstöße der Polycarbonat-Platten im Dach (helle Linien auf den Fotos)
      for (const f of [-1 / 3, 0, 1 / 3]) {
        const z = f * Wi, y = hoeheBei(pts, z);
        const st = new THREE.Mesh(new THREE.BoxGeometry(elLen - 2 * qb, 0.012, 0.022), alu); st.position.set(0, y + 0.006, z); el.add(st);
      }
      if (i === 0 && !flach) { // Parade High: Tür (Eingang) im ersten Modul, auf der Seite gegenüber der Schiene (Datenblatt)
        const sz = opts.schiene === 'rechts' ? -1 : 1, zW = sz * (Wi / 2 + 0.004);
        const tb = Math.min(0.8, elLen * 0.5), th = hw - 0.1, ty = 0.08 + th / 2, rb = 0.035;
        const tuer = new THREE.Group();
        for (const [dx, dy, lx, ly] of [[0, th / 2 - rb / 2, tb, rb], [0, -th / 2 + rb / 2, tb, rb], [-tb / 2 + rb / 2, 0, rb, th], [tb / 2 - rb / 2, 0, rb, th]]) {
          const rp = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, 0.03), profil); rp.position.set(dx, dy, 0); tuer.add(rp);
        }
        const griff = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.03), alu); griff.position.set(tb / 2 - 0.09, 0, sz * 0.025); tuer.add(griff);
        const schloss = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 12).rotateX(Math.PI / 2), dunkel); schloss.position.set(tb / 2 - 0.09, -0.11, sz * 0.02); tuer.add(schloss);
        for (const dy of [-th / 2 + 0.12, th / 2 - 0.12]) { const band = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.07, 0.035), dunkel); band.position.set(-tb / 2 - 0.005, dy, 0); tuer.add(band); } // Scharniere
        tuer.position.set(0, ty, zW); el.add(tuer);
      }
    }
    const stirn = (sx) => { // Stirnwand: Scheibe im Querschnitt; Azure mit Pfosten und Tür, Parade glatt verglast
      const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))); sh.closePath();
      const f = new THREE.Mesh(new THREE.ShapeGeometry(sh, 24).rotateY(Math.PI / 2), glas); f.position.x = sx * (elLen / 2 - 0.02); el.add(f);
      if (parade) { // Stirnwand mit umlaufendem Rahmen: unteres Abschlussprofil, Riegel auf Traufhöhe, kräftige Eckpfosten
        const xs = sx * (elLen / 2 - qb / 2);
        const ub = new THREE.Mesh(new THREE.BoxGeometry(qb, 0.06, Wi), profil); ub.position.set(xs, 0.05, 0); el.add(ub);
        if (!flach) { const riegel = new THREE.Mesh(new THREE.BoxGeometry(qb * 0.8, 0.035, Wi - 0.06), profil); riegel.position.set(xs, hw, 0); el.add(riegel); }
        for (const sz of [-1, 1]) { const ep = new THREE.Mesh(new THREE.BoxGeometry(qb + 0.01, hw, 0.06), profil); ep.position.set(xs, hw / 2, sz * (Wi / 2 - 0.03)); el.add(ep); }
        const kappe = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, Wi * 0.5), dunkel); kappe.position.set(sx * (elLen / 2 + 0.002), 0.05, 0); el.add(kappe); // Gummilippe unten
        return;
      }
      for (const pz of [-Wi / 6, Wi / 6]) {
        const hz = hoeheBei(pts, pz);
        const po = new THREE.Mesh(new THREE.BoxGeometry(0.04, hz, 0.04), profil); po.position.set(sx * (elLen / 2 - 0.02), hz / 2, pz); el.add(po);
      }
      if (mitTuer) { const gr = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.02), alu); gr.position.set(sx * (elLen / 2 - 0.005), 0.5 * hi, Wi / 6 - 0.08); el.add(gr); }
    };
    if (i === 0) stirn(-1);
    if (i === n - 1) stirn(1);
    el.position.x = THREE.MathUtils.lerp(xZu(i), xAuf, t);
    group.add(el);
  }

  // Laufschienen: breit (16 cm), mit Laufrinnen (Azure zwei, Parade eine je Modul), abgeschrägten Kanten und Endkappen; Verlängerung am Ende
  const schienenLaenge = Lc + ext, cx = -Lc / 2 + schienenLaenge / 2;
  const seiten = einseitig ? [opts.schiene === 'rechts' ? 1 : -1] : [-1, 1];
  for (const sz of seiten) {
    const z = sz * (W / 2 - 0.025), sch = new THREE.Group();
    const basis = new THREE.Mesh(new THREE.BoxGeometry(schienenLaenge, 0.018, 0.16), alu); basis.position.y = 0.009; sch.add(basis);
    const rinnen = einseitig ? Array.from({ length: n }, (_, k) => -0.05 + (0.1 * k) / Math.max(n - 1, 1)) : [-0.035, 0.035]; // Parade: eine Laufrinne je Modul
    for (const dz of rinnen) { const rinne = new THREE.Mesh(new THREE.BoxGeometry(schienenLaenge, 0.008, 0.02), dunkel); rinne.position.set(0, 0.019, dz); sch.add(rinne); }
    for (const dz of [-0.075, 0.075]) { const fase = new THREE.Mesh(new THREE.BoxGeometry(schienenLaenge, 0.006, 0.012), alu); fase.position.set(0, 0.004, dz + Math.sign(dz) * 0.008); fase.rotation.x = Math.sign(dz) * 0.5; sch.add(fase); }
    for (const ex of [-schienenLaenge / 2, schienenLaenge / 2]) { const kappe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.16), profil); kappe.position.set(ex, 0.015, 0); sch.add(kappe); }
    sch.position.set(cx, 0.02, z);
    group.add(sch);
  }
  group.traverse((o) => { if (o.isMesh && o.material === profil) o.castShadow = true; });
  return group;
}
