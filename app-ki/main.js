// poolmaris 3D-Pool-Konfigurator – KI-Version (zusätzlich: Garten aus einem Foto per Tiefenschätzung)
// Ursprünglich Phase 3 (alle Pools, Umrandung, Zubehör, Überdachung, Abdeckung)
// Läuft komplett lokal: lädt nur ../daten/poolmaris-konfiguration.json und lib/three*.js.
import * as THREE from 'three';
import { OrbitControls } from './lib/OrbitControls.js';
import { buildPool, masse, umrissPunkte, flaecheGeo, skimmerAnzahl, duesenOrte, duesenAnzahl, einstiegsBelegung, ledOrte, wandOrte, leiterRohre } from './pool.js';
import { baueKoerper } from './koerper.js';
import { baueUmgebungen } from './umgebung.js';
import { wasserNormal, kontaktSchatten, fotoLicht } from './materialien.js';
import { ShaderPass } from './lib/postprocessing/ShaderPass.js';
import { EffectComposer } from './lib/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/postprocessing/RenderPass.js';
import { GTAOPass } from './lib/postprocessing/GTAOPass.js';
import { SMAAPass } from './lib/postprocessing/SMAAPass.js';
import { OutputPass } from './lib/postprocessing/OutputPass.js';
import { tiefeSchaetzen } from './tiefe.js';
import { KI_STANDARD, kalibrieren, gelaendeBauen, poolAussparung, bodenAbstand, tiefeVerfeinern, hintergrundMaske, hintergrundAusFuellung, tiefeBei } from './gelaende.js';
import { lamaFuellen } from './fuellen.js';
import { exifLesen, bildwinkelAusF35, gpsZuMeter, istHeic } from './exif.js';
import { fotosVerknuepfen } from './verknuepfen.js';
import { raumModellDa, raumEinordnen, raumAbbrechen } from './raum.js';
// Raum-Modell vorhanden? (nicht auf GitHub Pages: Datei zu groß). Dann beim Start fragen: schnell oder genau rechnen.
// kiGenau: Gartenfotos mit Raum-Modell einordnen und Verdecktes mit KI ergänzen (Minuten) – sonst schnell (ca. 1 Minute).
let kiRaumDa = false, kiGenau = false;
const kiMitFuellen = () => kiGenau || !kiRaumDa; // ohne Raum-Modell (Web-Version) wie bisher immer mit KI-Füllen
raumModellDa().then((da) => {
  kiRaumDa = da;
  if (!da) return;
  const wahl = $('modus-wahl'); wahl.hidden = false;
  wahl.querySelectorAll('[data-modus]').forEach((k) => k.addEventListener('click', () => { kiGenau = k.dataset.modus === 'genau'; wahl.hidden = true; zeichnePanel(); }));
  wahl.querySelector('[data-modus="schnell"]').focus();
  wahl.addEventListener('keydown', (e) => { if (e.key === 'Escape') wahl.querySelector('[data-modus="schnell"]').click(); });
  $('modus-projekt').addEventListener('click', () => $('projekt-datei').click()); // Modus kommt dann aus dem Projekt
});
import { GARTEN_STANDARD, RICHTUNGEN, bilderHinzu, bildEntfernen, bildRichtung, gartenBilder, gartenUmgebung, gartenBoden, panoramaBauen } from './garten3d.js';
import { GroundedSkybox } from './lib/GroundedSkybox.js';
import { FOTO_STANDARD, fotoLaden, fotoBild, fotoRechteck, fotoKamera, fotoBoden, sonnenRichtung, fotoZusammensetzen } from './foto.js';
import { schnittPosition, schnittEbene, baueSchnittflaeche } from './schnitt.js';
import { baueUmrandung, steinMasse, baueWpc } from './umrandung.js';
import { baueUeberdachung, waehleGroesse } from './ueberdachung.js';
import { baueAbdeckung, saftyGroesse } from './abdeckung.js';
import { speichereDatei, dateiname, exportiereGLB, konfigAlsText, konfigLesen } from './export.js';
import { projektSchreiben, projektLesen, istProjekt, projektDateiname } from './projekt.js';
import { VERSION } from './version.js';
import { umrandungStatus, ueberdachungStatus, abdeckungStatus, ausfuehrungStatus, ledListe, skimmerStatus, skimmerListe } from './regeln.js';

const DATEN_URL = '../daten/poolmaris-konfiguration.json';
const $ = (id) => document.getElementById(id);
const komma = (z) => String(Math.round(z * 100) / 100).replace('.', ',');

// ---------- Renderer, Szene, Kamera ----------
const canvas = $('ansicht');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setClearColor(0x000000, 0); // transparent: im Foto-Modus liegt das Gartenfoto dahinter
renderer.shadowMap.enabled = true;
renderer.localClippingEnabled = true; // Schnittebene für den Querschnitt
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.7;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfdcf0);
scene.fog = new THREE.Fog(0xbfdcf0, 40, 120);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2500);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2 - 0.03; // nicht unter den Rasen schauen
controls.minDistance = 0.6; // nah heranzoomen (z. B. für den Schnitt)
controls.maxDistance = 45;
controls.target.set(0, -0.3, 0);

const hintergrund = new THREE.Scene(); // Himmel und Foto-Kuppel: eigene Ebene, ohne Umgebungsverdeckung
const welt = new THREE.Group(); // Pool + Zubehör; im Foto-Modus verschiebbar und drehbar
scene.add(welt);

const hemi = new THREE.HemisphereLight(0xdcecff, 0x6f8a4a, 1.0);
scene.add(hemi);
const sonne = new THREE.DirectionalLight(0xfff2dd, 2.6);
sonne.position.set(8, 14, 6);
sonne.castShadow = true;
sonne.shadow.camera.left = sonne.shadow.camera.bottom = -10;
sonne.shadow.camera.right = sonne.shadow.camera.top = 10;
sonne.shadow.camera.far = 45;
scene.add(sonne);
const umg = baueUmgebungen(renderer); // Himmel + Spiegelungskarten
hintergrund.add(umg.sky);
sonne.position.copy(umg.sonne).multiplyScalar(20); // Sonnenlicht passend zum Himmel
sonne.shadow.bias = -0.0004; sonne.shadow.normalBias = 0.03; sonne.shadow.radius = 4; // weiche Schattenkanten
scene.add(sonne.target);

// ---------- Rasen mit Loch für das Becken ----------
function rasenTextur() { // dichter Rasen mit Halmen, Flecken und leichter Farbstreuung
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#4f7f31'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 40; i++) { // große, weiche Farbflecken
    const x = Math.random() * N, y = Math.random() * N, r = 40 + Math.random() * 90;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `hsla(${80 + Math.random() * 25},45%,${26 + Math.random() * 14}%,0.35)`); gr.addColorStop(1, 'hsla(90,40%,30%,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 26000; i++) { // einzelne Halme
    const x = Math.random() * N, y = Math.random() * N, l = 3 + Math.random() * 6, w = (Math.random() - 0.5) * 3;
    g.strokeStyle = `hsl(${78 + Math.random() * 30} ${38 + Math.random() * 25}% ${22 + Math.random() * 26}%)`;
    g.lineWidth = 0.8 + Math.random() * 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y - l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const rasenMat = new THREE.MeshStandardMaterial({ map: rasenTextur(), roughness: 0.95 });
rasenMat.bumpMap = rasenMat.map; rasenMat.bumpScale = 1.2;
const untergrundMat = new THREE.MeshStandardMaterial({ color: 0x8a8d8f, roughness: 1 });
let boden = null; // Gruppe aus Rasen + Untergrund unter der Umrandung
function baueBoden(m, off) { // m.T = Beckentiefe
  if (boden) { welt.remove(boden); boden.traverse((o) => o.geometry && o.geometry.dispose()); }
  boden = new THREE.Group();
  if (zustand.umgebung === 'foto') { boden.add(fotoBoden(m, off, zustand.foto.schatten)); welt.add(boden); return; }
  if (kiAktiv()) { // KI-Garten: das Gelände aus dem Foto ist der Boden; zusätzlich eine unsichtbare Tiefen-Fläche,
    // die die Außenwände des Beckens auch außerhalb des Fotobereichs unter der Erde verdeckt (nach dem Gelände gezeichnet)
    const fb = fotoBoden(m, off, 0); fb.children[1].visible = false; fb.children[0].renderOrder = -0.5;
    boden.add(fb); welt.add(boden); return;
  }
  if (zustand.umgebung === 'garten3d' && gartenBilder().length) { boden.add(gartenBoden(m, off, zustand.garten)); welt.add(boden); return; }
  if (zustand.umgebung === 'frei') { // freies Modell: nur ein weicher Schatten auf neutralem Grund, kein Rasen
    const schatten = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.22 }));
    schatten.position.y = -m.T - 0.3; schatten.receiveShadow = true;
    boden.add(schatten); welt.add(boden);
    return;
  }
  const gross = 120;
  const aussen = [new THREE.Vector2(-gross, -gross), new THREE.Vector2(gross, -gross), new THREE.Vector2(gross, gross), new THREE.Vector2(-gross, gross)];
  const geo = new THREE.ShapeGeometry(flaecheGeo(aussen, [umrissPunkte(m, off)])).rotateX(-Math.PI / 2);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 2, p.getZ(i) / 2); // eine Textur-Kachel = 2 m
  const rasen = new THREE.Mesh(geo, rasenMat);
  rasen.position.y = -0.002; rasen.receiveShadow = true;
  const unter = new THREE.Mesh(new THREE.ShapeGeometry(flaecheGeo(umrissPunkte(m, off), [umrissPunkte(m, 0)])).rotateX(-Math.PI / 2), untergrundMat);
  unter.position.y = -0.01;
  boden.add(rasen, unter);
  welt.add(boden);
}

// ---------- Qualitätsstufen ----------
const QUALITAET = {
  niedrig: { pixel: 0.75, schatten: false, schattenGroesse: 512, env: false, anim: false, real: false, post: false },
  mittel: { pixel: 1, schatten: true, schattenGroesse: 1024, env: true, anim: false, real: false, post: false },
  hoch: { pixel: Math.min(window.devicePixelRatio || 1, 2), schatten: true, schattenGroesse: 2048, env: true, anim: false, real: true, post: true },
  ultra: { pixel: Math.min((window.devicePixelRatio || 1) * 1.5, 3), schatten: true, schattenGroesse: 4096, env: true, anim: true, real: true, post: true },
};
let qualitaet = 'hoch';

/** Himmel/Studio/Foto, Spiegelungen und Lichtstärke je nach Umgebung und Qualität. */
let gartenKuppel = null, gartenEnv = null;

// ---------- KI-Garten: Zustand außerhalb der Konfiguration (Fotos und Tiefe nur in der Projektdatei, siehe projekt.js) ----------
// Mehrere Fotos vom selben Standpunkt in verschiedene Richtungen ergeben zusammen ein Rundum-Gelände.
// Foto 1 ist das Hauptfoto (Startansicht); jedes weitere hat eine Blickrichtung (yaw, Grad, + = rechts).
const ki = { bilder: [], schluessel: '', env: null, tex: null, envSchluessel: '', gelaende: [], uniforms: null, messen: null };
// Ladevorgang-Nummer: Jedes neue Laden (Fotos, weitere Fotos, Projekt) zählt hoch. Ein älterer, noch laufender Vorgang
// erkennt daran, dass er überholt ist, und hört still auf – er ersetzt weder die neuen Fotos noch deren Meldung.
let kiLadeNr = 0;
const kiH = () => ki.bilder[0];
const kiAktiv = () => zustand.umgebung === 'ki' && !!kiH()?.tiefe;
const kiBildwinkel = (b) => b.exif?.f35 ? bildwinkelAusF35(b.exif.f35, b.bild.naturalWidth, b.bild.naturalHeight) : zustand.ki.bildwinkel;
// Kameralage aus dem Raum-Modell (Neigung, Kippung) gilt nur bei automatischem Horizont – von Hand gestellt hat Vorrang
const kiParam = (b) => ({ ...zustand.ki, bildwinkel: kiBildwinkel(b), kippung: b.kippung ?? 0,
  ...(b.raumKamera && zustand.ki.horizontAuto ? { neigungVorgabe: b.raumKamera.neigung, rollVorgabe: b.raumKamera.roll } : {}) });
function kiKalibrieren() { for (const b of ki.bilder) b.kalib = kalibrieren(b.tiefe, b.bild.naturalWidth / b.bild.naturalHeight, kiParam(b)); }

/** Rundum-Bild aus allen Fotos: Hintergrund jenseits des Geländes und Spiegelungskarte. */
function kiUmgebung() {
  const p = zustand.ki, h = kiH();
  const s = [ki.bilder.map((b) => b.url + '@' + b.yaw).join(','), kiBildwinkel(h).toFixed(1), h.kalib.horizont.toFixed(3)].join('|');
  if (ki.envSchluessel !== s) {
    ki.tex?.dispose(); ki.env?.dispose();
    const liste = ki.bilder.map((b) => ({ img: b.bild, richtung: ((b.yaw % 360) + 360) % 360, panorama: false }));
    const t = new THREE.CanvasTexture(panoramaBauen({ bildwinkel: kiBildwinkel(h), horizont: h.kalib.horizont, bodenFuellen: true }, liste));
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; // sonst Himmelsfarbe am Kuppelboden (Pol der Kugel)
    const pm = new THREE.PMREMGenerator(renderer);
    ki.tex = t; ki.env = pm.fromEquirectangular(t).texture; pm.dispose();
    ki.envSchluessel = s;
  }
  const kuppel = new GroundedSkybox(ki.tex, p.hoehe, p.ferne * 1.2, 96);
  kuppel.position.y = p.hoehe - 0.05; kuppel.material.toneMapped = false; kuppel.name = 'KI_Kuppel';
  kuppel.rotation.y = Math.PI; // Fotomitte nach vorn (Blickrichtung −z)
  return kuppel;
}

/** Gelände aller Fotos neu bauen, wenn sich Fotos oder Projektions-Einstellungen geändert haben.
 *  Standort und Blickrichtung der Fotos ändern nur die Lage der Gruppen (schnell, z. B. beim Ziehen im Lageplan). */
function kiGelaende(m, off) {
  const p = zustand.ki;
  const s = [ki.bilder.map((b) => b.url + '#' + (b.kippung ?? 0) + (b.raumKamera ? `#${b.raumKamera.neigung.toFixed(4)},${b.raumKamera.roll.toFixed(4)}` : '')).join(','), p.hoehe, p.bildwinkel, p.horizontAuto, p.horizont, p.tiefe, p.schatten, qualitaet].join('|');
  if (ki.schluessel !== s) {
    for (const g of ki.gelaende) { scene.remove(g.gruppe); g.gruppe.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); g.texturen.forEach((t) => t.dispose()); }
    ki.uniforms = null;
    ki.gelaende = ki.bilder.map((b, nr) => { // b.fuellBild: von der KI ergänzter Hintergrund (sobald berechnet)
      const g = gelaendeBauen(b.bild, b.tiefe, b.kalib, kiParam(b), p.schatten, qualitaet === 'niedrig' ? 180 : qualitaet === 'ultra' ? 460 : 320,
        { nr, uniforms: ki.uniforms ?? undefined, hintergrund: qualitaet !== 'niedrig', fuellBild: b.fuellBild, hgTiefe: b.hgTiefe });
      ki.uniforms = g.uniforms; scene.add(g.gruppe); return g;
    });
    ki.schluessel = s;
  }
  kiLageAnwenden();
  if (ki.uniforms) poolAussparung(ki.uniforms, welt, m, off);
}
/** Standort/Blickrichtung aller Fotos auf das Gelände und die Zuständigkeits-Uniforms übertragen. */
function kiLageAnwenden() {
  ki.gelaende.forEach((g, i) => {
    const b = ki.bilder[i]; if (!b) return;
    g.gruppe.visible = true;
    g.gruppe.position.set(b.pos.x, 0, b.pos.z);
    g.gruppe.rotation.y = THREE.MathUtils.degToRad(-b.yaw);
  });
  const u = ki.uniforms; if (!u) return;
  u.uKamAnzahl.value = ki.bilder.length; u.uKamHoehe.value = zustand.ki.hoehe;
  // Lücken mit echten Bildern der anderen Fotos füllen – nur wenn alle Fotos räumlich (Genau-Modus) eingeordnet sind;
  // bei grob gesetzten Fotos würden die Bildteile an falschen Stellen erscheinen. Niedrige Qualität: aus (Leistung).
  u.uLoch.value = kiGenau && qualitaet !== 'niedrig' && ki.bilder.length > 1
    && ki.bilder.slice(1).every((b) => b.abgleich?.art === 'raum' && kiEingeordnet(b)) ? 1 : 0;
  ki.bilder.forEach((b, i) => {
    const y = THREE.MathUtils.degToRad(b.yaw);
    u.uKams.value[i].set(b.pos.x, b.pos.z, Math.sin(y), -Math.cos(y));
    const k = kiFotoKamera(i); if (k) u.uKamVP.value[i].multiplyMatrices(k.projectionMatrix, k.matrixWorldInverse);
  });
  kiZeigeAnwenden();
}
/**
 * Welches Foto sichtbar ist: immer genau eines (ki.zeige.a). Beim Wechsel wird zum nächsten (b) fein gerastert
 * überblendet (m = Anteil von b). So werden nie Bruchstücke verschiedener Fotos zusammengewürfelt.
 */
function kiZeigeAnwenden() {
  const u = ki.uniforms; if (!u) return;
  const z = ki.zeige ?? (ki.zeige = { a: kiFotoIndex, b: kiFotoIndex, m: 0 });
  const n = Math.max(1, ki.bilder.length), a = Math.min(z.a, n - 1), b = Math.min(z.b, n - 1);
  u.uZeigeA.value = a; u.uZeigeB.value = b; u.uMisch.value = a === b ? 0 : z.m;
}
function kiZeige(a, b = a, m = 0) { ki.zeige = { a, b, m }; kiZeigeAnwenden(); kiAngleichWerte(); }

/**
 * Bildangleichung (nur KI-Garten): Pool, Umrandung, Überdachung usw. bekommen die Bildsprache des gezeigten Fotos –
 * Farbe des Lichts (Weißabgleich), angehobene Schwarzwerte (Dunst, Handy-Bildstil) und Farbsättigung. So wirkt das
 * 3D-Modell wie mitfotografiert statt eingeklebt. Die Fotos selbst bleiben unverändert.
 */
const KI_ANGLEICH = { uAnGain: { value: new THREE.Vector3(1, 1, 1) }, uAnLift: { value: 0 }, uAnSat: { value: 1 }, uAnStaerke: { value: 0 } };
function fotoBildstil(img) {
  const W = 128, H = Math.max(8, Math.round((W * img.naturalHeight) / img.naturalWidth));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, lin = (v) => (v / 255) ** 2.2, luma = [], hell = [];
  let sat = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], l = 0.2126 * r + 0.7152 * gg + 0.0722 * b, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    luma.push(l); sat += mx > 0 ? (mx - mn) / mx : 0;
    if (mx < 250 && mx - mn < 0.35 * mx) hell.push([l, r, gg, b]); // fast neutrale, nicht übersteuerte Stellen
  }
  luma.sort((a, b) => a - b); hell.sort((a, b) => b[0] - a[0]);
  // Lichtfarbe: Mittel der hellsten fast neutralen Stellen (Wände, Wolken, Platten), höchstens ±12 %
  const top = hell.slice(0, Math.max(10, Math.round(hell.length * 0.05)));
  const m = [1, 2, 3].map((k) => top.reduce((s, q) => s + lin(q[k]), 0) / Math.max(1, top.length));
  const ml = 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2] || 1;
  const gain = m.map((v) => THREE.MathUtils.clamp(v / ml, 0.88, 1.12));
  return { gain, lift: THREE.MathUtils.clamp(lin(luma[Math.round(luma.length * 0.01)]) * 0.7, 0, 0.04), sat: THREE.MathUtils.clamp((sat / (d.length / 4)) / 0.32, 0.85, 1.12) };
}
function kiAngleichWerte() {
  const u = KI_ANGLEICH, z = ki.zeige, aktiv = zustand.umgebung === 'ki' && ki.bilder.length;
  u.uAnStaerke.value = aktiv ? 1 : 0; if (!aktiv) return;
  const stil = (i) => { const b = ki.bilder[i]; return b ? (b.stil ?? (b.stil = fotoBildstil(b.bild))) : null; };
  const a = stil(z?.a ?? kiFotoIndex), b = stil(z?.b ?? kiFotoIndex) ?? a, t = z && z.a !== z.b ? z.m : 0; if (!a) return;
  u.uAnGain.value.set(...a.gain.map((v, k) => THREE.MathUtils.lerp(v, b.gain[k], t)));
  u.uAnLift.value = THREE.MathUtils.lerp(a.lift, b.lift, t); u.uAnSat.value = THREE.MathUtils.lerp(a.sat, b.sat, t);
}
/** Hängt die Angleichung an alle Materialien des 3D-Modells (einmal je Material; Wasser hat einen eigenen Shader). */
function kiAngleichAnwenden() {
  kiAngleichWerte();
  welt.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    for (const mt of [].concat(o.material)) {
      if (mt.isShaderMaterial || mt.userData.angleich) continue;
      const alt = mt.onBeforeCompile.bind(mt), altSchluessel = mt.customProgramCacheKey.bind(mt);
      mt.onBeforeCompile = (sh, r) => {
        alt(sh, r); Object.assign(sh.uniforms, KI_ANGLEICH);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uAnGain; uniform float uAnLift; uniform float uAnSat; uniform float uAnStaerke;')
          .replace('#include <opaque_fragment>', `{ vec3 c = outgoingLight * uAnGain; float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
            c = mix(vec3(l), c, uAnSat); c = c * (1.0 - uAnLift) + uAnLift; outgoingLight = mix(outgoingLight, c, uAnStaerke); }
            #include <opaque_fragment>`);
      };
      mt.customProgramCacheKey = () => altSchluessel() + '|angleich1';
      mt.userData.angleich = true; mt.needsUpdate = true;
    }
  });
}
/** Kamera eines Fotos (Standort, Blickrichtung, Bildwinkel, Kippung) – für die Auswahl im freien Umschauen. */
const kiKameras = [];
function kiFotoKamera(i) {
  const b = ki.bilder[i]; if (!b?.kalib) return null;
  const z = kiAnsichtZiel(i), k = kiKameras[i] ?? (kiKameras[i] = new THREE.PerspectiveCamera());
  k.fov = z.fov; k.aspect = b.bild.naturalWidth / b.bild.naturalHeight; k.near = 0.1; k.far = 500;
  k.position.copy(z.pos); k.lookAt(z.ziel); k.rotateZ(-(b.kalib.roll ?? 0)); k.updateMatrixWorld(); k.updateProjectionMatrix();
  return k;
}
/** Freies Umschauen: das Foto wählen, dessen Standort und Blickrichtung am besten zur Kamera passen; weich wechseln. */
let kiWechsel = null;
function kiFreiAuswahl(jetzt) {
  const frei = zustand.umgebung === 'ki' && zustand.ki.freiUmschauen && ki.bilder.length > 1;
  if (ki.uniforms) { // Präsentation: Fotoansicht bildgenau; freies Umschauen: Boden glätten, Lücken mit 2. Foto füllen
    ki.uniforms.uFrei.value = frei ? 1 : 0; ki.uniforms.uBoden.value = frei ? 1 : 0; if (!frei) ki.uniforms.uFuell.value = -1;
  }
  if (zustand.umgebung !== 'ki' || !zustand.ki.freiUmschauen || kiFahrt || ki.bilder.length < 2 || !ki.uniforms) return false;
  if (kiWechsel) {
    const t = Math.min(1, (jetzt - kiWechsel.start) / 350);
    kiZeige(kiWechsel.von, kiWechsel.nach, t);
    if (t >= 1) { kiZeige(kiWechsel.nach); kiFotoIndex = kiWechsel.nach; kiWechsel = null; kiVorschauLeiste(); verschiebeKnopf(); if (nurBildModus) zeichnePanel(); }
    return true;
  }
  // Wie viel des aktuellen Bildes zeigt jedes Foto? Strahlen durch ein Raster des Bildes werden mit dem Boden (bzw.
  // in 30 m Entfernung) geschnitten und in jedes Foto projiziert. Dazu zählt, wie ähnlich die Blickrichtung ist.
  const blick = new THREE.Vector3(); camera.getWorldDirection(blick);
  const P = new THREE.Vector3(), R = new THREE.Vector3(), punkte = [];
  for (let iy = 0; iy < 6; iy++) for (let ix = 0; ix < 9; ix++) {
    R.set((ix / 8) * 1.8 - 0.9, (iy / 5) * 1.8 - 0.9, 0.5).unproject(camera).sub(camera.position).normalize();
    const t = R.y < -0.02 ? Math.min(-camera.position.y / R.y, 30) : 30;
    punkte.push(P.copy(camera.position).addScaledVector(R, t).clone());
  }
  let best = kiFotoIndex, bs = -Infinity; const wert = ki.bilder.map(() => -Infinity);
  if (ki.wahlAlt) ki.bilder.forEach((b, i) => { // Test: alte Auswahl nur nach Blickrichtung und Abstand
    const y = THREE.MathUtils.degToRad(b.yaw), s = blick.x * Math.sin(y) - blick.z * Math.cos(y) - 0.06 * Math.hypot(camera.position.x - b.pos.x, camera.position.z - b.pos.z);
    if (s > bs + (i === kiFotoIndex ? 0 : 0.05)) { bs = s; best = i; } });
  else ki.bilder.forEach((b, i) => {
    const k = kiFotoKamera(i); if (!k) return;
    let drin = 0;
    for (const q of punkte) { const v = q.clone().project(k); if (v.z < 1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98) drin++; }
    const kb = new THREE.Vector3(); k.getWorldDirection(kb);
    const s = drin / punkte.length + 0.35 * blick.dot(kb) - 0.02 * Math.hypot(camera.position.x - b.pos.x, camera.position.z - b.pos.z);
    wert[i] = s;
    if (s > bs + (i === kiFotoIndex ? 0 : 0.06)) { bs = s; best = i; } // kleiner Vorteil fürs aktuelle Foto: kein Flackern
  });
  let zweit = -1; wert.forEach((s, i) => { if (i !== best && s > -Infinity && (zweit < 0 || s > wert[zweit])) zweit = i; });
  // zweitbestes Foto füllt im freien Umschauen die Bereiche außerhalb des Bildes von Foto A
  ki.fuellFoto = zweit; if (ki.uniforms) ki.uniforms.uFuell.value = zweit;
  if (best !== ki.zeige?.a) { kiWechsel = { von: ki.zeige?.a ?? kiFotoIndex, nach: best, start: jetzt }; return true; }
  return false;
}
/** Von Hand gesetzt oder vom Raum-Modell eingeordnet: automatische Läufe überschreiben diese Fotos nicht. */
const kiEingeordnet = (b) => b.quelle === 'hand' || b.quelle === 'ausgerichtet' || (b.quelle === 'raum' && b.abgleich?.sicher && b.abgleich.standort !== false);
/**
 * Lage der Fotos aus GPS und Kompass (iPhone): Hauptfoto im Ursprung, Blick nach −z; die anderen relativ dazu.
 * Ein GPS-Abstand innerhalb der Messungenauigkeit (Handy meist 5–15 m) ist keine echte Information: dann gilt
 * „gleicher Standort“. nurOffene: schon eingeordnete Fotos (Hand, Raum-Modell) bleiben unverändert.
 */
function kiLageAusFotodaten(nurOffene = false) {
  const h = kiH(); if (!h) return false;
  const mitGps = ki.bilder.every((b) => b.exif?.lat !== undefined && b.exif?.richtung !== undefined);
  if (!mitGps) return false;
  const h0 = h.exif.richtung;
  for (const b of ki.bilder) {
    if (nurOffene && b !== h && kiEingeordnet(b)) continue;
    const d = gpsZuMeter(b.exif.lat, b.exif.lon, h.exif.lat, h.exif.lon); // x = Ost, z = −Nord
    const fehler = Math.max(b.exif.genauigkeit ?? 5, h.exif.genauigkeit ?? 5);
    const r = Math.hypot(d.x, d.z) > fehler ? Math.hypot(d.x, d.z) : 0, peil = Math.atan2(d.x, -d.z) - THREE.MathUtils.degToRad(h0);
    b.pos = { x: r * Math.sin(peil), z: -r * Math.cos(peil) };
    b.yaw = ((b.exif.richtung - h0 + 540) % 360) - 180;
    b.quelle = 'gps';
  }
  return true;
}
/**
 * Fotos automatisch miteinander verknüpfen: Die Grundrisse aus der Tiefe (Hecken, Wände, Bäume von oben) werden
 * aufeinandergelegt, ausgehend von GPS und Kompass. Übernommen wird nur, was eindeutig passt; sonst bleibt die Lage.
 * Rückgabe: Anzahl der automatisch angelegten Fotos.
 */
async function kiVerknuepfen(melden = true, alle = false) {
  // Läuft schon eine Rechnung (z. B. Fotos während des Einordnens neu geladen): erst abwarten, dann mit den aktuellen Fotos
  while (ki.verknuepfung) await ki.verknuepfung.catch(() => {});
  if (ki.bilder.length < 2) return 0;
  const lauf = kiVerknuepfenLauf(melden, alle); ki.verknuepfung = lauf;
  try { return await lauf; } finally { if (ki.verknuepfung === lauf) ki.verknuepfung = null; }
}
/** Wurden die Fotos geändert (neu geladen, hinzugefügt, entfernt), seit die Rechnung mit „vorher“ begann? */
const kiFotosGeaendert = (vorher) => vorher.length !== ki.bilder.length || vorher.some((b, i) => ki.bilder[i] !== b);
async function kiVerknuepfenLauf(melden, alle) {
  const vorher = ki.bilder.slice(); ki.raumRichtung = 0;
  try {
    if (ki.bilder.some((b) => !b.kalib)) kiKalibrieren();
    if (kiGenau && await raumModellDa()) {
      try { return await kiRaumEinordnen(melden, alle); }
      catch (err) { // z. B. zu wenig Arbeitsspeicher: dann wenigstens die schnelle Verknüpfung
        if (kiFotosGeaendert(vorher)) return 0; // absichtlich abgebrochen: Fotos wurden geändert
        console.error(err);
        zeigeMeldung('Das räumliche Einordnen ist fehlgeschlagen (' + (err.message || err) + ') – die Fotos werden stattdessen schnell verknüpft …');
      }
    }
    const { ergebnis } = await fotosVerknuepfen(ki.bilder, kiParam, (f) => zeigeMeldung(`Die Fotos werden miteinander verknüpft (lokal) … ${Math.round(f * 100)} %`));
    if (kiFotosGeaendert(vorher)) return 0; // Fotos inzwischen geändert: Ergebnis gehört zu den alten Fotos
    let n = 0;
    ergebnis.forEach((e, i) => {
      const b = ki.bilder[i]; if (i === 0) return;
      b.abgleich = { sicher: e.sicher, guete: e.guete };
      if (e.sicher) { b.yaw = e.yaw; b.pos = { ...e.pos }; b.quelle = 'auto'; n++; }
    });
    ki.envSchluessel = ''; neuBauen(); kiFotoansicht(kiFotoIndex);
    if (melden) zeigeMeldung(n ? `${n} von ${ki.bilder.length - 1} weiteren Fotos automatisch angelegt. Bitte im Lageplan prüfen – diese Verknüpfung aus Grundrissen liegt oft daneben.`
      : 'Keine eindeutige Übereinstimmung zwischen den Fotos gefunden – die Lage bleibt wie bisher (GPS/Lageplan).');
    return n;
  } catch (err) { console.error(err); zeigeMeldung('Das Verknüpfen der Fotos ist fehlgeschlagen: ' + (err.message || err)); return 0; }
}
/**
 * Fotos mit dem Raum-Modell (Depth Anything 3, lokal) einordnen: Blickrichtung und Standort aus dem Bildinhalt.
 * alle = false: nur Fotos, die noch nicht eingeordnet sind (von Hand gesetzte bleiben); alle = true: alle neu.
 * Ist das Ergebnis unsicher (Kontrolle weicht ab), bleibt die bisherige Lage – deutlich als „unsicher“ markiert.
 * Richtung und Standort werden getrennt geprüft: Passt nur der Standort nicht (Kamerahöhen im Modell zu verschieden),
 * werden Blickrichtung und Kameraneigung übernommen; der Standort des Modells dient nur als Startwert und wird deutlich
 * als „bitte prüfen“ markiert (er ist trotzdem besser als die bisherige Lage, die ohne GPS einfach 0/0 wäre).
 * Rückgabe: Anzahl der sicher eingeordneten Fotos.
 */
async function kiRaumEinordnen(melden, alle) {
  const h = kiH(), p0 = kiParam(h);
  const neue = ki.bilder.map((b, i) => i).filter((i) => i > 0 && (alle || !kiEingeordnet(ki.bilder[i])));
  if (!neue.length) return 0;
  const vorher = ki.bilder.slice();
  const { lagen, kamera0, dauer } = await raumEinordnen(ki.bilder, neue, zustand.ki.hoehe, (u, v) => tiefeBei(h.tiefe, h.kalib, p0, u, v),
    (f, text) => zeigeMeldung(`Die Fotos werden räumlich eingeordnet (KI „Depth Anything 3“, lokal) … ${Math.round(f * 100)} % · ${text}`));
  if (kiFotosGeaendert(vorher)) return 0; // Fotos während der Rechnung geändert: Ergebnis nicht auf die neuen Fotos legen
  const bogen = (g) => THREE.MathUtils.degToRad(g);
  let n = 0;
  for (const [i, e] of lagen) {
    const b = ki.bilder[i];
    b.abgleich = { art: 'raum', sicher: e.sicher, pruef: e.pruef, standort: e.standortSicher, spanne: e.spanne };
    if (!e.sicher) continue;
    b.yaw = e.yaw; b.raumKamera = { neigung: bogen(e.neigung), roll: bogen(e.roll) };   // Richtung + Neigung aus dem Modell
    // Standort: sicher → aus dem Modell. Unsicher → Startwert aus dem Modell, außer das Foto hat GPS (gemessen, 2–5 m genau)
    if (e.standortSicher || b.quelle !== 'gps') { b.pos = { ...e.pos }; b.quelle = 'raum'; }
    if (e.standortSicher) n++;
    ki.raumRichtung++;                                                                   // Richtung eingeordnet (auch ohne sicheren Standort)
  }
  if (kamera0 && [...lagen.values()].some((e) => e.sicher)) ki.bilder[0].raumKamera = { neigung: bogen(kamera0.neigung), roll: bogen(kamera0.roll) };
  ki.envSchluessel = ''; neuBauen(); kiFotoansicht(kiFotoIndex); zeichnePanel();
  const unsicher = [...lagen].filter(([, e]) => !e.sicher).map(([i]) => i + 1);
  const ohneStandort = [...lagen].filter(([i, e]) => e.sicher && !e.standortSicher && ki.bilder[i].quelle !== 'gps').map(([i]) => i + 1);
  if (melden) zeigeMeldung(`${n} von ${neue.length} Foto(s) räumlich eingeordnet (${Math.round(dauer)} s).`
    + (unsicher.length ? ` Unsicher: Foto ${unsicher.join(', ')} – bitte im Lageplan einstellen.` : '')
    + (ohneStandort.length ? ` Foto ${ohneStandort.join(', ')}: Richtung übernommen, Standort unsicher – bitte im Lageplan prüfen.` : '')
    + (unsicher.length || ohneStandort.length ? '' : ' Im Lageplan bei Bedarf nachschieben.'));
  return n;
}
/**
 * Verdeckte Bereiche aller Fotos mit der KI „LaMa“ ergänzen (einmal je Foto, lokal). Danach wird das Gelände mit
 * den ergänzten Hintergrundbildern neu gebaut. Rückgabe: true, wenn etwas ergänzt wurde.
 */
async function kiVerdecktesFuellen() {
  // Läuft das Füllen schon (z. B. Fotos währenddessen neu geladen): abwarten, dann die noch offenen Fotos füllen
  while (ki.fuellen) await ki.fuellen.catch(() => {});
  const lauf = kiFuellenLauf(); ki.fuellen = lauf;
  try { return await lauf; } finally { if (ki.fuellen === lauf) ki.fuellen = null; }
}
async function kiFuellenLauf() {
  let neu = 0;
  try {
    for (const b of ki.bilder.filter((x) => !x.fuellBild)) {
      if (!ki.bilder.includes(b)) continue; // inzwischen entfernt oder neu geladen: nicht mehr rechnen
      const nr = ki.bilder.indexOf(b) + 1, { bild, maske } = hintergrundMaske(b.bild, b.tiefe);
      const fuell = await lamaFuellen(bild, maske, (t) => zeigeMeldung(`Foto ${nr}: ${t}`));
      // Tiefe des ergänzten Bildes: gibt dem Hintergrund hinter Büschen und Ecken eine echte Form (freies Umschauen)
      if (fuell !== bild) {
        zeigeMeldung(`Foto ${nr}: Form der ergänzten Bereiche wird berechnet …`);
        const tf = await tiefeSchaetzen(fuell, () => {});
        b.hgTiefe = hintergrundAusFuellung(b.tiefe, tf, maske, bild.width, bild.height);
      }
      b.fuellBild = fuell;
      neu++;
    }
  } catch (err) { console.error(err); zeigeMeldung('Die KI zum Ergänzen verdeckter Bereiche konnte nicht rechnen – es bleibt die einfache Füllung. ' + (err.message || err)); return false; }
  if (neu && zustand.umgebung === 'ki') { ki.schluessel = ''; neuBauen(); }
  return neu > 0;
}
const kiGelaendeMeshes = () => ki.gelaende.flatMap((g) => g.gruppe.children.filter((o) => o.name === 'KI_Gelaende'));

/** Horizontlinie über dem Bild anzeigen (hilft beim Einstellen von Hand). */
function kiHorizontLinie() {
  const l = $('horizont-linie'), h = kiH();
  const zeigen = zustand.umgebung === 'ki' && h?.kalib && (!zustand.ki.horizontAuto || !h.kalib.sicher) && kiInFotoansicht() && kiFotoIndex === 0;
  l.hidden = !zeigen;
  if (!zeigen) return;
  const r = canvas.getBoundingClientRect(), pr = canvas.parentElement.getBoundingClientRect();
  Object.assign(l.style, { left: (r.left - pr.left) + 'px', width: r.width + 'px', top: (r.top - pr.top + h.kalib.horizont * r.height) + 'px' });
}
let kiFotoblick = false, kiFotoIndex = 0; // Kamera steht auf dem Fotostandpunkt (bis der Nutzer selbst dreht)
controls.addEventListener('start', () => { kiFotoblick = false; kiHorizontLinie(); });
function kiInFotoansicht() { return kiFotoblick; }
/** Ziel der Kamera für die Ansicht von Foto i (Standort, Blickpunkt, Bildwinkel). */
function kiAnsichtZiel(i) {
  const b = ki.bilder[i], p = zustand.ki, k = b.kalib, yaw = THREE.MathUtils.degToRad(b.yaw);
  const dist = k.neigung < -0.03 ? Math.min(p.hoehe / Math.tan(-k.neigung), 40) : 25;
  const zielY = k.neigung < -0.05 ? Math.max(0, p.hoehe - dist * Math.tan(-k.neigung)) : 0; // Entfernung begrenzt: Ziel über dem Boden
  return { pos: new THREE.Vector3(b.pos.x, p.hoehe, b.pos.z), ziel: new THREE.Vector3(b.pos.x + Math.sin(yaw) * dist, zielY, b.pos.z - Math.cos(yaw) * dist), fov: THREE.MathUtils.radToDeg(2 * Math.atan(k.tanY)) };
}
/** Präsentation: nur so weit umschauen, wie es sauber aussieht (um den Fotostandpunkt herum). Profi-Modus: frei. */
function kiGrenzen() {
  const frei = zustand.umgebung !== 'ki' || zustand.ki.freiUmschauen || !ki.bilder[kiFotoIndex]?.kalib;
  controls.enablePan = frei;
  if (frei) { controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity; controls.minDistance = 0.6; controls.maxDistance = 45; controls.minPolarAngle = zustand.umgebung === 'ki' ? 0.35 : 0; controls.maxPolarAngle = Math.PI / 2 - 0.03; return; }
  const { pos, ziel } = kiAnsichtZiel(kiFotoIndex), d = pos.clone().sub(ziel);
  const az = Math.atan2(d.x, d.z), pol = Math.acos(d.y / d.length()), l = d.length();
  // Die Kamera darf sich nur wenig vom Fotostandpunkt entfernen (ca. 1 m seitlich, 0,6 m hoch/runter, 2,5 m vor,
  // 0,5 m zurück) – weiter weg zeigt ein Foto zwangsläufig Verzerrungen. Gedreht wird um einen fernen Blickpunkt,
  // deshalb sind die Winkel klein, obwohl sich die Ansicht deutlich bewegt.
  const seitlich = Math.min(0.35, 1.0 / l), hoch = Math.min(0.25, 0.6 / l);
  controls.minAzimuthAngle = az - seitlich; controls.maxAzimuthAngle = az + seitlich;
  controls.minPolarAngle = Math.max(0.2, pol - hoch); controls.maxPolarAngle = Math.min(Math.PI / 2 - 0.05, pol + hoch);
  controls.minDistance = Math.max(l * 0.55, l - 2.5); controls.maxDistance = l + 0.5;
}
let kiFahrt = null; // laufende Kamerafahrt zwischen zwei Fotoansichten
/** Kamera auf den Standpunkt von Foto i setzen (Ansicht = Foto); mit weicher Fahrt, wenn sofort = false. */
function kiFotoansicht(i = kiFotoIndex, sofort = true) {
  const b = ki.bilder[i]; if (!b?.kalib) return;
  const vorher = ki.zeige?.a ?? kiFotoIndex;
  kiFotoIndex = i; kiWechsel = null;
  const z = kiAnsichtZiel(i);
  if (!sofort) {
    kiFahrt = { start: performance.now(), dauer: 900, von: { pos: camera.position.clone(), ziel: controls.target.clone(), fov: camera.fov }, nach: z, i, vonFoto: vorher };
    controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity; controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI; controls.minDistance = 0; controls.maxDistance = Infinity;
    rendern(); return;
  }
  kiZeige(i);
  camera.fov = z.fov; camera.position.copy(z.pos); controls.target.copy(z.ziel); camera.lookAt(controls.target);
  kiGrenzen(); controls.update(); kiRollAnwenden(); camera.updateProjectionMatrix(); kiFotoblick = true; groesseAnpassen(); rendern(); kiHorizontLinie(); kiVorschauLeiste(); verschiebeKnopf();
  if ($('optionen').childElementCount) zeichnePanel(); // Hinweistext passt zur aktuellen Ansicht
}
/** Kamerafahrt fortschreiben (aus der Bildschleife). */
function kiFahrtSchritt(jetzt) {
  if (!kiFahrt) return false;
  const t = Math.min(1, (jetzt - kiFahrt.start) / kiFahrt.dauer), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // weich an- und abbremsen
  camera.position.lerpVectors(kiFahrt.von.pos, kiFahrt.nach.pos, e);
  controls.target.lerpVectors(kiFahrt.von.ziel, kiFahrt.nach.ziel, e);
  camera.fov = THREE.MathUtils.lerp(kiFahrt.von.fov, kiFahrt.nach.fov, e); camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
  kiFahrt.e = e;
  kiZeige(kiFahrt.vonFoto, kiFahrt.i, THREE.MathUtils.smoothstep(t, 0.2, 0.8)); // unterwegs vom alten zum neuen Foto überblenden
  if (t >= 1) { const i = kiFahrt.i; kiFahrt = null; kiFotoansicht(i, true); }
  return true;
}
/**
 * Schräg gehaltenes Foto: Das 3D-Modell ist waagerecht ausgerichtet, das Foto aber um einige Zehntelgrad gekippt.
 * In der Präsentation wird die Kamera genauso gekippt – dann deckt sich die Ansicht exakt mit dem Foto, und an den
 * Bildrändern erscheinen keine fremden Streifen. Wird nach jedem Ausrichten der Kamera neu angewendet.
 */
function kiRollAnwenden() {
  if (zustand.umgebung !== 'ki' || zustand.ki.freiUmschauen || !ki.bilder.length) { if (camera.zoom !== 1) { camera.zoom = 1; camera.updateProjectionMatrix(); } return; }
  const r = (i) => ki.bilder[i]?.kalib?.roll ?? 0;
  const roll = kiFahrt ? THREE.MathUtils.lerp(r(kiFahrt.vonFoto), r(kiFahrt.i), kiFahrt.e ?? 0) : r(kiFotoIndex);
  if (roll) { camera.rotateZ(-roll); camera.updateMatrixWorld(); }
  // Weg vom Fotostandpunkt leicht hineinzoomen (bis 12 %): Die Bildränder, an denen das Foto endet, bleiben außen vor
  const b = ki.bilder[kiFotoIndex], zoom = kiFahrt || !b ? 1 : 1 + 0.12 * Math.min(1, camera.position.distanceTo(new THREE.Vector3(b.pos.x, zustand.ki.hoehe, b.pos.z)) / 1.0);
  if (Math.abs(camera.zoom - zoom) > 1e-4) { camera.zoom = zoom; camera.updateProjectionMatrix(); }
}
/** Vorschaubilder der Fotos unten im Bild: antippen = zu dieser Ansicht fahren. */
function kiVorschauLeiste() {
  const leiste = $('ansicht-leiste');
  const zeigen = zustand.umgebung === 'ki' && ki.bilder.length > 1;
  leiste.hidden = !zeigen; if (!zeigen) return;
  leiste.replaceChildren(...ki.bilder.map((b, i) => {
    const k = el('button', { type: 'button', className: 'ansicht-knopf' + (i === kiFotoIndex ? ' aktiv' : ''), title: i === 0 ? 'Hauptfoto' : `Foto ${i + 1}` },
      el('img', { src: b.url, alt: '' }), el('span', { textContent: i === 0 ? 'Hauptfoto' : `Ansicht ${i + 1}` }));
    k.addEventListener('click', () => kiFotoansicht(i, false));
    return k;
  }));
}

/**
 * Maßstab ändern: Die Kamerahöhe bestimmt die Größe des ganzen Geländes. Pool, Messpunkte und die Standorte weiterer
 * Fotos wandern im selben Verhältnis mit (Ursprung = Standort des Hauptfotos) – so bleibt der Pool im Foto, wo er war.
 * Standorte aus GPS sind echte Meter und bleiben unverändert.
 */
function kiMassstab(hoehe) {
  const p = zustand.ki, f = hoehe / p.hoehe, c = THREE.MathUtils.clamp;
  p.hoehe = hoehe;
  if (!kiAktiv() || !(f > 0) || f === 1) return;
  p.x = c(p.x * f, -30, 30);
  if (p.z !== null) p.z = c(p.z * f, -60, kiZMax());
  ki.bilder.forEach((b) => { if (b.quelle !== 'gps') b.pos = { x: b.pos.x * f, z: b.pos.z * f }; });
  ki.messen?.punkte.forEach((pt) => pt.multiplyScalar(f));
}
/** Größte Entfernungs-Koordinate: Mit Fotos in andere Richtungen darf der Pool auch hinter dem Hauptfoto-Standort liegen. */
const kiZMax = () => (ki.bilder.length > 1 ? 30 : 0);
/** Nach einer Verkleinerung darf der Pool nicht bis an oder unter die Kamera rutschen. true = nach hinten gesetzt. */
function kiPoolVorKamera(abstandVorher) {
  const p = zustand.ki; if (p.z === null) return false;
  const { m, rand } = pruefe(), a = THREE.MathUtils.degToRad(p.drehung);
  const mindest = (Math.abs(Math.cos(a)) * m.B + Math.abs(Math.sin(a)) * m.L) / 2 + (rand || 0.12) + 1; // vordere Kante ≥ 1 m entfernt
  const d = Math.hypot(p.x, p.z);
  if (!(d > 0) || d >= mindest || abstandVorher < mindest) return false;
  p.x *= mindest / d; p.z *= mindest / d;
  return true;
}
const KI_HOEHE_PLAUSIBEL = [0.5, 10]; // Kamerahöhe (m), die zu einem Gartenfoto passen kann

/** Maßstab nachmessen: zwei Punkte im Gelände anklicken, echte Länge eingeben → Kamerahöhe wird angepasst. */
const messGruppe = new THREE.Group(); scene.add(messGruppe);
function messAnzeigen() {
  messGruppe.clear();
  const pts = ki.messen?.punkte ?? [];
  const kugel = new THREE.SphereGeometry(0.06, 16, 12), gelb = new THREE.MeshBasicMaterial({ color: 0xffd400, depthTest: false });
  pts.forEach((pt) => { const k = new THREE.Mesh(kugel, gelb); k.position.copy(pt); k.renderOrder = 10; messGruppe.add(k); });
  if (pts.length === 2) { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffd400, depthTest: false })); l.renderOrder = 10; messGruppe.add(l); }
  rendern();
}

function umgebungSetzen(modus) {
  const q = QUALITAET[qualitaet], frei = modus === 'frei', foto = modus === 'foto';
  // Kundengarten 3D: Kuppel aus den Fotos (nur neu berechnet, wenn sich Fotos/Projektion ändern)
  if (gartenKuppel) { hintergrund.remove(gartenKuppel); gartenKuppel.geometry.dispose(); gartenKuppel.material.dispose(); gartenKuppel = null; }
  gartenEnv = null;
  let garten = modus === 'garten3d' && daten ? gartenUmgebung(renderer, zustand.garten) : null;
  if (modus === 'ki' && kiH()?.kalib) garten = { kuppel: kiUmgebung(), env: ki.env };   // KI-Garten: gleiche Logik wie Kundengarten
  if (garten) { gartenKuppel = garten.kuppel; gartenEnv = garten.env; hintergrund.add(gartenKuppel); }
  umg.sky.visible = modus === 'rasen' || ((modus === 'garten3d' || modus === 'ki') && !garten);
  scene.background = null;
  hintergrund.background = frei ? new THREE.Color(0xe6eaed) : null; // Hintergrundfarbe liegt in der Hintergrund-Ebene
  scene.fog = modus === 'rasen' ? new THREE.Fog(0xc9dcec, 80, 600) : null;
  scene.environment = q.env ? (frei ? umg.studioEnv : gartenEnv || umg.himmelEnv) : null;
  scene.environmentIntensity = frei ? 0.7 : garten ? 0.9 : 0.35;
  hemi.intensity = q.env ? 0.2 : 0.9;
  hemi.color.set(0xdcecff); hemi.groundColor.set(0x6f8a4a); sonne.color.set(0xfff2dd);
  if (modus === 'ki' && kiH()) { // Lichtstimmung des Hauptfotos übernehmen: Himmels-/Bodenfarbe, Farbtemperatur
    const l = kiH().licht ?? (kiH().licht = fotoLicht(kiH().bild));
    hemi.color.copy(l.himmel).lerp(new THREE.Color(1, 1, 1), 0.3); hemi.groundColor.copy(l.boden); hemi.intensity = q.env ? 0.45 : 1.0;
    sonne.color.setRGB(1 + l.waerme * 0.25, 1, 1 - l.waerme * 0.35);
  }
  const p = foto ? zustand.foto : modus === 'garten3d' ? zustand.garten : modus === 'ki' ? zustand.ki : null;
  const hell = p ? p.helligkeit : 1;
  sonne.intensity = (q.env ? 2.0 : 2.4) * hell;
  // Im Kundengarten farbtreue Belichtung, damit die Fotos aussehen wie aufgenommen
  renderer.toneMapping = garten ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = (garten ? 1.0 : 0.7) * hell;
  // Sonnenrichtung: in Foto-Modi frei einstellbar, damit die Schatten zu den Fotos passen
  const dir = p ? sonnenRichtung(p) : umg.sonne;
  sonne.target.position.copy(welt.position);
  sonne.position.copy(welt.position).addScaledVector(dir, 20);
  const s = p ? 12 : 10; sonne.shadow.camera.left = sonne.shadow.camera.bottom = -s; sonne.shadow.camera.right = sonne.shadow.camera.top = s; sonne.shadow.camera.updateProjectionMatrix();
}

function setzeQualitaet(name) {
  qualitaet = name;
  const q = QUALITAET[name];
  renderer.setPixelRatio(q.pixel);
  renderer.shadowMap.enabled = q.schatten;
  sonne.castShadow = q.schatten;
  sonne.shadow.mapSize.set(q.schattenGroesse, q.schattenGroesse);
  if (sonne.shadow.map) { sonne.shadow.map.dispose(); sonne.shadow.map = null; }
  umgebungSetzen(zustand.umgebung);
  if (daten) neuBauen(); // Wasser/Lichtmuster je nach Qualität neu aufbauen
  scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((mt) => { mt.needsUpdate = true; }); });
  groesseAnpassen();
}

// ---------- Nachbearbeitung: Umgebungsverdeckung (GTAO) + Kantenglättung (SMAA) + Farbausgabe ----------
let composer = null, gtao = null, koernung = null;
function composerHolen() {
  if (composer) return composer;
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(hintergrund, camera));
  const vorn = new RenderPass(scene, camera); vorn.clear = false; // Pool & Co. über den Hintergrund
  composer.addPass(vorn);
  gtao = new GTAOPass(scene, camera, 512, 512);
  gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.2, samples: 12 });
  gtao.blendIntensity = 0.8;
  composer.addPass(gtao);
  composer.addPass(new SMAAPass());
  composer.addPass(new OutputPass());
  koernung = new ShaderPass({ // feines Bildrauschen wie bei einer Handykamera
    uniforms: { tDiffuse: { value: null }, uZeit: { value: 0 }, uStaerke: { value: 0.035 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uZeit; uniform float uStaerke; varying vec2 vUv;
      float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uZeit) * 43758.5453); }
      void main() { vec4 c = texture2D(tDiffuse, vUv); float n = rnd(gl_FragCoord.xy) - 0.5; gl_FragColor = vec4(c.rgb + n * uStaerke, c.a); }`,
  });
  composer.addPass(koernung);
  return composer;
}
/** Ein Bild rendern: mit Nachbearbeitung (Hoch/Ultra) oder direkt. Im Foto-Modus direkt (transparenter Hintergrund). */
function bildRendern() {
  const q = QUALITAET[qualitaet];
  if (q.post && zustand.umgebung !== 'foto') {
    composerHolen(); gtao.enabled = zustand.umgebung !== 'ki'; koernung.enabled = zustand.umgebung === 'ki' || zustand.umgebung === 'garten3d';
    const c = composerHolen(), pr = renderer.getPixelRatio(), s = renderer.getSize(new THREE.Vector2());
    c.setPixelRatio(pr); c.setSize(s.x, s.y);
    c.render();
  } else {
    renderer.autoClear = false; renderer.clear();
    renderer.render(hintergrund, camera);
    renderer.render(scene, camera);
    renderer.autoClear = true;
  }
}

// ---------- Rendern nur bei Bedarf (schont den Laptop-Akku) ----------
let brauchtRender = true;
const rendern = () => { brauchtRender = true; };
controls.addEventListener('change', () => { rendern(); if (zustand.umgebung === 'ki') kiHorizontLinie(); });
function groesseAnpassen() {
  const r = canvas.parentElement.getBoundingClientRect();
  let w = r.width, h = r.height;
  const foto = $('foto-bild');
  if (zustand.umgebung === 'foto' && fotoBild()) { // Ansicht auf das Seitenverhältnis des Fotos zuschneiden
    const f = fotoRechteck(r.width, r.height);
    w = f.width; h = f.height;
    for (const e of [canvas, foto]) Object.assign(e.style, { position: 'absolute', left: f.left + 'px', top: f.top + 'px', width: w + 'px', height: h + 'px' });
    foto.hidden = false;
  } else if (zustand.umgebung === 'ki' && kiH()) { // KI-Garten: gleiches Seitenverhältnis wie das Foto (Startansicht = Foto)
    const fb = ki.bilder[kiFotoIndex] ?? kiH(), rv = fb.bild.naturalWidth / fb.bild.naturalHeight;
    w = r.width; h = w / rv; if (h > r.height) { h = r.height; w = h * rv; }
    w = Math.round(w); h = Math.round(h);
    Object.assign(canvas.style, { position: 'absolute', left: Math.round((r.width - w) / 2) + 'px', top: Math.round((r.height - h) / 2) + 'px', width: w + 'px', height: h + 'px' });
    foto.hidden = true;
  } else {
    Object.assign(canvas.style, { position: '', left: '', top: '', width: '', height: '' });
    foto.hidden = true;
  }
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(h, 1);
  camera.updateProjectionMatrix();
  rendern();
}
window.addEventListener('resize', groesseAnpassen);
let letzterFrame = 0;
renderer.setAnimationLoop((zeit) => {
  if (QUALITAET[qualitaet].anim && zeit - letzterFrame > 33) { // Ultra: Wasser und Lichtmuster bewegen sich (ca. 30 Bilder/s)
    const n = wasserNormal(); n.offset.set((zeit * 0.00003) % 1, (zeit * 0.000018) % 1);
    szene.pool?.traverse((o) => { const k = o.userData.kaustik; if (k) k.offset.set(Math.sin(zeit * 0.00021) * 0.08, (zeit * 0.00002) % 1); });
    brauchtRender = true; letzterFrame = zeit;
  }
  if (kiFahrtSchritt(performance.now())) brauchtRender = true;
  else if (zustand.umgebung !== 'foto' && controls.update()) brauchtRender = true;
  kiRollAnwenden();
  if (kiFreiAuswahl(performance.now())) brauchtRender = true;
  if (brauchtRender) { bildRendern(); brauchtRender = false; }
});

// ---------- Zustand ----------
let daten = null;
const zustand = {
  poolId: 'systemsteinpool', groesseIdx: 0, farbe: 'blau', oberflaeche: 'glatt',
  einstieg: 'edelstahlleiter_v2a', seite: 'links',
  umrandung: 'trendline_keramik', umrandungFarbe: 'earthstone_grey', // Pool immer mit Beckenrandsteinen, nur die Farbe ist wählbar
  wpc: false, wpcFarbe: 'grau', // optionale WPC-Terrasse um den Pool
  duesen: '2_oben', // Einlaufdüsen: '2_oben' (Standard) oder '4_quadrat'
  led: '', ledAnzahl: 2, ledSeite: 'lang_a', ledLage: 0.5, // Beleuchtung meist an einer Seite, Lage verschiebbar
  schnitt: 'aus', schnittLage: 0.5, // 'aus' | 'quer' | 'laengs'
  skimmer: 'standard_skimmer', skimmerFarbe: 'weiss', // Skimmer-Typ = Schlüssel in daten.zubehoer
  ueberdachung: '', ueProfil: '', ueSchiene: 'links', ueOeffnung: 0, abOeffnung: 0, // Öffnungsgrade 0 (zu) bis 1 (offen)
  abdeckung: '', ab: {},
  umgebung: 'rasen', // 'rasen' (Garten), 'frei' (freies 3D-Modell ohne Rasen) oder 'foto' (Kundengarten-Foto)
  ki: { ...KI_STANDARD, freiUmschauen: false }, // KI-Garten: Kamera, Maßstab, Lage des Pools, Licht (Fotos und Tiefe nicht in der Konfiguration – nur in der Projektdatei)
  garten: { ...GARTEN_STANDARD }, // Kundengarten 3D: Projektion der Fotos, Boden, Sonne (die Fotos selbst werden nicht gespeichert)
  foto: { ...FOTO_STANDARD }, // Kamera, Lage des Pools und Sonne im Foto (das Foto selbst wird nicht gespeichert)
  projekt: '', // Kunde/Projekt (Name oder Kundennummer): Dateiname der Projektdatei und Kopf der Zusammenfassung (bleibt lokal)
};
let meldung = '';
let leiterAus = false; // Leiter wird ausgeblendet, weil sie durch Überdachung/Abdeckung ragen würde
let meldungKorrektur = ''; // Hinweis, wenn beim Laden Auswahl korrigiert wurde
const szene = { pool: null, rand: null, wpc: null, ue: null, ab: null, sockel: null, kappe: null, kontakt: null }; // aktuell sichtbare Gruppen

const VOLLE_BREITE = ['stufen_volle_breite', 'durchgehende_treppe', 'stufenanlage'];
const poolDaten = () => daten.pools.find((p) => p.id === zustand.poolId);
const name = (id) => daten.bezeichnungen[id] || id;
/** Wasserspiegel (m, negativ = unter der Beckenkante) je nach gewähltem Skimmer. */
const wasserstand = () => -(daten.zubehoer[zustand.skimmer] ?? daten.zubehoer.standard_skimmer).wasserstand_unter_kante_cm / 100;
/** Darstellung des Skimmers für pool.js / umrandung.js: Typ und Farbe des Einschubs (nur Premium). */
const skimmerDarstellung = () => ({
  typ: zustand.skimmer.replace('_skimmer', ''), // 'standard' | 'high_level' | 'premium'
  hex: daten.farben_3d.skimmer_einschub?.[zustand.skimmerFarbe] ?? '#f2f2f0', metall: zustand.skimmerFarbe === 'edelstahl',
});
const hexVon = (id) => {
  const f = daten.farben_3d;
  return f.umrandung[id] || f.profil[id] || f.lamellen[id] || f.verkleidung_bank[id] || '#cccccc';
};

// ---------- Gültigkeit prüfen: ungültige Auswahl zurücksetzen und erklären ----------
function pruefe() {
  const hinweise = [];
  const pool = poolDaten();
  const g = pool.groessen[zustand.groesseIdx];
  const m = masse(pool, g);
  const farben = pool.folienfarben || pool.plattenfarben;
  if (!farben.includes(zustand.farbe)) zustand.farbe = farben[0];
  if (pool.oberflaechen && !pool.oberflaechen.includes(zustand.oberflaeche)) zustand.oberflaeche = pool.oberflaechen[0];
  if (![pool.einstieg.standard, ...pool.einstieg.alternativen].includes(zustand.einstieg)) zustand.einstieg = pool.einstieg.standard;

  { // Pool immer mit Beckenrandsteinen (nur eine Steinart, Farbe wählbar)
    const u = daten.umrandungen[0];
    zustand.umrandung = u.id;
    if (!u.farben.some((f) => (f.id || f) === zustand.umrandungFarbe)) zustand.umrandungFarbe = u.standard_farbe ?? (u.farben[0].id || u.farben[0]);
  }
  if (!(daten.wpc_terrasse?.farben ?? []).includes(zustand.wpcFarbe)) zustand.wpcFarbe = daten.wpc_terrasse?.farben?.[0] ?? 'grau';
  if (!['2_oben', '4_quadrat'].includes(zustand.duesen)) zustand.duesen = '2_oben';
  const rand = zustand.umrandung ? steinMasse(daten.umrandungen.find((x) => x.id === zustand.umrandung)).b : 0;

  const { liste } = ledListe(daten, pool);
  if (zustand.led && !liste.some((l) => l.id === zustand.led)) zustand.led = '';
  if (!daten.zubehoer[zustand.skimmer] || !skimmerStatus(daten, pool, zustand.skimmer).ok) zustand.skimmer = 'standard_skimmer';
  if (zustand.ledSeite === 'kurz_einstieg' && VOLLE_BREITE.includes(zustand.einstieg)) zustand.ledSeite = 'lang_a'; // dort liegen die Stufen
  if ((zustand.umgebung === 'foto' || zustand.umgebung === 'ki') && zustand.schnitt !== 'aus') zustand.schnitt = 'aus';
  if (zustand.schnitt !== 'aus') {
    if (!pool.aufbau) { hinweise.push('Schnitt ausgeschaltet: Den gibt es nur bei Systemstein-, Kompakt- und Polypropylen-Becken.'); zustand.schnitt = 'aus'; }
    else zustand.umgebung = 'frei'; // der Schnitt braucht das freie Modell
  }

  if (zustand.ueberdachung) {
    const u = daten.ueberdachungen.find((x) => x.id === zustand.ueberdachung);
    const st = ueberdachungStatus(u, pool, m, rand);
    if (!st.ok) { hinweise.push(`${u.name} entfernt: ${st.grund}`); zustand.ueberdachung = ''; }
    else {
      zustand.ueProfil = 'anthrazit'; // Profilfarbe immer anthrazit
    }
  }
  if (zustand.abdeckung) {
    const a = daten.abdeckungen.find((x) => x.id === zustand.abdeckung);
    const st = abdeckungStatus(a, pool, m);
    if (!st.ok) { hinweise.push(`${a.name} entfernt: ${st.grund}`); zustand.abdeckung = ''; }
    else abdeckungOptionenNormalisieren(a, m);
  }
  // Leiter ragt durch Überdachung/Abdeckung (außer Safety Individual mit Leiterausschnitt): ausblenden und Hinweis
  leiterAus = /leiter/.test(zustand.einstieg) && (!!zustand.ueberdachung || (!!zustand.abdeckung && zustand.abdeckung !== 'safty_individual'));
  meldung = hinweise.join(' ');
  meldungKorrektur = meldung;
  return { pool, m, rand };
}

/** Standardwerte und Regeln für die gewählte Abdeckung. */
function abdeckungOptionenNormalisieren(a, m) {
  const o = zustand.ab;
  const wahl = (key, liste) => { if (!liste.includes(o[key])) o[key] = liste[0]; };
  o.opt = o.opt || {};
  if (a.id === 'waludeck_origin') {
    wahl('version', a.versionen);
    wahl('verkleidung', a.verkleidungen);
    const erlaubt = Object.keys(a.ausfuehrungen).filter((k) => ausfuehrungStatus(a, k, m).ok);
    wahl('ausfuehrung', erlaubt);
  }
  if (a.id === 'waludeck_origin') { // Ausführung aus Verschieberichtung + Teilung
    wahl('richtung', ['laengs', 'seitlich']); wahl('teilung', ['einteilig', 'zweiteilig']);
    let aus = { laengs: { einteilig: 'A', zweiteilig: 'B' }, seitlich: { einteilig: 'C', zweiteilig: 'D' } }[o.richtung][o.teilung];
    if (!ausfuehrungStatus(a, aus, m).ok) { o.richtung = 'laengs'; aus = o.teilung === 'zweiteilig' ? 'B' : 'A'; }
    o.ausfuehrung = aus;
  }
  if (a.id === 'rolltop_200') { wahl('variante', a.varianten); wahl('verkleidung', a.verkleidungen); }
  if (a.id === 'rolltop_100' || a.id === 'rolltop_200') {
    wahl('gestell', a.gestellfarben);
    wahl('lamellen', [...a.lamellen.pvc, ...a.lamellen.pc]);
  }
  if (a.id === 'rolltop_300') {
    wahl('variante', a.varianten);
    wahl('verkleidung', a.verkleidungsfarben);
    wahl('stuetzen', a.stuetzenfarben);
    wahl('lamellen', [...a.lamellen.pvc, ...a.lamellen.pc]);

  }
}

// ---------- 3D-Szene aufbauen ----------
function leereGruppe(g) {
  g.traverse((o) => {
    if (o.userData.entsorgen) { o.userData.entsorgen(); return; } // z. B. Spiegelwasser mit eigenen Bildpuffern
    if (o.geometry) o.geometry.dispose();
    if (o.material) [].concat(o.material).forEach((mt) => { if (mt.map) mt.map.dispose(); mt.dispose(); });
  });
}
function ersetze(schluessel, gruppe) {
  if (szene[schluessel]) { welt.remove(szene[schluessel]); leereGruppe(szene[schluessel]); }
  szene[schluessel] = gruppe || null;
  if (gruppe) welt.add(gruppe);
}

function neuBauen(kameraZuruecksetzen = false, panelNeuZeichnen = true) {
  const { pool, m, rand } = pruefe();
  const g = pool.groessen[zustand.groesseIdx];
  const istPP = pool.id === 'pp_pool';
  const wandHex = istPP ? daten.farben_3d.pp_platten[zustand.farbe].hex : daten.farben_3d.folie[zustand.farbe].hex;
  const ws = wasserstand();
  const wasserHex = (istPP ? daten.farben_3d.pp_platten : daten.farben_3d.folie)[zustand.farbe].wasser_hex;
  const led = zustand.led ? ledListe(daten, pool).liste.find((l) => l.id === zustand.led) : null;

  ersetze('pool', buildPool({
    realistisch: QUALITAET[qualitaet].real,
    // echtes Spiegelwasser nur bei Hoch/Ultra im 3D-Garten (nicht in der Foto-Montage und nicht im Querschnitt)
    spiegelWasser: QUALITAET[qualitaet].real && zustand.umgebung !== 'foto' && zustand.schnitt === 'aus',
    spiegelAufloesung: qualitaet === 'ultra' ? 1024 : 512, sonne: () => sonne.position.clone().sub(sonne.target.position), himmel: () => hintergrund.background || scene.environment, // freies Modell: schlichte Hintergrundfarbe statt Studiolicht
    duesenRegel: daten.einlaufduesen_regel, ledRegel: daten.led_regel,
    pool, groesse: g, wandHex, rauigkeit: istPP ? (zustand.oberflaeche === 'genarbt' ? 0.9 : 0.3) : 0.55,
    einstieg: zustand.einstieg, seite: zustand.seite, richtwerte: daten.treppen._richtwerte,
    einbauHex: daten.farben_3d.einbauteile.weiss.hex, mitRand: false, duesen: zustand.duesen, leiterAusblenden: leiterAus,
    skimmerAnzahl: skimmerAnzahl(m, daten.skimmer_regel),
    // Premium Skimmer: Wasser 5,5 cm unter der Kante (Datenblatt); Standard-Skimmer sitzt tiefer
    wasserstand: ws, wasserHex,
    skimmer: skimmerDarstellung(),
    led: led ? { hex: daten.farben_3d.led[led.farbe], anzahl: zustand.ledAnzahl, seite: zustand.ledSeite, lage: zustand.ledLage } : null,
  }));

  {
    const u = daten.umrandungen.find((x) => x.id === zustand.umrandung);
    ersetze('rand', baueUmrandung(pool, g, u, hexVon(zustand.umrandungFarbe), wandOrte(m, skimmerAnzahl(m, daten.skimmer_regel)).skimmer, skimmerDarstellung()).group);
    ersetze('wpc', zustand.wpc ? baueWpc(m, daten.wpc_terrasse, rand, daten.farben_3d.wpc[zustand.wpcFarbe].hex) : null);
  }
  ersetze('kontakt', null); // kein dunkler Schattensaum neben den Randsteinen
  const frei = zustand.umgebung === 'frei', foto = zustand.umgebung === 'foto';
  // Welt: im Foto-Modus an die gewählte Stelle verschieben und drehen, sonst im Ursprung
  if (foto) { welt.position.set(zustand.foto.x, 0, zustand.foto.z); welt.rotation.y = THREE.MathUtils.degToRad(zustand.foto.drehung); }
  else if (kiAktiv()) {
    const p = zustand.ki;
    kiKalibrieren();
    if (p.z === null) p.z = -(Math.max(bodenAbstand(kiH().kalib, kiParam(kiH()), 0.9), 1.5) + m.B / 2 + (rand || 0.12) + 0.4); // Start: vordere Beckenkante knapp über dem unteren Bildrand
    welt.position.set(p.x, 0, p.z); welt.rotation.y = THREE.MathUtils.degToRad(p.drehung);
  }
  else { welt.position.set(0, 0, 0); welt.rotation.y = 0; }
  if (kiAktiv()) kiGelaende(m, rand || 0.12); else ki.gelaende.forEach((g) => { g.gruppe.visible = false; });
  messGruppe.visible = kiAktiv();
  const technik = technikAussen(pool, m, ws, led); // Technik außen am Körper (gleiche Lage wie innen)
  ersetze('sockel', frei ? baueKoerper(m, pool.aufbau, rand || 0.12, technik) : null);
  umgebungSetzen(zustand.umgebung);
  controls.enabled = !foto;
  controls.maxDistance = zustand.umgebung === 'garten3d' ? zustand.garten.radius * 0.55 : zustand.umgebung === 'ki' ? 45 : 45;
  // KI-Garten: Umschauen nur so weit, wie das eine Foto Informationen hat (seitlich ca. ±55°, nicht unter den Boden)
  const kiModus = zustand.umgebung === 'ki';
  if (!kiModus) { controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity; controls.enablePan = true; }
  else if (!kiFahrt) kiGrenzen();
  kiVorschauLeiste();
  controls.minPolarAngle = kiModus ? 0.35 : 0; // im Garten innerhalb der Foto-Kuppel bleiben
  if (foto) fotoKamera(camera, zustand.foto);
  controls.maxPolarAngle = frei ? Math.PI - 0.05 : Math.PI / 2 - 0.03; // frei: auch von unten ansehbar
  baueBoden(m, rand || 0.12);

  if (zustand.ueberdachung) {
    const u = daten.ueberdachungen.find((x) => x.id === zustand.ueberdachung);
    const gr = waehleGroesse(u, m, rand).groesse;
    ersetze('ue', baueUeberdachung(u, gr, { profilHex: hexVon('anthrazit'), schiene: zustand.ueSchiene, oeffnung: zustand.ueOeffnung, elemente: u.elemente_je_groesse?.[gr.idx] }));
  } else ersetze('ue', null);

  if (zustand.abdeckung) {
    const a = daten.abdeckungen.find((x) => x.id === zustand.abdeckung);
    const o = { ...zustand.ab, oeffnung: zustand.abOeffnung, wasserstand: ws, leiterRohre: /leiter/.test(zustand.einstieg) ? leiterRohre(m, zustand.seite, daten.treppen._richtwerte) : undefined };
    ersetze('ab', baueAbdeckung(a, m, rand || 0.12, o, {
      terrasse: daten.farben_3d.terrasse, lamellen: Object.fromEntries(Object.entries(daten.farben_3d.lamellen)),
      profil: daten.farben_3d.profil, verkleidung_bank: daten.farben_3d.verkleidung_bank,
    }));
  } else ersetze('ab', null);

  // Schnitt: Schnittebene auf alle Teile, Schnittfläche mit den Schichten; Überdachung/Abdeckung ausblenden
  const schnittAktiv = zustand.schnitt !== 'aus';
  let ebene = null, lage = 0;
  if (schnittAktiv) {
    lage = schnittPosition(m, zustand.schnitt, zustand.schnittLage);
    ebene = schnittEbene(zustand.schnitt, lage);
    ersetze('kappe', baueSchnittflaeche(m, pool.aufbau, zustand.schnitt, lage, { wandHex, wasserHex, ws }));
  } else ersetze('kappe', null);
  for (const k of ['pool', 'rand', 'sockel']) {
    szene[k]?.traverse((o) => { if (o.material) [].concat(o.material).forEach((mt) => { mt.clippingPlanes = ebene ? [ebene] : null; mt.needsUpdate = true; }); });
  }
  if (szene.ue) szene.ue.visible = !schnittAktiv;
  if (szene.ab) szene.ab.visible = !schnittAktiv;
  schnittKamera = schnittAktiv ? { m, lage } : null;

  if (kiAktiv() && (kameraZuruecksetzen || kiFotoblick)) kiFotoansicht(); // Fotoansicht folgt Höhe/Bildwinkel/Horizont
  else if (kameraZuruecksetzen && !foto) {
    const dist = Math.max(m.L, m.B) * 1.5 + 2;
    camera.position.set(-dist * 0.55, dist * 0.55, dist * 0.8);
    controls.target.set(0, -0.3, 0);
    controls.update();
  }
  kiAngleichAnwenden();
  if (panelNeuZeichnen) zeichnePanel();
  rendern(); kiHorizontLinie(); verschiebeKnopf();
}

let schnittKamera = null; // merkt Maße/Lage des aktiven Schnitts für die Kamera
/** Stellt die Kamera schräg vor die Schnittfläche. */
function kameraAufSchnitt() {
  if (!schnittKamera) return;
  const { m, lage } = schnittKamera, d = Math.max(m.L, m.B) * 0.9 + 2;
  if (zustand.schnitt === 'quer') { camera.position.set(lage + d * 0.8, d * 0.35, d * 0.45); controls.target.set(lage, -m.T / 2, 0); }
  else { camera.position.set(d * 0.45, d * 0.35, lage + d * 0.8); controls.target.set(0, -m.T / 2, lage); }
  controls.update(); rendern();
}

/** Lage von Skimmer, Düsen und Licht für die Technik außen am Becken (PP-Fertigbecken, GLB). */
function technikAussen(pool, m, ws, led) {
  const bel = einstiegsBelegung(m, zustand.einstieg, zustand.seite, daten.treppen._richtwerte), lr = daten.led_regel;
  return {
    skimmerAnzahl: skimmerAnzahl(m, daten.skimmer_regel), ws, led: !!led, ledTiefe: lr.unter_wasserspiegel_m,
    duesen: duesenOrte(m, zustand.duesen, bel, daten.einlaufduesen_regel, daten.treppen._richtwerte),
    ledOrte: led ? ledOrte(m, zustand.ledSeite, zustand.ledLage, zustand.ledAnzahl, { xVon: -m.L / 2 + (m.form === 'oval' ? m.B / 2 : 0) + bel.tiefe + 0.3 }, lr.randabstand_m) : [],
  };
}

const beckenText = (pool, x) => pool.form === 'rund' ? `Ø ${komma(x.durchmesser)} × ${komma(x.tiefe)} m`
  : `${komma(x.laenge)} × ${komma(x.breite)} × ${komma(x.tiefe)} m${x.name ? ` (${x.name})` : ''}`;

// ---------- Bedienfeld (wird aus Daten + Regeln erzeugt) ----------
const el = (tag, attr = {}, ...kinder) => {
  const e = Object.assign(document.createElement(tag), attr);
  kinder.flat(Infinity).forEach((k) => e.append(k));
  return e;
};
// ---------- Aufklappbare Bereiche ----------
// Hauptbereiche als Akkordeon (immer nur einer offen); im zugeklappten Kopf steht kurz, was gewählt ist.
// Unterbereiche (Überschrift h3 bis zur nächsten h3 oder einer Trennmarke) klappen einzeln auf.
// Welche Bereiche offen sind, merkt sich nur dieser Browser (keine Kundendaten, nichts wird gesendet).
const uiOffen = (() => { try { return JSON.parse(localStorage.getItem('poolmaris-ui-offen')) || {}; } catch { return {}; } })();
const uiMerken = () => { try { localStorage.setItem('poolmaris-ui-offen', JSON.stringify(uiOffen)); } catch { /* privater Modus */ } };
/** Ende einer Gruppe von Unterbereichen: Was danach kommt, ist wieder immer sichtbar. */
const unterEnde = () => el('hr', { className: 'unter-ende' });
function abschnitt(titel, ...inhalt) {
  const [t, kurz] = [].concat(titel);
  const kopf = el('summary', {}, el('span', { className: 'titel', textContent: t }), kurz ? el('span', { className: 'kurz', textContent: kurz }) : '');
  const koerper = el('div', { className: 'inhalt' }, ...inhalt);
  unterBereiche(koerper, t);
  const d = el('details', { className: 'bereich' }, kopf, koerper);
  d.dataset.titel = t;
  d.open = uiOffen[t] ?? t === 'Becken';
  d.addEventListener('toggle', () => {
    uiOffen[t] = d.open;
    if (d.open) for (const x of d.parentElement?.querySelectorAll(':scope > details.bereich') ?? []) if (x !== d && x.open) { x.open = false; uiOffen[x.dataset.titel] = false; }
    uiMerken();
  });
  return d;
}
function unterBereiche(koerper, haupt) {
  let ziel = null;
  for (const k of [...koerper.childNodes]) {
    if (k.nodeType === 1 && k.classList.contains('unter-ende')) { ziel = null; k.remove(); continue; }
    if (k.nodeType === 1 && k.tagName === 'H3') {
      const schluessel = haupt + ' / ' + k.textContent;
      ziel = el('div', { className: 'inhalt' });
      const d = el('details', { className: 'unterbereich' }, el('summary', { textContent: k.textContent }), ziel);
      d.open = uiOffen[schluessel] ?? false;
      d.addEventListener('toggle', () => { uiOffen[schluessel] = d.open; uiMerken(); });
      koerper.replaceChild(d, k); continue;
    }
    if (ziel) ziel.append(k);
  }
}

/** Auswahlliste. optionen: [{ wert, text, ok, grund }]. Nicht erlaubte Einträge sind ausgegraut + erklärt. */
function auswahl(label, optionen, wert, onChange) {
  const id = 'sel-' + label.replace(/\W/g, '');
  const sel = el('select', { id });
  optionen.forEach((o) => {
    const opt = new Option(o.ok === false ? `${o.text} – nicht möglich` : o.text, o.wert);
    opt.disabled = o.ok === false;
    sel.add(opt);
  });
  sel.value = wert;
  sel.addEventListener('change', () => onChange(sel.value));
  // Gleiche Gründe zusammenfassen: "A, B, C: Grund"
  const gruppen = new Map();
  optionen.filter((o) => o.ok === false && o.grund).forEach((o) => gruppen.set(o.grund, [...(gruppen.get(o.grund) || []), o.text]));
  return el('div', {}, el('label', { htmlFor: id, textContent: label }), sel,
    gruppen.size ? el('ul', { className: 'gruende' }, [...gruppen].map(([grund, texte]) => el('li', { textContent: `${texte.join(', ')}: ${grund}` }))) : '');
}
/** Schieberegler: beim Ziehen wird nur das Modell aktualisiert, erst beim Loslassen das Bedienfeld. */
function regler(label, wert, min, max, schritt, onWert) {
  const id = 'reg-' + label.replace(/\W/g, '');
  const r = el('input', { type: 'range', id, min, max, step: schritt, value: wert });
  r.addEventListener('input', () => onWert(+r.value, false));
  r.addEventListener('change', () => onWert(+r.value, true));
  return el('div', {}, el('label', { htmlFor: id, textContent: label }), r);
}
const ledSeiten = (pool) => {
  const rund = pool.form === 'rund';
  return [
    { wert: 'lang_a', text: rund ? 'Seite 1' : 'Lange Seite 1' },
    { wert: 'lang_b', text: rund ? 'Seite 2' : 'Lange Seite 2' },
    { wert: 'beide', text: rund ? 'Beide Seiten' : 'Beide langen Seiten' },
    { wert: 'kurz_einstieg', text: rund ? 'Einstiegsseite' : 'Schmalseite am Einstieg', ok: !VOLLE_BREITE.includes(zustand.einstieg), grund: 'Dort liegen die Stufen über die volle Breite.' },
    { wert: 'kurz_gegenueber', text: rund ? 'Gegenüberliegende Seite' : 'Schmalseite gegenüber (Skimmer)' },
  ];
};
const hinweis = (text) => el('p', { className: 'hinweis', textContent: text });
function schalter(text, an, onChange, ok = true, grund = '') {
  const cb = el('input', { type: 'checkbox', checked: !!an, disabled: !ok });
  cb.addEventListener('change', () => onChange(cb.checked));
  return el('label', { className: 'zeile' + (ok ? '' : ' aus') }, cb, el('span', {}, text, !ok && grund ? el('span', { className: 'grund', textContent: grund }) : ''));
}
function farbknoepfe(ids, aktiv, hexFn, onWahl, nameFn = name) {
  const box = el('div', { className: 'farben klein' });
  ids.forEach((id) => {
    const b = el('button', { type: 'button', textContent: nameFn(id), title: nameFn(id) });
    b.style.background = hexFn(id);
    b.dataset.id = id;
    b.setAttribute('aria-pressed', id === aktiv);
    b.addEventListener('click', () => onWahl(id));
    box.append(b);
  });
  return box;
}
const setze = (feld, wert, neuePerspektive = false) => { zustand[feld] = wert; neuBauen(neuePerspektive); };

// Während im Lageplan gezogen wird, darf die Seitenleiste nicht neu entstehen (sonst bricht das Ziehen ab, z. B. wenn
// im Hintergrund das Ergänzen verdeckter Bereiche fertig wird). Das Neuzeichnen wird dann nach dem Loslassen nachgeholt.
let lageplanZieht = false, panelNachholen = false;
function zeichnePanel() {
  if (lageplanZieht) { panelNachholen = true; return; }
  const panel = $('panel'), scroll = panel.scrollTop;
  const pool = poolDaten();
  const g = pool.groessen[zustand.groesseIdx];
  const m = masse(pool, g);
  const rand = zustand.umrandung ? steinMasse(daten.umrandungen.find((x) => x.id === zustand.umrandung)).b : 0;
  const istPP = pool.id === 'pp_pool';
  const root = $('optionen');
  root.replaceChildren();

  $('meldung').hidden = !meldung;
  $('meldung').textContent = meldung;

  // --- Becken ---
  const groesseText = (x) => beckenText(pool, x);
  root.append(abschnitt(['Becken', `${pool.name} · ${groesseText(g)}`],
    auswahl('Beckentyp', daten.pools.map((p) => ({ wert: p.id, text: p.name })), zustand.poolId, (v) => { zustand.poolId = v; zustand.groesseIdx = 0; neuBauen(true); }),
    auswahl('Größe', pool.groessen.map((x, i) => ({ wert: i, text: groesseText(x) })), zustand.groesseIdx, (v) => setze('groesseIdx', +v, true)),
    hinweis([g.inhalt_m3 ? `ca. ${g.inhalt_m3} m³ Wasser. ` : '', pool.bauweise].join(''))));

  // --- Farbe ---
  const farbIds = pool.folienfarben || pool.plattenfarben;
  const farbTab = istPP ? daten.farben_3d.pp_platten : daten.farben_3d.folie;
  root.append(abschnitt([istPP ? 'Plattenfarbe' : 'Folienfarbe', farbTab[zustand.farbe]?.name ?? name(zustand.farbe)],
    farbknoepfe(farbIds, zustand.farbe, (id) => farbTab[id].hex, (id) => setze('farbe', id), (id) => farbTab[id].name),
    pool.oberflaechen ? auswahl('Oberfläche', pool.oberflaechen.map((o) => ({ wert: o, text: name(o) })), zustand.oberflaeche, (v) => setze('oberflaeche', v)) : ''));

  // --- Einstieg ---
  const einstiege = [pool.einstieg.standard, ...pool.einstieg.alternativen];
  const istLeiter = /leiter/.test(zustand.einstieg);
  root.append(abschnitt(['Einstieg', daten.treppen[zustand.einstieg].name + (istLeiter && m.form !== 'rechteck' ? '' : `, ${zustand.seite}`)],
    auswahl('Treppe / Leiter', einstiege.map((e) => ({ wert: e, text: daten.treppen[e].name })), zustand.einstieg, (v) => setze('einstieg', v)),
    hinweis(daten.treppen[zustand.einstieg].beschreibung + (pool.einstieg.hinweis ? ` – ${pool.einstieg.hinweis}` : '')),
    !istLeiter || m.form === 'rechteck' ? auswahl('Position an der Schmalseite', [{ wert: 'links', text: 'Links' }, { wert: 'rechts', text: 'Rechts' }], zustand.seite, (v) => setze('seite', v)) : ''));

  // --- Beckenrand (immer Randsteine, nur Farbe) + optionale WPC-Terrasse ---
  const uGew = daten.umrandungen[0];
  const steinName = (id) => uGew.farben.find((f) => (f.id || f) === id)?.name || name(id);
  const wpcD = daten.wpc_terrasse;
  root.append(abschnitt(['Beckenrand', `Randsteine ${steinName(zustand.umrandungFarbe)}${zustand.wpc ? ' · WPC-Terrasse' : ''}`],
    el('label', { textContent: 'Farbe der Beckenrandsteine' }),
    farbknoepfe(uGew.farben.map((f) => f.id || f), zustand.umrandungFarbe, hexVon, (id) => setze('umrandungFarbe', id), steinName),
    hinweis(`${uGew.material}. Stein ${komma(steinMasse(uGew).l * 100)} × ${komma(steinMasse(uGew).b * 100)} cm, bündig verlegt.${pool.form !== 'rechteck' ? ' Bei runden Formen mit Radiensteinen.' : ''}`),
    wpcD ? [schalter('WPC-Terrasse um den Pool', zustand.wpc, (v) => setze('wpc', v)),
      zustand.wpc ? [el('label', { textContent: 'Farbe der WPC-Dielen' }),
        farbknoepfe(wpcD.farben, zustand.wpcFarbe, (id) => daten.farben_3d.wpc[id].hex, (id) => setze('wpcFarbe', id), (id) => daten.farben_3d.wpc[id].name),
        hinweis(`Direkt am Pool ein Rahmen von ca. ${komma(wpcD.rahmen_breite_m * 100)} cm (Dielen ringsum, Ecken auf Gehrung), außen die Terrasse mit Dielen in Längsrichtung.`)] : ''] : ''));

  // --- Zubehör ---
  const { liste: leds, grundNicht } = ledListe(daten, pool);
  const skListe = skimmerListe(daten, pool), skz = daten.zubehoer[zustand.skimmer];
  root.append(abschnitt(['Zubehör', [zustand.led ? `${zustand.ledAnzahl}× ${leds.find((l) => l.id === zustand.led)?.name ?? 'LED'}` : 'ohne LED', skz.name].join(' · ')],
    leds.length
      ? [auswahl('Beleuchtung', [{ wert: '', text: 'Ohne LED' }, ...leds.map((l) => ({ wert: l.id, text: l.name }))], zustand.led, (v) => setze('led', v)),
        zustand.led ? [
          auswahl('Anzahl Scheinwerfer', [1, 2, 3, 4].map((n) => ({ wert: n, text: String(n) })), zustand.ledAnzahl, (v) => setze('ledAnzahl', +v)),
          auswahl('Position der Scheinwerfer', ledSeiten(pool), zustand.ledSeite, (v) => setze('ledSeite', v)),
          regler('Lage entlang der Wand', zustand.ledLage, 0.1, 0.9, 0.05, (v, fertig) => { zustand.ledLage = v; neuBauen(false, fertig); })] : '']
      : [el('label', { textContent: 'Beleuchtung' }), el('select', { disabled: true }, new Option('Nicht verfügbar')), el('ul', { className: 'gruende' }, el('li', { textContent: grundNicht }))],
    hinweis(`${skimmerAnzahl(m, daten.skimmer_regel)} Skimmer, ${daten.skimmer_regel.position}.${skimmerAnzahl(m, daten.skimmer_regel) === 2 ? ' ' + daten.skimmer_regel.anzeige : ''}`),
    auswahl('Einlaufdüsen', Object.entries(daten.einlaufduesen_regel.anordnungen ?? { '2_oben': '2 Düsen oben' }).map(([wert, text]) => ({ wert, text })), zustand.duesen, (v) => setze('duesen', v)),
    auswahl('Skimmer', skListe.map((k) => ({ wert: k.id, text: k.name, ok: k.ok, grund: k.grund })), zustand.skimmer, (v) => setze('skimmer', v)),
    hinweis(`Wasserstand ${komma(skz.wasserstand_unter_kante_cm)} cm unter der Beckenkante.`),
    skz.einschub_deckel_farben ? [el('label', { textContent: 'Farbe Einschub / Deckel' }),
      farbknoepfe([...skz.einschub_deckel_farben, ...(skz.einschub_optional ? [skz.einschub_optional] : [])], zustand.skimmerFarbe,
        (id) => daten.farben_3d.skimmer_einschub?.[id] ?? hexVon(id), (id) => setze('skimmerFarbe', id))] : ''));

  // --- Überdachung ---
  const ueOpt = daten.ueberdachungen.map((u) => { const st = ueberdachungStatus(u, pool, m, rand); return { wert: u.id, text: u.name, ok: st.ok, grund: st.grund }; });
  const ueGew = daten.ueberdachungen.find((u) => u.id === zustand.ueberdachung);
  const ueBlock = [auswahl('Überdachung', [{ wert: '', text: 'Keine' }, ...ueOpt], zustand.ueberdachung, (v) => setze('ueberdachung', v))];
  if (ueGew) {
    const gr = waehleGroesse(ueGew, m, rand);
    ueBlock.push(hinweis(`${gr.individuell ? 'Individuell gefertigt: ' : 'Gewählte Größe: '}${komma(gr.groesse.L)} × ${komma(gr.groesse.B)} m, Höhe ${komma(gr.groesse.h)} m. ${ueGew.scheiben || ''}`));
    ueBlock.push(hinweis('Profilfarbe: Anthrazit.'));
    if (ueGew.schienenseite) ueBlock.push(auswahl('Schiene', ueGew.schienenseite.map((s) => ({ wert: s, text: name(s) })), zustand.ueSchiene, (v) => setze('ueSchiene', v)));
    ueBlock.push(regler('Öffnung der Überdachung', zustand.ueOeffnung, 0, 1, 0.02, (v, fertig) => { zustand.ueOeffnung = v; neuBauen(false, fertig); }));
  }
  if (leiterAus) (zustand.ueberdachung ? ueBlock : []).push(hinweis('Die Leiter würde durch die Überdachung ragen und ist deshalb ausgeblendet (sie wird beim Schließen abgenommen). Alternative: eine Treppe als Einstieg.'));
  root.append(abschnitt(['Überdachung', ueGew ? ueGew.name : 'Keine'], ueBlock));

  // --- Abdeckung ---
  const abOpt = daten.abdeckungen.map((a) => { const st = abdeckungStatus(a, pool, m); return { wert: a.id, text: a.name, ok: st.ok, grund: st.grund }; });
  const aGew = daten.abdeckungen.find((a) => a.id === zustand.abdeckung);
  const abBlock = [auswahl('Abdeckung', [{ wert: '', text: 'Keine' }, ...abOpt], zustand.abdeckung, (v) => { zustand.abdeckung = v; zustand.ab = {}; neuBauen(); })];
  if (aGew) {
    abBlock.push(...abdeckungOptionen(aGew, m));
    if (leiterAus && !zustand.ueberdachung) abBlock.push(hinweis('Die Leiter würde durch die Abdeckung ragen und ist deshalb ausgeblendet (sie wird beim Schließen abgenommen). Alternative: Treppe oder Safety Individual mit Leiterausschnitt.'));
    if (aGew.id === 'safty_individual' && /leiter/.test(zustand.einstieg)) abBlock.push(hinweis('Mit Leiter: Abdeckung mit Leiterausschnitt.'));
    abBlock.push(regler(aGew.id === 'waludeck_origin' ? 'Terrasse verschieben' : 'Öffnung der Abdeckung', zustand.abOeffnung, 0, 1, 0.02, (v, fertig) => { zustand.abOeffnung = v; neuBauen(false, fertig); }));
  }
  root.append(abschnitt(['Abdeckung', aGew ? aGew.name : 'Keine'], abBlock));

  // --- Garten & Ansicht ---
  root.append(abschnitt(['Garten & Ansicht', { rasen: 'Rasen', frei: 'Freies 3D-Modell', ki: 'KI-Garten aus Fotos', garten3d: 'Kundengarten 3D', foto: 'Fotomontage' }[zustand.umgebung]],
    auswahl('Umgebung', [{ wert: 'rasen', text: 'Rasen' }, { wert: 'frei', text: 'Freies 3D-Modell (ohne Rasen)' }, { wert: 'ki', text: 'KI-Garten aus Fotos (3D)' }, { wert: 'garten3d', text: 'Kundengarten 3D (Fotos, zum Umschauen)' }, { wert: 'foto', text: 'Fotomontage (ein Foto, feste Ansicht)' }], zustand.umgebung, (v) => {
      const vorher = zustand.umgebung; zustand.umgebung = v; if (v !== 'frei') zustand.schnitt = 'aus';
      neuBauen(vorher === 'foto' && v !== 'foto'); groesseAnpassen();
      if (v === 'foto' && !fotoBild()) $('foto-datei').click(); // gleich nach dem Foto fragen
      if (v === 'garten3d' && !gartenBilder().length) $('garten-dateien').click();
      if (v === 'ki') { if (!kiH()) $('ki-datei').click(); else kiFotoansicht(0); }
    }),
    zustand.umgebung === 'foto' ? fotoBedienung() : '',
    zustand.umgebung === 'garten3d' ? gartenBedienung() : '',
    zustand.umgebung === 'ki' ? kiBedienung() : '',
    unterEnde()));

  // --- Darstellung ---
  root.append(abschnitt(['Darstellung', `Qualität ${{ niedrig: 'Niedrig', mittel: 'Mittel', hoch: 'Hoch', ultra: 'Ultra' }[qualitaet]}${zustand.schnitt !== 'aus' ? ' · Schnitt' : ''}`],
    zustand.umgebung === 'foto' || zustand.umgebung === 'ki' ? '' : pool.aufbau
      ? [auswahl('Schnitt durch das Becken', [{ wert: 'aus', text: 'Aus' }, { wert: 'quer', text: 'Querschnitt' }, { wert: 'laengs', text: 'Längsschnitt' }], zustand.schnitt,
          (v) => { zustand.schnitt = v; if (v !== 'aus') zustand.umgebung = 'frei'; neuBauen(); kameraAufSchnitt(); }),
        zustand.schnitt !== 'aus' ? [regler('Lage des Schnitts', zustand.schnittLage, 0.05, 0.95, 0.01, (v, fertig) => { zustand.schnittLage = v; neuBauen(false, fertig); if (!fertig) kameraAufSchnitt(); }),
          hinweis('Der Schnitt zeigt: ' + pool.aufbau.schichten.join(' · '))] : '']
      : hinweis('Einen Schnitt gibt es bei Systemstein-, Kompakt- und Polypropylen-Becken.'),
    auswahl('Qualität', [{ wert: 'niedrig', text: 'Niedrig (schnell)' }, { wert: 'mittel', text: 'Mittel' }, { wert: 'hoch', text: 'Hoch (Standard)' }, { wert: 'ultra', text: 'Ultra (sehr scharf, bewegtes Wasser)' }], qualitaet, (v) => { setzeQualitaet(v); }),
    hinweis(zustand.umgebung === 'foto' ? 'Bedienung: Zum Verschieben oben rechts „Pool verschieben“ antippen (oder Umschalt gedrückt halten), dann ziehen; dabei dreht das Mausrad den Pool.' : 'Bedienung: Ziehen = drehen, Mausrad oder zwei Finger = zoomen, rechte Maustaste oder zwei Finger ziehen = verschieben.')));

  // --- Ergebnis festhalten (Phase 4) ---
  const projekt = el('input', { type: 'text', id: 'projekt', maxLength: 80, value: zustand.projekt, placeholder: 'z. B. Familie Muster' });
  projekt.addEventListener('input', () => { zustand.projekt = projekt.value; });
  const knopf = (text, fn) => { const b = el('button', { type: 'button', className: 'knopf', textContent: text }); b.addEventListener('click', fn); return b; };
  root.append(abschnitt(['Ergebnis festhalten', 'Drucken · Bild · 3D-Datei · Speichern'],
    el('label', { htmlFor: 'projekt', textContent: 'Kunde / Projekt (Name oder Kundennummer – für Dateiname und Zusammenfassung)' }), projekt,
    el('div', { className: 'knoepfe' },
      knopf('Zusammenfassung drucken / als PDF', zusammenfassungDrucken),
      knopf('Screenshot speichern (PNG)', screenshotSpeichern),
      knopf('3D-Modell exportieren (GLB)', glbSpeichern),
      knopf(ki.bilder.length ? 'Projekt speichern (mit Gartenfotos)' : 'Projekt speichern', projektSpeichern),
      knopf('Projekt öffnen …', () => $('projekt-datei').click()),
      knopf('Nur Konfiguration speichern (ohne Fotos)', konfigurationSpeichern)),
    hinweis('Alles bleibt auf diesem Rechner: Die Dateien werden direkt gespeichert, nichts wird hochgeladen. '
      + 'Die Projektdatei enthält Konfiguration, Gartenfotos und alles Berechnete – beim Öffnen muss nichts neu gerechnet werden. '
      + 'Weil darin Fotos des Kunden (und ggf. der GPS-Standort) stecken: nur auf Firmenrechnern ablegen und löschen, wenn sie nicht mehr gebraucht wird.'),
    el('p', { className: 'version', textContent: `poolmaris Pool-Konfigurator · Version ${VERSION}` })));

  panel.scrollTop = scroll;
}

/** Bedienelemente für den Kundengarten 3D: Fotos verwalten, Projektion, Boden, Licht. */
function gartenBedienung() {
  const p = zustand.garten, bilder = gartenBilder();
  const r = (label, key, min, max, schritt) => regler(label, p[key], min, max, schritt, (v, fertig) => { p[key] = v; neuBauen(false, fertig); });
  const hinzu = el('button', { type: 'button', className: 'knopf', textContent: bilder.length ? 'Weitere Fotos hinzufügen …' : 'Gartenfotos laden (1–4 oder 360°-Panorama) …', disabled: bilder.length >= 4 });
  hinzu.addEventListener('click', () => $('garten-dateien').click());
  const liste = bilder.map((b, i) => {
    const sel = el('select', {}); RICHTUNGEN.forEach((x) => sel.add(new Option(x.text, x.wert)));
    sel.value = b.richtung; sel.disabled = b.panorama;
    sel.addEventListener('change', () => { bildRichtung(i, +sel.value); neuBauen(); });
    const weg = el('button', { type: 'button', className: 'knopf hell klein', textContent: 'Entfernen' });
    weg.addEventListener('click', () => { bildEntfernen(i); neuBauen(); });
    const vorschau = el('img', { src: b.img.src, alt: b.name, className: 'vorschau' });
    return el('div', { className: 'bildzeile' }, vorschau, el('div', {}, el('span', { textContent: b.panorama ? '360°-Panorama' : 'Blickrichtung:' }), b.panorama ? '' : sel), weg);
  });
  const zurueck = el('button', { type: 'button', className: 'knopf hell', textContent: 'Einstellungen zurücksetzen' });
  zurueck.addEventListener('click', () => { zustand.garten = { ...GARTEN_STANDARD }; neuBauen(); });
  return [
    el('div', { className: 'knoepfe' }, hinzu), ...liste,
    hinweis(bilder.length
      ? 'Die Fotos bleiben nur auf diesem Rechner. Sie werden nicht hochgeladen und nicht mit der Konfiguration gespeichert.'
      : 'So fotografieren: am späteren Pool-Standort stehen, Handy auf Augenhöhe und gerade halten, dann ein 360°-Panorama oder je ein Querformat-Foto nach vorn, rechts, hinten und links.'),
    bilder.length ? [
      el('h3', { textContent: 'Fotos einpassen' }),
      bilder.some((b) => b.panorama) ? '' : r('Bildwinkel der Fotos (°)', 'bildwinkel', 35, 120, 1),
      r('Horizont im Foto (oben → unten)', 'horizont', 0.2, 0.8, 0.01),
      r('Drehung der Umgebung (°)', 'drehung', -180, 180, 1),
      r('Aufnahmehöhe (m)', 'hoehe', 0.8, 4, 0.05),
      r('Entfernung der Umgebung (m)', 'radius', 12, 80, 1),
      el('h3', { textContent: 'Boden um den Pool' }),
      auswahl('Belag', [{ wert: 'rasen', text: 'Rasen' }, { wert: 'pflaster', text: 'Pflaster' }, { wert: 'kies', text: 'Kies' }, { wert: 'foto', text: 'Nur Foto (kein eigener Belag)' }], p.boden, (v) => { p.boden = v; neuBauen(); }),
      p.boden !== 'foto' ? r('Größe der Fläche (m)', 'bodenRadius', 4, 25, 0.5) : '',
      el('h3', { textContent: 'Licht passend zu den Fotos' }),
      r('Sonnenrichtung (°)', 'sonneRichtung', 0, 360, 1),
      r('Sonnenhöhe (°)', 'sonneHoehe', 5, 85, 1),
      r('Helligkeit', 'helligkeit', 0.4, 1.6, 0.02),
      unterEnde(), el('div', { className: 'knoepfe' }, zurueck),
    ] : '',
  ];
}
$('garten-dateien').addEventListener('change', async (e) => {
  const dateien = [...e.target.files]; e.target.value = '';
  if (!dateien.length) return;
  try {
    const n = await bilderHinzu(dateien);
    zustand.umgebung = 'garten3d';
    neuBauen(true); groesseAnpassen();
    zeigeMeldung(n ? `${n} Foto(s) geladen. Mit der Maus umschauen; unter „Garten & Ansicht“ Blickrichtung, Horizont und Drehung anpassen.` : 'Es können höchstens 4 Fotos geladen werden.');
  } catch (err) { zeigeMeldung(err.message); }
});

/** Bedienelemente des Foto-Modus: Foto laden, Kamera an das Foto anpassen, Pool drehen, Sonne und Helligkeit. */
function fotoBedienung() {
  const f = zustand.foto;
  const r = (label, key, min, max, schritt) => regler(label, f[key], min, max, schritt, (v, fertig) => { f[key] = v; neuBauen(false, fertig); });
  const knopf = el('button', { type: 'button', className: 'knopf', textContent: fotoBild() ? 'Anderes Gartenfoto laden …' : 'Gartenfoto laden …' });
  knopf.addEventListener('click', () => $('foto-datei').click());
  const zurueck = el('button', { type: 'button', className: 'knopf hell', textContent: 'Einstellungen zurücksetzen' });
  zurueck.addEventListener('click', () => { zustand.foto = { ...FOTO_STANDARD }; neuBauen(); });
  return [
    el('div', { className: 'knoepfe' }, knopf),
    hinweis(fotoBild() ? 'Das Foto bleibt nur auf diesem Rechner. Es wird nicht hochgeladen und nicht mit der Konfiguration gespeichert.' : 'Noch kein Foto geladen. Am besten ein Querformat-Foto aus Augenhöhe, auf dem der Platz für den Pool gut zu sehen ist.'),
    el('h3', { textContent: 'Kamera an das Foto anpassen' }),
    r('Kamerahöhe (m)', 'hoehe', 0.5, 6, 0.05),
    r('Neigung nach unten (°)', 'neigung', 0, 70, 0.5),
    r('Bildwinkel (°)', 'bildwinkel', 25, 90, 0.5),
    hinweis('Tipp: Handyfotos haben meist 45 bis 55° Bildwinkel. Stimmt die Perspektive, sehen die Beckenkanten parallel zu Wegen, Zäunen oder Terrassen aus.'),
    el('h3', { textContent: 'Pool im Foto' }),
    r('Drehung des Pools (°)', 'drehung', -180, 180, 1),
    r('Entfernung (m)', 'z', -40, -2, 0.1),
    r('Seitlich (m)', 'x', -20, 20, 0.1),
    el('h3', { textContent: 'Licht passend zum Foto' }),
    r('Sonnenrichtung (°)', 'sonneRichtung', 0, 360, 1),
    r('Sonnenhöhe (°)', 'sonneHoehe', 5, 85, 1),
    r('Helligkeit', 'helligkeit', 0.4, 1.6, 0.02),
    r('Schattenstärke', 'schatten', 0, 0.9, 0.02),
    unterEnde(), el('div', { className: 'knoepfe' }, zurueck),
  ];
}

// Pool im Foto mit Maus/Finger verschieben (Schnitt mit der Bodenebene), Mausrad dreht den Pool
const bodenEbene = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), strahl = new THREE.Raycaster();
// Verschiebemodus: Beim Umschauen soll nichts aus Versehen wandern. Zwei getrennte Wege:
//  - „Pool verschieben“ (Knopf im Bild oder Umschalt) bewegt den Pool selbst – aus jeder Ansicht, für alle Bilder.
//  - „Nur dieses Bild verschieben“ (KI-Garten mit mehreren Fotos, Klappe „Lageplan der Fotos“) rückt den Pool nur im
//    gerade gezeigten Foto zurecht; in den anderen Fotos bleibt er, wo er ist.
let verschiebeModus = false, nurBildModus = false;
const kiAnsichtName = (i) => (i === 0 ? 'Hauptfoto' : `Ansicht ${i + 1}`);
const darfVerschieben = (e) => verschiebeModus || e.shiftKey;
function verschiebeKnopf() {
  const k = $('verschieben'), moeglich = zustand.umgebung === 'foto' || kiAktiv();
  if (!moeglich) verschiebeModus = false;
  if (!(kiAktiv() && ki.bilder.length > 1)) nurBildModus = false;
  const an = verschiebeModus || nurBildModus;
  k.hidden = !moeglich;
  k.setAttribute('aria-pressed', String(an));
  k.textContent = nurBildModus ? `✓ Nur „${kiAnsichtName(kiFotoIndex)}“ – beenden` : an ? '✓ Verschieben beenden' : '✥ Pool verschieben';
  k.classList.toggle('nur-bild', nurBildModus);
  canvas.classList.toggle('verschieben', an);
}
/** Verschiebemodi umschalten (nie beide gleichzeitig) und Anzeige nachziehen. */
function verschiebenSchalten(allgemein, nurBild) {
  verschiebeModus = allgemein; nurBildModus = nurBild;
  verschiebeKnopf();
  if (zustand.umgebung === 'ki') zeichnePanel();
}
/** Kurz auf den Knopf aufmerksam machen, wenn jemand ohne Verschiebemodus am Pool zieht. */
function verschiebeKnopfZeigen() {
  const k = $('verschieben');
  k.classList.remove('pulsieren'); void k.offsetWidth; k.classList.add('pulsieren');
}
$('verschieben').addEventListener('click', () => verschiebenSchalten(!(verschiebeModus || nurBildModus), false));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (verschiebeModus || nurBildModus)) verschiebenSchalten(false, false); });

let ziehen = null;
function bodenPunkt(e) {
  const r = canvas.getBoundingClientRect();
  strahl.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  return strahl.ray.intersectPlane(bodenEbene, new THREE.Vector3());
}
canvas.addEventListener('pointerdown', (e) => {
  if (zustand.umgebung === 'ki' && kiAktiv() && e.button === 0) { // im KI-Garten: messen oder Pool anfassen und verschieben
    const r = canvas.getBoundingClientRect();
    strahl.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    if (ki.messen?.aktiv) {
      const treffer = strahl.intersectObjects(kiGelaendeMeshes(), false)[0];
      if (treffer) { const pts = ki.messen.punkte; if (pts.length >= 2) pts.length = 0; pts.push(treffer.point.clone()); messAnzeigen(); if (pts.length === 2) zeichnePanel(); }
      e.stopImmediatePropagation(); return;
    }
    const ziele = [szene.pool, szene.rand].filter(Boolean);
    if (!strahl.intersectObjects(ziele, true).length) return;
    if (!nurBildModus && !darfVerschieben(e)) { verschiebeKnopfZeigen(); return; } // ohne Verschiebemodus: nur umschauen
    const p = bodenPunkt(e); if (!p) return;
    ziehen = nurBildModus ? { ki: true, ausrichten: true, i: kiFotoIndex, letzter: p.clone() } : { dx: zustand.ki.x - p.x, dz: zustand.ki.z - p.z, ki: true };
    e.stopImmediatePropagation(); // Kamerasteuerung bekommt diesen Klick nicht (sonst dreht sich die Ansicht mit)
    controls.enabled = false; canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (zustand.umgebung !== 'foto') return;
  if (!darfVerschieben(e)) { verschiebeKnopfZeigen(); return; }
  const p = bodenPunkt(e); if (!p) return;
  ziehen = { dx: zustand.foto.x - p.x, dz: zustand.foto.z - p.z };
  canvas.setPointerCapture(e.pointerId);
}, { capture: true }); // capture: vor der Kamerasteuerung
canvas.addEventListener('pointermove', (e) => {
  if (!ziehen) return;
  const p = bodenPunkt(e); if (!p) return;
  if (ziehen.ausrichten) {
    // Nur dieses Bild: Der Pool soll unter den Finger – dafür werden Foto UND Kamera gegenläufig verschoben,
    // die Ansicht bleibt gleich, der Pool rutscht in diesem Foto an die richtige Stelle.
    const d = new THREE.Vector3().subVectors(ziehen.letzter, p); d.y = 0;
    if (d.length() > 0.5) d.setLength(0.5); // pro Bewegung höchstens 0,5 m (flache Sichtstrahlen am Horizont treffen sonst sehr weit weg)
    if (ziehen.i === 0) { // Hauptfoto ist der feste Bezugspunkt: stattdessen Pool und alle anderen Fotos gemeinsam verschieben
      zustand.ki.x -= d.x; zustand.ki.z -= d.z;
      ki.bilder.slice(1).forEach((b) => { b.pos = { x: b.pos.x - d.x, z: b.pos.z - d.z }; b.quelle = 'ausgerichtet'; });
      ziehen.letzter.sub(d);
      neuBauen(false, false); return;
    }
    const b = ki.bilder[ziehen.i];
    b.pos = { x: b.pos.x + d.x, z: b.pos.z + d.z }; b.quelle = 'ausgerichtet';
    camera.position.add(d); controls.target.add(d); camera.lookAt(controls.target); camera.updateMatrixWorld(); // sofort, sonst rechnet der nächste Schritt mit der alten Lage
    ziehen.letzter = p.clone().add(d);
    kiLageAnwenden(); kiGrenzen(); rendern(); return;
  } else if (ziehen.ki) {
    zustand.ki.x = THREE.MathUtils.clamp(p.x + ziehen.dx, -30, 30);
    zustand.ki.z = THREE.MathUtils.clamp(p.z + ziehen.dz, -60, kiZMax());
  } else {
    zustand.foto.x = THREE.MathUtils.clamp(p.x + ziehen.dx, -20, 20);
    zustand.foto.z = THREE.MathUtils.clamp(p.z + ziehen.dz, -40, -2);
  }
  neuBauen(false, false);
});
const ziehenEnde = () => { if (ziehen) { const war = ziehen.ki, aus = ziehen.ausrichten; ziehen = null; if (war) controls.enabled = true; if (aus) { ki.envSchluessel = ''; neuBauen(); } zeichnePanel(); } };
canvas.addEventListener('pointerup', ziehenEnde);
canvas.addEventListener('pointercancel', ziehenEnde);
canvas.addEventListener('wheel', (e) => {
  if (zustand.umgebung === 'ki' && e.shiftKey && nurBildModus && kiFotoIndex > 0 && ki.bilder[kiFotoIndex]) { // nur dieses Bild: Blickrichtung des Fotos fein drehen
    e.preventDefault(); e.stopImmediatePropagation();
    const b = ki.bilder[kiFotoIndex], dw = Math.sign(e.deltaY || e.deltaX) * 0.5;
    b.yaw += dw; b.quelle = 'ausgerichtet';
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(-dw));
    controls.target.sub(camera.position).applyQuaternion(q).add(camera.position); camera.lookAt(controls.target); camera.updateMatrixWorld();
    kiLageAnwenden(); kiGrenzen(); rendern(); clearTimeout(canvas._t); canvas._t = setTimeout(() => { ki.envSchluessel = ''; neuBauen(); }, 400);
    return;
  }
  if (zustand.umgebung === 'ki' && e.shiftKey) { // Umschalt + Mausrad dreht den Pool im KI-Garten
    e.preventDefault(); e.stopImmediatePropagation();
    zustand.ki.drehung = ((zustand.ki.drehung + Math.sign(e.deltaY || e.deltaX) * 3 + 540) % 360) - 180;
    neuBauen(false, false); clearTimeout(canvas._t); canvas._t = setTimeout(zeichnePanel, 300);
    return;
  }
  if (zustand.umgebung !== 'foto') return;
  e.preventDefault();
  if (!darfVerschieben(e)) { verschiebeKnopfZeigen(); return; }
  zustand.foto.drehung = ((zustand.foto.drehung + Math.sign(e.deltaY || e.deltaX) * 3 + 540) % 360) - 180;
  neuBauen(false, false); clearTimeout(canvas._t); canvas._t = setTimeout(zeichnePanel, 300);
}, { passive: false, capture: true }); // capture: vor dem Zoom der Kamerasteuerung

// Foto-Datei auswählen
$('foto-datei').addEventListener('change', async (e) => {
  const d = e.target.files[0]; e.target.value = '';
  if (!d) return;
  try {
    const img = await fotoLaden(d);
    $('foto-bild').src = img.src;
    zustand.umgebung = 'foto';
    neuBauen(); groesseAnpassen();
    zeigeMeldung('Gartenfoto geladen. Jetzt Kamerahöhe, Neigung und Bildwinkel anpassen und mit „Pool verschieben“ (oben rechts) auf die gewünschte Stelle ziehen.');
  } catch (err) { zeigeMeldung(err.message); }
});

/**
 * Lageplan (Draufsicht): Standort und Blickrichtung jedes Fotos als Punkt mit Blickkegel, dazu der Pool.
 * Punkt ziehen = Standort verschieben, Griff am Kegel ziehen = Blickrichtung drehen, Pool ziehen = Pool verschieben.
 */
const FOTO_FARBEN = ['#1f7fc4', '#e2730b', '#2a9d4b', '#b23a8f'];
function lageplanBlock() {
  const c = el('canvas', { className: 'lageplan', width: 560, height: 420 });
  const anzeige = { mass: 1, mx: 0, mz: 0 };
  const W = c.width, H = c.height;
  const welt2bild = (x, z) => [W / 2 + (x - anzeige.mx) * anzeige.mass, H / 2 + (z - anzeige.mz) * anzeige.mass];
  const bild2welt = (px, py) => [anzeige.mx + (px - W / 2) / anzeige.mass, anzeige.mz + (py - H / 2) / anzeige.mass];
  // Größen in Bildschirm-Pixeln (CSS): Das Canvas wird in der Seitenleiste verkleinert angezeigt, deshalb rechnen
  // Griffe und Anfass-Bereiche mit dem tatsächlichen Anzeigemaßstab – sonst wären sie real nur ca. 5 px groß.
  const css = () => W / (c.getBoundingClientRect().width || W);                      // Canvas-Pixel je CSS-Pixel
  const GRIFF_ABSTAND = 48, GREIF_RADIUS = 22;                                         // CSS-Pixel (Finger: ca. 44 px)
  // Richtungs-Griff in festem Bildschirm-Abstand vom Standort: liegt nie auf dem Standort, egal wie groß der Plan ist
  const griff = (b) => { const y = THREE.MathUtils.degToRad(b.yaw), l = (GRIFF_ABSTAND * css()) / anzeige.mass; return [b.pos.x + Math.sin(y) * l, b.pos.z - Math.cos(y) * l]; };
  const einpassen = () => { // Ausschnitt so wählen, dass Standorte, Griffe und Pool hineinpassen
    const pts = ki.bilder.map((b) => [b.pos.x, b.pos.z]); pts.push([zustand.ki.x, zustand.ki.z ?? -6]);
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]), rand = 2 * (GRIFF_ABSTAND + GREIF_RADIUS) * css();
    anzeige.mx = (Math.min(...xs) + Math.max(...xs)) / 2; anzeige.mz = (Math.min(...zs) + Math.max(...zs)) / 2;
    anzeige.mass = Math.min((W - rand) / Math.max(Math.max(...xs) - Math.min(...xs) + 6, 8), (H - rand) / Math.max(Math.max(...zs) - Math.min(...zs) + 6, 8));
  };
  const zeichnen = () => {
    const g = c.getContext('2d'), k = css(); g.clearRect(0, 0, W, H); g.fillStyle = '#eef3e8'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(0,0,0,.07)'; g.lineWidth = 1;                               // 1-m-Raster
    const [x0, z0] = bild2welt(0, 0), [x1, z1] = bild2welt(W, H);
    for (let x = Math.ceil(x0); x <= x1; x++) { const [px] = welt2bild(x, 0); g.beginPath(); g.moveTo(px, 0); g.lineTo(px, H); g.stroke(); }
    for (let z = Math.ceil(z0); z <= z1; z++) { const [, py] = welt2bild(0, z); g.beginPath(); g.moveTo(0, py); g.lineTo(W, py); g.stroke(); }
    // Pool
    const pool = poolDaten(), m = masse(pool, pool.groessen[zustand.groesseIdx]), dr = THREE.MathUtils.degToRad(zustand.ki.drehung);
    g.save(); const [ppx, ppy] = welt2bild(zustand.ki.x, zustand.ki.z ?? -6); g.translate(ppx, ppy); g.rotate(dr);
    g.fillStyle = 'rgba(46,159,216,.75)'; g.strokeStyle = '#0e4f80'; g.lineWidth = 2 * k;
    g.beginPath(); g.roundRect(-m.L / 2 * anzeige.mass, -m.B / 2 * anzeige.mass, m.L * anzeige.mass, m.B * anzeige.mass, m.form === 'rechteck' ? 2 : m.B / 2 * anzeige.mass); g.fill(); g.stroke(); g.restore();
    // Fotos: Blickkegel, Standort, Griff – das gezeigte Foto zuletzt (liegt oben, wird beim Anfassen bevorzugt)
    const reihe = ki.bilder.map((b, i) => i).filter((i) => i !== kiFotoIndex); if (ki.bilder[kiFotoIndex]) reihe.push(kiFotoIndex);
    for (const i of reihe) {
      const b = ki.bilder[i], [px, py] = welt2bild(b.pos.x, b.pos.z), y = THREE.MathUtils.degToRad(b.yaw), hw = THREE.MathUtils.degToRad(kiBildwinkel(b) / 2);
      const l = Math.max(7 * anzeige.mass, (GRIFF_ABSTAND + 20) * k), aktiv = i === kiFotoIndex;
      g.fillStyle = FOTO_FARBEN[i] + (aktiv ? '55' : '26'); g.strokeStyle = FOTO_FARBEN[i]; g.lineWidth = (aktiv ? 2.5 : 1.5) * k;
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.sin(y - hw) * l, py - Math.cos(y - hw) * l); g.lineTo(px + Math.sin(y + hw) * l, py - Math.cos(y + hw) * l); g.closePath(); g.fill(); g.stroke();
      const [gx, gy] = welt2bild(...griff(b));
      g.beginPath(); g.moveTo(px, py); g.lineTo(gx, gy); g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(gx, gy, 9 * k, 0, 7); g.fill(); g.stroke();          // Griff: Richtung
      g.fillStyle = FOTO_FARBEN[i]; g.beginPath(); g.arc(px, py, 11 * k, 0, 7); g.fill();              // Standort
      if (aktiv) { g.strokeStyle = '#1d2330'; g.lineWidth = 2 * k; g.stroke(); }
      g.fillStyle = '#fff'; g.font = `bold ${Math.round(12 * k)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), px, py + 0.5);
    }
    g.fillStyle = '#5a6b77'; g.font = `${Math.round(11 * k)}px system-ui`; g.textAlign = 'left'; g.fillText('1 Kästchen = 1 m · Punkt antippen = diese Ansicht', 8, H - 8);
  };
  /** Was liegt unter dem Finger? Das nächste Ziel gewinnt; bei Gleichstand das gezeigte Foto. Sonst der Pool (Fläche + Rand). */
  const treffer = (px, py) => {
    const r = GREIF_RADIUS * css(), kandidaten = [];
    ki.bilder.forEach((b, i) => {
      for (const [art, [x, z]] of [['richtung', griff(b)], ['standort', [b.pos.x, b.pos.z]]]) {
        const [qx, qy] = welt2bild(x, z), d = Math.hypot(qx - px, qy - py);
        if (d < r) kandidaten.push({ art, i, d: d - (i === kiFotoIndex ? 3 * css() : 0) });
      }
    });
    if (kandidaten.length) return kandidaten.sort((a, b) => a.d - b.d)[0];
    const pool = poolDaten(), m = masse(pool, pool.groessen[zustand.groesseIdx]), dr = THREE.MathUtils.degToRad(zustand.ki.drehung);
    const [wx, wz] = bild2welt(px, py), dx = wx - zustand.ki.x, dz = wz - (zustand.ki.z ?? -6);
    const lx = dx * Math.cos(dr) + dz * Math.sin(dr), lz = -dx * Math.sin(dr) + dz * Math.cos(dr), rw = r / anzeige.mass;
    return Math.abs(lx) < m.L / 2 + rw && Math.abs(lz) < m.B / 2 + rw ? { art: 'pool' } : null;
  };
  let ziehen = null;
  const punkt = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)]; };
  c.addEventListener('pointerdown', (e) => {
    const [px, py] = punkt(e);
    ziehen = treffer(px, py);
    if (ziehen) {
      // Versatz zwischen Finger und Punkt merken: Der Punkt springt beim Greifen nicht unter den Finger
      const [wx, wz] = bild2welt(px, py), b = ki.bilder[ziehen.i];
      ziehen.versatz = ziehen.art === 'pool' ? [zustand.ki.x - wx, (zustand.ki.z ?? -6) - wz] : ziehen.art === 'standort' ? [b.pos.x - wx, b.pos.z - wz] : [0, 0];
      ziehen.start = [px, py]; ziehen.bewegt = false; lageplanZieht = true; c.setPointerCapture(e.pointerId); e.preventDefault(); }
  });
  c.addEventListener('pointermove', (e) => {
    if (!ziehen) { c.style.cursor = treffer(...punkt(e)) ? 'grab' : 'default'; return; }
    const [px, py] = punkt(e);
    if (!ziehen.bewegt && Math.hypot(px - ziehen.start[0], py - ziehen.start[1]) < 4 * css()) return; // kleines Zittern ist noch kein Ziehen
    ziehen.bewegt = true; c.style.cursor = 'grabbing';
    const [wx, wz] = bild2welt(px, py), x = wx + ziehen.versatz[0], z = wz + ziehen.versatz[1]; // Maßstab bleibt beim Ziehen fest
    if (ziehen.art === 'pool') { zustand.ki.x = x; zustand.ki.z = z; }
    else { const b = ki.bilder[ziehen.i];
      if (ziehen.art === 'standort') b.pos = { x, z };
      else b.yaw = THREE.MathUtils.radToDeg(Math.atan2(x - b.pos.x, -(z - b.pos.z)));
      b.quelle = 'hand'; }
    neuBauen(false, false); kiLageAnwenden();
    zeichnen();
  });
  const ende = () => {
    if (!ziehen) return;
    const z = ziehen; ziehen = null; c.style.cursor = ''; lageplanZieht = false;
    if (!z.bewegt) { // Antippen: zu diesem Foto
      if (z.art !== 'pool' && z.i !== kiFotoIndex) { kiFotoansicht(z.i, false); zeichnen(); }
      if (panelNachholen) { panelNachholen = false; zeichnePanel(); }
      return;
    }
    panelNachholen = false; ki.envSchluessel = ''; neuBauen();                         // danach neu einpassen (Panel wird neu gezeichnet)
  };
  c.addEventListener('pointerup', ende); c.addEventListener('pointercancel', ende);
  einpassen(); zeichnen();
  // Erst nach dem Einfügen in die Seite ist die Anzeigegröße bekannt: dann Griffe und Schrift passend neu berechnen
  requestAnimationFrame(() => { if (!ziehen) { einpassen(); zeichnen(); } });
  const gps = ki.bilder.every((b) => b.exif?.lat !== undefined && b.exif?.richtung !== undefined);
  const zurueck = el('button', { type: 'button', className: 'knopf hell', textContent: 'Lage wieder aus GPS und Kompass', disabled: !gps });
  zurueck.addEventListener('click', () => { kiLageAusFotodaten(); ki.bilder.forEach((b) => { b.abgleich = null; b.raumKamera = null; }); ki.envSchluessel = ''; neuBauen(); });
  const automatisch = el('button', { type: 'button', className: 'knopf', textContent: 'Fotos automatisch verknüpfen' });
  automatisch.addEventListener('click', async () => {
    automatisch.disabled = true;
    if (kiRaumDa && !kiGenau) { kiGenau = true; zeichnePanel(); }               // Desktop-App: mit dem Raum-Modell (genau)
    await kiVerknuepfen(true, true);
    if (kiGenau) await kiVerdecktesFuellen();
    zeichnePanel();
  });
  const grad = (w) => w.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + '°';
  const stand = ki.bilder.slice(1).filter((b) => b.abgleich).map((b) => `Foto ${ki.bilder.indexOf(b) + 1}: ${b.abgleich.art === 'raum'
    ? (b.abgleich.sicher && b.abgleich.standort === false
      ? `Richtung räumlich eingeordnet (Kontrolle ${grad(b.abgleich.pruef)}), ${b.quelle === 'gps' ? 'Standort aus GPS (Raum-Modell dort unsicher)' : `Standort unsicher (Kamerahöhen passen nicht zusammen) – nur Startwert, bitte im Lageplan prüfen${b.quelle === 'raum' ? '' : ' (von Hand verändert)'}`}`
      : b.abgleich.sicher ? `räumlich eingeordnet (Kontrolle ${grad(b.abgleich.pruef)})${b.quelle === 'raum' ? '' : ', danach von Hand verändert'}`
      : `Raum-Modell unsicher (Kontrolle ${grad(b.abgleich.pruef)}) – Lage ist nur ein Startwert, bitte einstellen`)
    : b.abgleich.sicher ? `automatisch angelegt (${Math.round(b.abgleich.guete * 100)} % Übereinstimmung)` : 'keine eindeutige Übereinstimmung – Lage aus GPS/Hand'}`);
  const ansicht = kiAnsichtName(kiFotoIndex);
  const nurBild = el('button', { type: 'button', className: 'knopf' + (nurBildModus ? '' : ' hell'), textContent: nurBildModus ? `✓ Nur „${ansicht}“ – beenden` : `✥ Nur „${ansicht}“ verschieben` });
  nurBild.addEventListener('click', () => {
    const an = !nurBildModus;
    verschiebenSchalten(false, an);
    if (an && !zustand.ki.freiUmschauen) kiFotoansicht(kiFotoIndex); // zum Zurechtrücken genau auf das Foto schauen
  });
  return [
    el('h3', { textContent: 'Lageplan der Fotos' }),
    el('div', { className: 'knoepfe' }, nurBild),
    hinweis(nurBildModus ? `Aktiv: Den Pool im Bild ziehen verschiebt ihn nur in „${ansicht}“, die anderen Bilder bleiben unverändert.${kiFotoIndex ? ' Umschalt + Mausrad dreht dieses Bild.' : ''}`
      : 'Passt der Pool in einem Bild nicht genau: unten im Bild diese Ansicht wählen, hier einschalten und den Pool zurechtziehen.'),
    hinweis(gps ? (kiRaumDa && kiGenau ? 'Standorte und Blickrichtungen ordnet das Raum-Modell aus dem Bildinhalt ein; GPS und Kompass (auf ca. 2–5 m bzw. 5–10° genau) gelten nur, wo das Modell unsicher ist.' : `Standorte und Blickrichtungen kommen aus GPS und Kompass der Fotos (auf ca. 2–5 m bzw. 5–10° genau).${kiRaumDa ? ' Genauer: „Fotos automatisch verknüpfen“ ordnet sie mit dem Raum-Modell ein (einige Minuten).' : ''}`) + ' Zum Feinjustieren: farbigen Punkt ziehen = Standort, weißen Griff ziehen = Blickrichtung, Pool ziehen = verschieben.'
      : `Die Fotos haben keine GPS-/Kompassdaten. „Fotos automatisch verknüpfen“ ${kiRaumDa ? 'ordnet die Fotos mit dem Raum-Modell aus dem Bildinhalt ein (einige Minuten)' : 'versucht, die Lage aus gemeinsamen Hecken, Wänden und Bäumen zu finden (oft ungenau – Ergebnis prüfen)'}. Sonst Standort (farbiger Punkt) und Blickrichtung (weißer Griff) so ziehen, wie die Fotos aufgenommen wurden.`),
    c, el('div', { className: 'knoepfe' }, automatisch, zurueck),
    stand.length ? hinweis(stand.join(' · ')) : '',
  ];
}

/**
 * Schnell/Genau umschalten (nur wenn das Raum-Modell da ist, also in der Desktop-App).
 * „Genau berechnen“ rechnet die schon geladenen Fotos nach: Raum-Modell + KI-Füllen – Fotos müssen nicht neu geladen werden.
 */
function kiModusTeil(knopf) {
  if (!kiRaumDa) return '';
  if (kiGenau) return hinweis('Genau-Modus: Fotos werden mit dem Raum-Modell eingeordnet, verdeckte Bereiche mit KI ergänzt (einige Minuten).');
  const genau = knopf('Genau berechnen (einige Minuten)', async () => {
    kiGenau = true; genau.disabled = true; zeichnePanel();
    const nr = kiLadeNr, ueberholt = () => nr !== kiLadeNr; // während der Rechnung andere Fotos/Projekt geladen: nichts mehr melden
    try {
      const auto = ki.bilder.length > 1 ? await kiVerknuepfen(false, true) : 0;
      if (ueberholt()) return;
      zeigeMeldung((auto ? `${auto} Foto(s) mit dem Raum-Modell eingeordnet. ` : '') + 'Verdeckte Bereiche werden jetzt noch mit KI ergänzt …');
      const gefuellt = await kiVerdecktesFuellen();
      if (ueberholt()) return;
      zeigeMeldung('Genau berechnet' + (auto ? `: ${auto} Foto(s) räumlich eingeordnet` : '') + (gefuellt ? ', verdeckte Bereiche mit KI ergänzt' : '') + '.');
    } catch (err) { if (ueberholt()) return; console.error(err); zeigeMeldung('Die genaue Berechnung ist fehlgeschlagen: ' + (err.message || err)); }
    zeichnePanel();
  });
  return el('div', {}, hinweis('Schnell-Modus: Lage der Fotos grob (GPS/Kompass oder gemeinsame Merkmale), verdeckte Bereiche einfach gefüllt.'), el('div', { className: 'knoepfe' }, genau));
}

/** Bedienelemente des KI-Gartens. */
function kiBedienung() {
  const p = zustand.ki, h = kiH();
  const r = (label, key, min, max, schritt, wert = p[key]) => regler(label, wert, min, max, schritt, (v, fertig) => { p[key] = v; neuBauen(false, fertig); });
  const knopf = (text, fn, hell = false) => { const b = el('button', { type: 'button', className: 'knopf' + (hell ? ' hell' : ''), textContent: text }); b.addEventListener('click', fn); return b; };
  const auto = schalter('Horizont automatisch erkennen', p.horizontAuto, (v) => { p.horizontAuto = v; if (!v && h?.kalib) p.horizont = +h.kalib.horizont.toFixed(3); neuBauen(); });
  if (!h) return [
    el('div', { className: 'knoepfe' }, knopf('Gartenfoto(s) laden …', () => $('ki-datei').click()), knopf('Foto-Anleitung für Kunden (drucken)', () => window.open('anleitung.html', '_blank'), true)),
    hinweis('Ein Foto genügt: Querformat, aus Brusthöhe, mit dem Platz für den Pool und etwas Horizont. Für ein Rundum-Ergebnis vom selben Standpunkt weitere Fotos nach rechts, links und hinten aufnehmen (bis zu 4). Alles läuft lokal, ohne Internet.'),
  ];
  // Fotoliste: Vorschau, Blickrichtung, Ansicht, Entfernen
  const liste = ki.bilder.map((b, i) => {
    const vorschau = el('img', { src: b.url, alt: b.name, className: 'vorschau' });
    const info = el('div', {}, el('span', { textContent: i === 0 ? 'Hauptfoto' : `Foto ${i + 1}` }),
      el('span', { className: 'klein-info', textContent: b.exif?.f35 ? `${b.exif.f35} mm (KB) → ${komma(kiBildwinkel(b).toFixed(1))}°` : 'Bildwinkel: Regler' }));
    info.append(regler(`Kippung Foto ${i + 1} (°)`, b.kippung ?? 0, -15, 15, 0.5, (v, fertig) => { b.kippung = v; if (fertig) neuBauen(false, true); }));
    const knoepfe = el('div', { className: 'bild-knoepfe' }, knopf('Ansicht', () => kiFotoansicht(i, false), true), i > 0 ? knopf('Entfernen', () => { const lief = raumAbbrechen(); const [x] = ki.bilder.splice(i, 1); URL.revokeObjectURL(x.url); kiFotoIndex = 0; ki.schluessel = ''; neuBauen(); kiFotoansicht(0); if (lief) kiVerknuepfen(true); }, true) : '');
    return el('div', { className: 'bildzeile' }, vorschau, info, knoepfe);
  });
  const messen = ki.messen ?? (ki.messen = { aktiv: false, punkte: [] });
  const gemessen = messen.punkte.length === 2 ? messen.punkte[0].distanceTo(messen.punkte[1]) : null;
  const laengeFeld = el('input', { type: 'number', min: '0.1', step: '0.01', placeholder: 'z. B. 0,60', id: 'mess-laenge' });
  const massWarnung = el('div', { className: 'meldung', hidden: true });
  const messBlock = [
    el('h3', { textContent: 'Maßstab nachmessen (empfohlen)' }),
    hinweis('Zwei Punkte im Bild anklicken, deren echten Abstand du kennst – z. B. Kanten einer Terrassenplatte, Zaunfeld, Hauswandlänge. Danach die echte Länge eingeben: Der ganze Garten wird exakt darauf skaliert.'),
    el('div', { className: 'knoepfe' }, knopf(messen.aktiv ? 'Messen beenden' : 'Zwei Punkte anklicken', () => { messen.aktiv = !messen.aktiv; messen.punkte.length = 0; messAnzeigen(); zeichnePanel(); }, !messen.aktiv)), // beenden = Punkte ausblenden
    gemessen ? [hinweis(`Gemessen: ${komma(gemessen.toFixed(2))} m`), el('label', { htmlFor: 'mess-laenge', textContent: 'Echte Länge (m)' }), laengeFeld,
      el('div', { className: 'knoepfe' }, knopf('Maßstab übernehmen', () => {
        const echt = parseFloat(String(laengeFeld.value).replace(',', '.'));
        const ablehnen = (text) => { massWarnung.textContent = text; massWarnung.hidden = false; }; // direkt am Feld, nicht oben im Panel
        if (!(echt > 0)) { ablehnen('Bitte eine echte Länge in Metern eingeben.'); return; }
        if (gemessen < 0.05) { ablehnen('Die zwei Punkte liegen übereinander – bitte neu setzen.'); return; }
        const f = echt / gemessen, hoehe = p.hoehe * f, [min, max] = KI_HOEHE_PLAUSIBEL;
        if (!(hoehe >= min && hoehe <= max)) {
          ablehnen(`Nicht übernommen: Bei ${komma(String(echt))} m müsste die Kamera beim Fotografieren ${komma(hoehe.toFixed(hoehe < 10 ? 2 : 0))} m hoch gewesen sein. Bitte die Länge in Metern prüfen (60 cm = 0,6) oder die zwei Punkte neu setzen.`);
          return;
        }
        const abstand = Math.hypot(p.x, p.z ?? 0);
        kiMassstab(hoehe);
        const zurueckgesetzt = kiPoolVorKamera(abstand);
        messen.aktiv = false; messen.punkte.length = 0;                                   // Messpunkte nach dem Übernehmen ausblenden
        neuBauen(); messAnzeigen(); kiFotoansicht(kiFotoIndex);
        zeigeMeldung(`Maßstab übernommen: Faktor ${komma(f.toFixed(3))}, Kamerahöhe jetzt ${komma(p.hoehe.toFixed(2))} m.` + (zurueckgesetzt ? ' Der Pool wurde etwas nach hinten gesetzt, damit er ganz vor der Kamera bleibt.' : ''));
      })), massWarnung] : (messen.aktiv ? hinweis(messen.punkte.length ? 'Jetzt den zweiten Punkt anklicken.' : 'Ersten Punkt im Bild anklicken.') : ''),
  ];
  return [
    el('div', { className: 'knoepfe' }, knopf(ki.bilder.length < 4 ? 'Weiteres Foto hinzufügen …' : 'Maximal 4 Fotos', () => { if (ki.bilder.length < 4) $('ki-datei-weitere').click(); }),
      knopf('Neu beginnen (anderes Hauptfoto) …', () => $('ki-datei').click(), true), knopf('Foto-Anleitung für Kunden (drucken)', () => window.open('anleitung.html', '_blank'), true)),
    el('h3', { textContent: `Fotos (${ki.bilder.length})` }), ...liste, unterEnde(), kiModusTeil(knopf),
    hinweis(`Tiefe lokal berechnet (${ki.bilder.map((b) => komma((b.tiefe.ms / 1000).toFixed(1)) + ' s').join(', ')}). Die Fotos bleiben nur auf diesem Rechner.`),
    ki.bilder.length > 1
      ? hinweis('So geht’s: Oben rechts „Pool verschieben“ einschalten (oder Umschalt gedrückt halten) und den Pool ziehen – aus jeder Ansicht, es gilt für alle Bilder. Umschalt + Mausrad dreht ihn. Passt er nur in einem Bild nicht, hilft der Knopf in „Lageplan der Fotos“.')
      : hinweis('Bedienung: Ziehen im Bild = leicht umschauen, Mausrad = zoomen. Zum Verschieben oben rechts „Pool verschieben“ einschalten (oder Umschalt gedrückt halten) und den Pool ziehen. Umschalt + Mausrad dreht ihn.'),
    schalter('Freies Umschauen (für Profis, kann unsauber aussehen)', p.freiUmschauen, (v) => { p.freiUmschauen = v; kiGrenzen(); if (!v) kiFotoansicht(kiFotoIndex, false); }),
    ki.bilder.length > 1 ? lageplanBlock() : '',
    el('h3', { textContent: 'Pool im Garten' }),
    r('Drehung des Pools (°)', 'drehung', -180, 180, 1),
    r('Seitlich (m)', 'x', -30, 30, 0.1),
    r('Entfernung (m)', 'z', -60, kiZMax(), 0.1, p.z ?? -8),
    ...messBlock,
    el('h3', { textContent: 'Foto vermessen' }),
    regler('Kamerahöhe beim Fotografieren (m)', p.hoehe, 0.3, 12, 0.01, (v, fertig) => { kiMassstab(v); neuBauen(false, fertig); }),
    h.exif?.f35 ? hinweis(`Bildwinkel aus den Fotodaten: ${komma(kiBildwinkel(h).toFixed(1))}° (${h.exif.f35} mm Kleinbild${h.exif.modell ? ', ' + h.exif.modell : ''}).`) : r('Bildwinkel des Fotos (°)', 'bildwinkel', 35, 100, 0.5),
    auto,
    p.horizontAuto ? hinweis(h.kalib?.sicher ? `Erkannter Horizont: ${Math.round(h.kalib.horizont * 100)} % von oben (Boden sicher erkannt).` : 'Boden im Foto nicht sicher erkannt – Horizont geschätzt. Bitte „automatisch“ ausschalten und den Horizont von Hand einstellen.') : r('Horizont im Foto (oben → unten)', 'horizont', 0.05, 0.95, 0.005),
    r('Entfernungen strecken', 'tiefe', 0.5, 2, 0.02),
    el('h3', { textContent: 'Licht passend zum Foto' }),
    r('Sonnenrichtung (°)', 'sonneRichtung', 0, 360, 1),
    r('Sonnenhöhe (°)', 'sonneHoehe', 5, 85, 1),
    r('Helligkeit', 'helligkeit', 0.4, 1.6, 0.02),
    r('Schattenstärke', 'schatten', 0, 0.9, 0.02),
    unterEnde(),
    el('div', { className: 'knoepfe' }, knopf('Zur Ansicht des Hauptfotos', () => kiFotoansicht(0), true), knopf('Einstellungen zurücksetzen', () => { kiMassstab(KI_STANDARD.hoehe); zustand.ki = { ...KI_STANDARD, freiUmschauen: false }; neuBauen(true); }, true)),
    hinweis('Grenze: Fotos zeigen nur die Vorderseite der Dinge. Weit weggedreht erscheinen hinter Bäumen oder Hausecken aufgefüllte oder gestreckte Stellen. Mehr Fotos vom selben Standpunkt verbessern das Rundum-Ergebnis.'),
  ];
}

/** Ein Foto laden (HEIC nur, wo der Browser es kann), auf max. 4096 px verkleinern, Tiefe berechnen, Aufnahmedaten lesen. */
async function kiFotoVerarbeiten(d, nummer) {
  if (!d.type.startsWith('image/') && !istHeic(d)) throw new Error(`„${d.name}“ ist kein Bild.`);
  const roh = URL.createObjectURL(d);
  let url = roh, klein = null; // klein: verkleinerte Fassung sehr großer Fotos
  try {
    let img = await new Promise((ok, f) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => f(new Error(istHeic(d)
      ? `„${d.name}“ ist ein HEIC-Foto (iPhone). ${/Electron/.test(navigator.userAgent) ? 'Die App kann HEIC nicht öffnen – bitte' : 'Dieser Browser kann HEIC nicht öffnen – bitte Safari verwenden oder'} die Fotos als JPG speichern (iPhone: Einstellungen › Kamera › Formate › „Maximale Kompatibilität“).`
      : `„${d.name}“ konnte nicht geöffnet werden.`)); i.src = roh; });
    const max = 4096;
    if (Math.max(img.naturalWidth, img.naturalHeight) > max) { // sehr große Handyfotos verkleinern (Grafikspeicher, Rechenzeit)
      const f = max / Math.max(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      klein = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
      url = URL.createObjectURL(klein);
      URL.revokeObjectURL(roh);
      img = await new Promise((ok, f2) => { const i = new Image(); i.onload = () => ok(i); i.onerror = f2; i.src = url; });
    }
    const exif = await exifLesen(d);
    zeigeMeldung(`Foto ${nummer}: Die KI berechnet die Tiefe (lokal, einige Sekunden) …`);
    const rohTiefe = await tiefeSchaetzen(img, (t) => zeigeMeldung(`Foto ${nummer}: ${t}`));
    const tiefe = { ...tiefeVerfeinern(rohTiefe, img), ms: rohTiefe.ms };
    return { bild: img, url, datei: klein ?? d, name: d.name, exif, tiefe, yaw: 0, pos: { x: 0, z: 0 }, kippung: 0, kalib: null };
  } catch (err) { URL.revokeObjectURL(url); throw err; }
}
$('ki-datei').addEventListener('change', async (e) => { // neu beginnen: erstes Foto = Hauptfoto, weitere ausgewählte Fotos folgen
  const dateien = [...e.target.files].slice(0, 4); e.target.value = '';
  if (!dateien.length) return;
  const nr = ++kiLadeNr, ueberholt = () => nr !== kiLadeNr;
  try {
    const neu = [];
    for (let i = 0; i < dateien.length; i++) {
      neu.push(await kiFotoVerarbeiten(dateien[i], i + 1));
      if (ueberholt()) { neu.forEach((b) => URL.revokeObjectURL(b.url)); return; } // inzwischen anderes geladen
    }
    ki.bilder.forEach((b) => URL.revokeObjectURL(b.url));
    neu.forEach((b, i) => { b.yaw = [0, 90, -90, 180][i]; });
    raumAbbrechen(); // eine noch laufende Rechnung für die alten Fotos wird nicht mehr gebraucht
    ki.bilder = neu;
    const ausGps = kiLageAusFotodaten(); ki.schluessel = ''; ki.envSchluessel = ''; ki.messen = null; messAnzeigen(); kiFotoIndex = 0;
    zustand.umgebung = 'ki'; zustand.ki.z = null; zustand.ki.x = 0; zustand.schnitt = 'aus';
    neuBauen(true); kiFotoansicht(0);
    // Automatisch eingeordnet wird nur mit dem Raum-Modell (Genau). Die schnelle Grundriss-Verknüpfung lag im Test ohne
    // GPS bei beiden Testgärten völlig falsch und hat mit GPS die Standorte verschlechtert – sie läuft nur noch auf Knopfdruck.
    const auto = neu.length > 1 && kiGenau ? await kiVerknuepfen(false) : 0;
    if (ueberholt()) return;
    const text = `3D-Garten aus ${neu.length} Foto(s) erstellt${neu[0].exif?.f35 ? ', Bildwinkel aus den Fotodaten' : ''}${neu.length > 1 ? (auto ? `, ${auto} Foto(s) automatisch verknüpft` : kiGenau && ki.raumRichtung ? `, Richtung von ${ki.raumRichtung} Foto(s) räumlich eingeordnet – ${ausGps ? 'Standorte aus GPS' : 'Standorte nur grob, bitte im Lageplan prüfen'}` : ausGps ? ', Lage aus GPS und Kompass' : ' – bitte Standort und Blickrichtung im Lageplan einstellen') : ''}`;
    if (!kiMitFuellen()) { zeigeMeldung(text + ' (Schnell-Modus). Genauer: unter „Garten & Ansicht“ „Genau berechnen“.'); return; }
    zeigeMeldung(text + '. Verdeckte Bereiche werden jetzt noch mit KI ergänzt …');
    const gefuellt = await kiVerdecktesFuellen();
    if (ueberholt()) return;
    zeigeMeldung(text + (gefuellt ? ', verdeckte Bereiche mit KI ergänzt' : '') + '. Für exakten Maßstab: „Maßstab nachmessen“.');
  } catch (err) { if (ueberholt()) return; console.error(err); zeigeMeldung('Die KI-Berechnung ist fehlgeschlagen: ' + (err.message || err)); }
});
$('ki-datei-weitere').addEventListener('change', async (e) => { // weiteres Foto vom selben Standpunkt hinzufügen
  const dateien = [...e.target.files].slice(0, 4 - ki.bilder.length); e.target.value = '';
  if (!dateien.length) return;
  const nr = kiLadeNr, ueberholt = () => nr !== kiLadeNr; // Hinzufügen überholt nichts, wird aber von neuem Laden überholt
  try {
    for (const d of dateien) {
      const b = await kiFotoVerarbeiten(d, ki.bilder.length + 1);
      if (ueberholt()) { URL.revokeObjectURL(b.url); return; }
      const belegt = ki.bilder.map((x) => x.yaw);
      b.yaw = [90, -90, 180, 45, -45].find((w) => !belegt.includes(w)) ?? 0;
      raumAbbrechen(); ki.bilder.push(b);
    }
    kiLageAusFotodaten(true); // schon eingeordnete Fotos bleiben (Anker für das neue)
    ki.schluessel = ''; neuBauen(); kiFotoansicht(ki.bilder.length - 1);
    const auto = kiGenau ? await kiVerknuepfen(false) : 0; // schnelle Verknüpfung nur auf Knopfdruck (siehe oben)
    if (ueberholt()) return;
    if (kiMitFuellen()) await kiVerdecktesFuellen();
    if (ueberholt()) return;
    zeigeMeldung(auto ? `Foto hinzugefügt und automatisch mit den anderen verknüpft (${auto} Foto(s) angelegt). Im Lageplan bei Bedarf nachschieben.`
      : ki.bilder.every((b) => b.exif?.lat !== undefined) ? 'Foto hinzugefügt, Lage aus GPS und Kompass. Im Lageplan bei Bedarf nachschieben.' : 'Foto hinzugefügt. Im Lageplan Standort und Blickrichtung einstellen.');
  } catch (err) { if (ueberholt()) return; console.error(err); zeigeMeldung('Die KI-Berechnung ist fehlgeschlagen: ' + (err.message || err)); }
});

/** Bedienelemente der gewählten Abdeckung (aus der JSON-Datei). */
function abdeckungOptionen(a, m) {
  const o = zustand.ab, aus = [];
  const sel = (label, key, ids, textFn = name, status) => auswahl(label, ids.map((i) => { const s = status ? status(i) : { ok: true }; return { wert: i, text: textFn(i), ok: s.ok, grund: s.grund }; }), o[key], (v) => { o[key] = v; neuBauen(); });
  const box = (id, text, ok = true, grund = '') => schalter(text, o.opt[id], (v) => { o.opt[id] = v; neuBauen(); }, ok, grund);
  aus.push(hinweis(a.typ));
  if (a.id === 'safty_individual') {
    const gr = saftyGroesse(a, m);
    aus.push(hinweis(`Gewählte Größe: innen ${komma(gr.innen[0])} × ${komma(gr.innen[1])} m, außen ${komma(gr.aussen[0])} × ${komma(gr.aussen[1])} m. Farbe: ${name(a.farbe)}.`));
  }
  if (a.id === 'waludeck_origin') {
    aus.push(sel('Version', 'version', a.versionen, (k) => `${name(k)} – ${a.versions_unterschied?.[k]?._hinweis ?? a.versionen_unterschied?.[k]?._hinweis ?? ''}`),
      sel('Verschieberichtung', 'richtung', ['laengs', 'seitlich'], (k) => a.verschieberichtungen?.[k] ?? name(k), (k) => ausfuehrungStatus(a, k === 'laengs' ? 'A' : 'C', m)),
      sel('Teilung', 'teilung', ['einteilig', 'zweiteilig']),
      sel('Verkleidung (frei wählbar)', 'verkleidung', a.verkleidungen));
  }
  if (a.id === 'rolltop_200') aus.push(sel('Variante', 'variante', a.varianten),
    el('label', { textContent: 'Verkleidung (Verbundholz)' }), farbknoepfe(a.verkleidungen, o.verkleidung, hexVon, (id) => { o.verkleidung = id; neuBauen(); }));
  if (a.id === 'rolltop_100' || a.id === 'rolltop_200') {
    aus.push(el('label', { textContent: a.id === 'rolltop_200' ? 'Stützen' : 'Gestellfarbe' }), farbknoepfe(a.gestellfarben, o.gestell, hexVon, (id) => { o.gestell = id; neuBauen(); }),
      el('label', { textContent: 'Lamellen' }), farbknoepfe([...a.lamellen.pvc, ...a.lamellen.pc], o.lamellen, hexVon, (id) => { o.lamellen = id; neuBauen(); }));
  }
  if (a.id === 'rolltop_300') {
    aus.push(sel('Variante', 'variante', a.varianten),
      el('label', { textContent: 'Verkleidung' }), farbknoepfe(a.verkleidungsfarben, o.verkleidung, hexVon, (id) => { o.verkleidung = id; neuBauen(); }),
      el('label', { textContent: 'Stützen' }), farbknoepfe(a.stuetzenfarben, o.stuetzen, hexVon, (id) => { o.stuetzen = id; neuBauen(); }),
      el('label', { textContent: 'Lamellen' }), farbknoepfe([...a.lamellen.pvc, ...a.lamellen.pc], o.lamellen, hexVon, (id) => { o.lamellen = id; neuBauen(); }));
  }
  (a.optionen ?? []).forEach((id) => aus.push(box(id, name(id))));
  return aus;
}

// ---------- Ergebnis festhalten (Phase 4) ----------
function zeigeMeldung(text) { meldung = text; $('meldung').hidden = !text; $('meldung').textContent = text; }

/** Rendert ein Bild in höherer Auflösung (im Foto-Modus zusammen mit dem Foto) und stellt danach die Qualität wieder her. */
function bildAufnehmen() {
  const s = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(2);
  renderer.setSize(s.x, s.y, false);
  bildRendern();
  const quelle = zustand.umgebung === 'foto' && fotoBild() ? fotoZusammensetzen(canvas) : canvas;
  const url = quelle.toDataURL('image/png');
  const blob = new Promise((ok) => quelle.toBlob(ok, 'image/png'));
  renderer.setPixelRatio(QUALITAET[qualitaet].pixel);
  renderer.setSize(s.x, s.y, false);
  rendern();
  return { url, blob };
}
async function screenshotSpeichern() {
  speichereDatei(dateiname(zustand.poolId, 'png'), await bildAufnehmen().blob);
  zeigeMeldung('Screenshot gespeichert (Ordner „Downloads“).');
}
async function glbSpeichern() {
  try {
    // Der GLB enthält den Pool immer als geschlossenen Körper (Außenwand + Boden), nie den Rasen.
    const pool = poolDaten(), m = masse(pool, pool.groessen[zustand.groesseIdx]);
    const rand = zustand.umrandung ? steinMasse(daten.umrandungen.find((x) => x.id === zustand.umrandung)).b : 0.12;
    const led = zustand.led ? ledListe(daten, pool).liste.find((l) => l.id === zustand.led) : null;
    const koerper = szene.sockel || baueKoerper(m, pool.aufbau, rand, technikAussen(pool, m, wasserstand(), led));
    const teile = [szene.pool, szene.rand, szene.ue, szene.ab, koerper].filter(Boolean);
    speichereDatei(dateiname(zustand.poolId, 'glb'), await exportiereGLB(teile));
    if (!szene.sockel) leereGruppe(koerper);
    zeigeMeldung('3D-Modell als GLB gespeichert (Pool als geschlossener Körper, ohne Rasen und Himmel).');
  } catch (err) { console.error(err); zeigeMeldung('Der GLB-Export ist fehlgeschlagen: ' + (err.message || err)); }
}
function konfigurationSpeichern() {
  speichereDatei(dateiname(zustand.poolId, 'json'), new Blob([konfigAlsText(zustand, daten)], { type: 'application/json' }));
  zeigeMeldung('Konfiguration gespeichert (Ordner „Downloads“).');
}
/** Kundenprojekt speichern: Konfiguration + Gartenfotos + alles Berechnete (Tiefe, ergänzte Bereiche, Lage). */
async function projektSpeichern() {
  if (ki.verknuepfung || ki.fuellen) { zeigeMeldung('Die Berechnung läuft noch – bitte speichern, wenn sie fertig ist.'); return; }
  try {
    zeigeMeldung('Projekt wird gespeichert …');
    const blob = await projektSchreiben({ kunde: zustand.projekt.trim(), konfiguration: JSON.parse(konfigAlsText(zustand, daten)),
      genau: kiGenau, raumRichtung: ki.raumRichtung, fotos: ki.bilder });
    speichereDatei(projektDateiname(zustand.projekt), blob);
    zeigeMeldung(`Projekt gespeichert (${komma((blob.size / 1e6).toFixed(1))} MB${ki.bilder.length ? `, ${ki.bilder.length} Gartenfoto(s) samt Berechnung` : ''}).`
      + (ki.bilder.length ? ' Die Datei enthält Fotos des Kunden – nur auf Firmenrechnern ablegen.' : ''));
  } catch (err) { console.error(err); zeigeMeldung('Das Projekt konnte nicht gespeichert werden: ' + (err.message || err)); }
}
/** Projektdatei (.poolmaris) oder Konfiguration (.json) öffnen – erkannt am Inhalt, nicht am Namen. */
async function projektOeffnen(datei) {
  const alsProjekt = /\.poolmaris$/i.test(datei.name) || (await istProjekt(datei).catch(() => false));
  if (!alsProjekt) { $('modus-wahl').hidden = true; await konfigurationLaden(datei); return; }
  const nr = ++kiLadeNr;
  let p, neu;
  try { // Datei vollständig prüfen, bevor die laufende Ansicht geändert wird; Fehler hier sind erwartete Fälle (Meldung genügt)
    zeigeMeldung(`„${datei.name}“ wird geöffnet …`);
    p = await projektLesen(datei);
    try { neu = konfigLesen(JSON.stringify(p.konfiguration), daten, zustand); } catch (err) { p.fotos.forEach((b) => URL.revokeObjectURL(b.url)); throw Object.assign(err, { nutzer: true }); }
  } catch (err) { if (nr !== kiLadeNr) return; if (!err.nutzer) console.error(err); zeigeMeldung(err.message || String(err)); return; }
  if (nr !== kiLadeNr) { p.fotos.forEach((b) => URL.revokeObjectURL(b.url)); return; } // währenddessen anderes geladen
  try {
    raumAbbrechen();                                           // eine laufende Rechnung für die bisherigen Fotos wird nicht mehr gebraucht
    ki.bilder.forEach((b) => URL.revokeObjectURL(b.url));
    ki.bilder = p.fotos; ki.raumRichtung = p.raumRichtung;
    ki.schluessel = ''; ki.envSchluessel = ''; ki.messen = null; messAnzeigen(); kiFotoIndex = 0;
    kiGenau = kiRaumDa && p.genau;                             // wie gespeichert (ohne Raum-Modell, z. B. Web-Version: schnell)
    $('modus-wahl').hidden = true;
    Object.assign(zustand, neu, { projekt: p.kunde || neu.projekt });
    neuBauen(true);
    if (kiAktiv()) kiFotoansicht(0);
    const wann = Date.parse(p.gespeichert) ? new Date(p.gespeichert).toLocaleDateString('de-DE') : '';
    zeigeMeldung(`Projekt${p.kunde ? ` „${p.kunde}“` : ''} geöffnet${wann ? ` (gespeichert am ${wann})` : ''}`
      + (p.fotos.length ? ` – Garten aus ${p.fotos.length} Foto(s), ohne neue Berechnung.` : '.') + (meldungKorrektur ? ' ' + meldungKorrektur : ''));
  } catch (err) { console.error(err); zeigeMeldung(err.message || String(err)); }
}
$('projekt-datei').addEventListener('change', async (e) => { const d = e.target.files[0]; e.target.value = ''; if (d) await projektOeffnen(d); });
async function konfigurationLaden(datei) {
  try {
    const neu = konfigLesen(await datei.text(), daten, zustand);
    // Andere Kamerahöhe in der Datei, während Gartenfotos geladen sind: Standorte der Fotos im selben Verhältnis mitnehmen
    if (ki.bilder.length && neu.ki?.hoehe > 0 && neu.ki.hoehe !== zustand.ki.hoehe) kiMassstab(neu.ki.hoehe);
    Object.assign(zustand, neu);
    neuBauen(true);
    zeigeMeldung(`Konfiguration „${datei.name}“ geladen.${meldungKorrektur ? ' ' + meldungKorrektur : ''}`);
  } catch (err) { zeigeMeldung(err.message); }
}

/** Gewählte Optionen als Abschnitte für die Zusammenfassung (ohne Preise). */
function sammleAuswahl() {
  const pool = poolDaten(), g = pool.groessen[zustand.groesseIdx], m = masse(pool, g);
  const istPP = pool.id === 'pp_pool';
  const farbTab = istPP ? daten.farben_3d.pp_platten : daten.farben_3d.folie;
  const uGew = daten.umrandungen.find((u) => u.id === zustand.umrandung);
  const rand = uGew ? steinMasse(uGew).b : 0;
  const abschn = [];
  const A = (titel, zeilen) => abschn.push({ titel, zeilen: zeilen.filter((z) => z[1] !== undefined && z[1] !== '') });

  A('Becken', [['Beckentyp', pool.name], ['Bauweise', pool.bauweise], ['Größe', beckenText(pool, g)],
    ['Wasserinhalt', g.inhalt_m3 ? `ca. ${g.inhalt_m3} m³` : ''],
    [istPP ? 'Plattenfarbe' : 'Folienfarbe', farbTab[zustand.farbe].name], ['Oberfläche', istPP ? name(zustand.oberflaeche) : '']]);

  const leiter = /leiter/.test(zustand.einstieg);
  A('Einstieg', [['Art', daten.treppen[zustand.einstieg].name + (leiterAus ? ' (bei geschlossener Überdachung/Abdeckung abgenommen)' : '')], ['Position an der Schmalseite', !leiter || m.form === 'rechteck' ? name(zustand.seite) : '']]);

  A('Beckenrand', [['Beckenrandsteine', uGew.farben.find((f) => (f.id || f) === zustand.umrandungFarbe)?.name || name(zustand.umrandungFarbe)], ['Material', uGew.material],
    ['Steinmaß', `${komma(steinMasse(uGew).l * 100)} × ${komma(steinMasse(uGew).b * 100)} cm`],
    ['WPC-Terrasse', zustand.wpc ? `ja, Farbe ${daten.farben_3d.wpc[zustand.wpcFarbe].name}` : 'nein']]);

  const led = zustand.led ? ledListe(daten, pool).liste.find((l) => l.id === zustand.led) : null;
  A('Zubehör', [['Beleuchtung', led ? `${led.name}, ${zustand.ledAnzahl} Stück, ${ledSeiten(pool).find((x) => x.wert === zustand.ledSeite).text}` : 'Ohne LED'],
    ['Skimmer', `${skimmerAnzahl(m, daten.skimmer_regel)} × ` + (daten.zubehoer[zustand.skimmer].einschub_deckel_farben ? `${daten.zubehoer[zustand.skimmer].name}, Einschub/Deckel ${name(zustand.skimmerFarbe)}` : daten.zubehoer[zustand.skimmer].name)],
    ['Einlaufdüsen', daten.einlaufduesen_regel.anordnungen?.[zustand.duesen] ?? `${duesenAnzahl(zustand.duesen)} Stück`],
    ['Im Set enthalten', (pool.im_set_enthalten || []).join(', ')]]);

  const ueGew = daten.ueberdachungen.find((u) => u.id === zustand.ueberdachung);
  if (ueGew) {
    const gr = waehleGroesse(ueGew, m, rand).groesse;
    A('Überdachung', [['Modell', ueGew.name], ['Art', ueGew.typ], ['Größe', `${komma(gr.L)} × ${komma(gr.B)} m, Höhe ${komma(gr.h)} m`],
      ['Scheiben', ueGew.scheiben], ['Profilfarbe', 'Anthrazit'], ['Schiene', ueGew.schienenseite ? name(zustand.ueSchiene) : '']]);
  } else A('Überdachung', [['Auswahl', 'Keine']]);

  const aGew = daten.abdeckungen.find((a) => a.id === zustand.abdeckung);
  if (aGew) {
    const o = zustand.ab, ids = Object.keys(o.opt || {}).filter((k) => o.opt[k] && aGew.optionen.includes(k));
    const rows = [['Modell', aGew.name], ['Art', aGew.typ]];
    if (aGew.id === 'safty_individual') { const gr = saftyGroesse(aGew, m); rows.push(['Größe', `innen ${komma(gr.innen[0])} × ${komma(gr.innen[1])} m, außen ${komma(gr.aussen[0])} × ${komma(gr.aussen[1])} m`], ['Farbe', name(aGew.farbe)]); }
    if (aGew.id === 'waludeck_origin') rows.push(['Version', name(o.version)], ['Verschiebung', `${aGew.verschieberichtungen?.[o.richtung] ?? ''}, ${name(o.teilung)}`], ['Verkleidung', name(o.verkleidung)]);
    if (aGew.id === 'safty_individual' && /leiter/.test(zustand.einstieg)) rows.push(['Ausführung', 'mit Leiterausschnitt']);
    if (aGew.id === 'rolltop_200') rows.push(['Variante', name(o.variante)], ['Verkleidung', name(o.verkleidung)]);
    if (aGew.id === 'rolltop_100' || aGew.id === 'rolltop_200') rows.push(['Gestellfarbe', name(o.gestell)], ['Lamellen', name(o.lamellen)]);
    if (aGew.id === 'rolltop_300') rows.push(['Variante', name(o.variante)], ['Verkleidung', name(o.verkleidung)], ['Stützen', name(o.stuetzen)], ['Lamellen', name(o.lamellen)]);
    rows.push(['Optionen', ids.length ? ids.map(name).join(', ') : 'keine']);
    A('Abdeckung', rows);
  } else A('Abdeckung', [['Auswahl', 'Keine']]);
  return abschn;
}

/** Baut die Druckansicht (3D-Bild + Tabellen) und öffnet den Druckdialog; dort lässt sich auch als PDF sichern. */
function zusammenfassungDrucken() {
  const bild = bildAufnehmen();
  const root = $('druck');
  root.replaceChildren(
    el('h1', { textContent: 'Ihre Pool-Konfiguration' }),
    el('p', { className: 'kopf', textContent: [zustand.projekt, new Date().toLocaleDateString('de-DE')].filter(Boolean).join(' · ') }),
    el('img', { src: bild.url, alt: '3D-Ansicht des konfigurierten Pools' }),
    ...sammleAuswahl().map((a) => el('section', {}, el('h2', { textContent: a.titel }),
      el('table', {}, a.zeilen.map(([k, v]) => el('tr', {}, el('th', { textContent: k }), el('td', { textContent: v })))))),
    el('p', { className: 'fuss', textContent: 'Unverbindliche Darstellung. Farben und Maße der 3D-Ansicht sind Richtwerte. poolmaris · www.poolmaris.de' }));
  window.print();
}

// ---------- Start ----------
async function start() {
  try {
    const antwort = await fetch(DATEN_URL, { cache: 'no-store' }); // Änderungen an der JSON-Datei sofort übernehmen
    if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    daten = await antwort.json();
    setzeQualitaet('hoch');
    groesseAnpassen();
    neuBauen(true);
  } catch (err) {
    const f = $('fehler');
    f.hidden = false;
    f.textContent = 'Die Produktdaten konnten nicht geladen werden. Bitte die App über „start.command“ starten (nicht per Doppelklick auf index.html). Technische Meldung: ' + err.message;
    console.error(err);
  }
}
start();
