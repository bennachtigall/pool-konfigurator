// poolmaris 3D-Pool-Konfigurator – Phase 3 (alle Pools, Umrandung, Zubehör, Überdachung, Abdeckung)
// Läuft komplett lokal: lädt nur ../daten/poolmaris-konfiguration.json und lib/three*.js.
import * as THREE from 'three';
import { OrbitControls } from './lib/OrbitControls.js';
import { buildPool, masse, umrissPunkte, flaecheGeo, skimmerAnzahl, duesenOrte, duesenAnzahl, einstiegsBelegung, ledOrte, wandOrte, leiterRohre } from './pool.js';
import { baueKoerper } from './koerper.js';
import { baueUmgebungen } from './umgebung.js';
import { wasserNormal } from './materialien.js';
import { EffectComposer } from './lib/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/postprocessing/RenderPass.js';
import { GTAOPass } from './lib/postprocessing/GTAOPass.js';
import { SMAAPass } from './lib/postprocessing/SMAAPass.js';
import { OutputPass } from './lib/postprocessing/OutputPass.js';
import { GARTEN_STANDARD, RICHTUNGEN, bilderHinzu, bildEntfernen, bildRichtung, gartenBilder, gartenUmgebung, gartenBoden } from './garten3d.js';
import { FOTO_STANDARD, fotoLaden, fotoBild, fotoRechteck, fotoKamera, fotoBoden, sonnenRichtung, fotoZusammensetzen } from './foto.js';
import { schnittPosition, schnittEbene, baueSchnittflaeche } from './schnitt.js';
import { baueUmrandung, steinMasse, baueWpc } from './umrandung.js';
import { baueUeberdachung, waehleGroesse } from './ueberdachung.js';
import { baueAbdeckung, saftyGroesse } from './abdeckung.js';
import { speichereDatei, dateiname, exportiereGLB, konfigAlsText, konfigLesen } from './export.js';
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
function umgebungSetzen(modus) {
  const q = QUALITAET[qualitaet], frei = modus === 'frei', foto = modus === 'foto';
  // Kundengarten 3D: Kuppel aus den Fotos (nur neu berechnet, wenn sich Fotos/Projektion ändern)
  if (gartenKuppel) { hintergrund.remove(gartenKuppel); gartenKuppel.geometry.dispose(); gartenKuppel.material.dispose(); gartenKuppel = null; }
  gartenEnv = null;
  const garten = modus === 'garten3d' && daten ? gartenUmgebung(renderer, zustand.garten) : null;
  if (garten) { gartenKuppel = garten.kuppel; gartenEnv = garten.env; hintergrund.add(gartenKuppel); }
  umg.sky.visible = modus === 'rasen' || (modus === 'garten3d' && !garten);
  scene.background = null;
  hintergrund.background = frei ? new THREE.Color(0xe6eaed) : null; // Hintergrundfarbe liegt in der Hintergrund-Ebene
  scene.fog = modus === 'rasen' ? new THREE.Fog(0xc9dcec, 80, 600) : null;
  scene.environment = q.env ? (frei ? umg.studioEnv : gartenEnv || umg.himmelEnv) : null;
  scene.environmentIntensity = frei ? 0.7 : garten ? 0.9 : 0.35;
  hemi.intensity = q.env ? 0.2 : 0.9;
  const p = foto ? zustand.foto : modus === 'garten3d' ? zustand.garten : null;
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
let composer = null, gtao = null;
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
  return composer;
}
/** Ein Bild rendern: mit Nachbearbeitung (Hoch/Ultra) oder direkt. Im Foto-Modus direkt (transparenter Hintergrund). */
function bildRendern() {
  const q = QUALITAET[qualitaet];
  if (q.post && zustand.umgebung !== 'foto') {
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
controls.addEventListener('change', rendern);
function groesseAnpassen() {
  const r = canvas.parentElement.getBoundingClientRect();
  let w = r.width, h = r.height;
  const foto = $('foto-bild');
  if (zustand.umgebung === 'foto' && fotoBild()) { // Ansicht auf das Seitenverhältnis des Fotos zuschneiden
    const f = fotoRechteck(r.width, r.height);
    w = f.width; h = f.height;
    for (const e of [canvas, foto]) Object.assign(e.style, { position: 'absolute', left: f.left + 'px', top: f.top + 'px', width: w + 'px', height: h + 'px' });
    foto.hidden = false;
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
  if (zustand.umgebung !== 'foto' && controls.update()) brauchtRender = true;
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
  garten: { ...GARTEN_STANDARD }, // Kundengarten 3D: Projektion der Fotos, Boden, Sonne (die Fotos selbst werden nicht gespeichert)
  foto: { ...FOTO_STANDARD }, // Kamera, Lage des Pools und Sonne im Foto (das Foto selbst wird nicht gespeichert)
  projekt: '', // optionaler Projektname für die Zusammenfassung (bleibt lokal)
};
let meldung = '';
let leiterAus = false; // Leiter wird ausgeblendet, weil sie durch Überdachung/Abdeckung ragen würde
let meldungKorrektur = ''; // Hinweis, wenn beim Laden Auswahl korrigiert wurde
const szene = { pool: null, rand: null, wpc: null, ue: null, ab: null, sockel: null, kappe: null }; // aktuell sichtbare Gruppen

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
  if (zustand.umgebung === 'foto' && zustand.schnitt !== 'aus') zustand.schnitt = 'aus';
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
  const frei = zustand.umgebung === 'frei', foto = zustand.umgebung === 'foto';
  // Welt: im Foto-Modus an die gewählte Stelle verschieben und drehen, sonst im Ursprung
  if (foto) { welt.position.set(zustand.foto.x, 0, zustand.foto.z); welt.rotation.y = THREE.MathUtils.degToRad(zustand.foto.drehung); }
  else { welt.position.set(0, 0, 0); welt.rotation.y = 0; }
  const technik = technikAussen(pool, m, ws, led); // Technik außen am Körper (gleiche Lage wie innen)
  ersetze('sockel', frei ? baueKoerper(m, pool.aufbau, rand || 0.12, technik) : null);
  umgebungSetzen(zustand.umgebung);
  controls.enabled = !foto;
  controls.maxDistance = zustand.umgebung === 'garten3d' ? zustand.garten.radius * 0.55 : 45; // im Garten innerhalb der Foto-Kuppel bleiben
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

  if (kameraZuruecksetzen && !foto) {
    const dist = Math.max(m.L, m.B) * 1.5 + 2;
    camera.position.set(-dist * 0.55, dist * 0.55, dist * 0.8);
    controls.target.set(0, -0.3, 0);
    controls.update();
  }
  if (panelNeuZeichnen) zeichnePanel();
  rendern(); verschiebeKnopf();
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

function zeichnePanel() {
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
    auswahl('Umgebung', [{ wert: 'rasen', text: 'Rasen' }, { wert: 'frei', text: 'Freies 3D-Modell (ohne Rasen)' }, { wert: 'garten3d', text: 'Kundengarten 3D (Fotos, zum Umschauen)' }, { wert: 'foto', text: 'Fotomontage (ein Foto, feste Ansicht)' }], zustand.umgebung, (v) => {
      const vorher = zustand.umgebung; zustand.umgebung = v; if (v !== 'frei') zustand.schnitt = 'aus';
      neuBauen(vorher === 'foto' && v !== 'foto'); groesseAnpassen();
      if (v === 'foto' && !fotoBild()) $('foto-datei').click(); // gleich nach dem Foto fragen
      if (v === 'garten3d' && !gartenBilder().length) $('garten-dateien').click();
    }),
    zustand.umgebung === 'foto' ? fotoBedienung() : '',
    zustand.umgebung === 'garten3d' ? gartenBedienung() : '',
    unterEnde()));

  // --- Darstellung ---
  root.append(abschnitt(['Darstellung', `Qualität ${{ niedrig: 'Niedrig', mittel: 'Mittel', hoch: 'Hoch', ultra: 'Ultra' }[qualitaet]}${zustand.schnitt !== 'aus' ? ' · Schnitt' : ''}`],
    zustand.umgebung === 'foto' ? '' : pool.aufbau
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
  const datei = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  datei.addEventListener('change', async () => { if (datei.files[0]) await konfigurationLaden(datei.files[0]); datei.value = ''; });
  root.append(abschnitt(['Ergebnis festhalten', 'Drucken · Bild · 3D-Datei · Speichern'],
    el('label', { htmlFor: 'projekt', textContent: 'Projektname (optional, nur für die Zusammenfassung)' }), projekt,
    el('div', { className: 'knoepfe' },
      knopf('Zusammenfassung drucken / als PDF', zusammenfassungDrucken),
      knopf('Screenshot speichern (PNG)', screenshotSpeichern),
      knopf('3D-Modell exportieren (GLB)', glbSpeichern),
      knopf('Konfiguration speichern', konfigurationSpeichern),
      knopf('Konfiguration laden …', () => datei.click()), datei),
    hinweis('Alles bleibt auf diesem Rechner: Die Dateien werden direkt heruntergeladen, nichts wird hochgeladen.')));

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
// Verschiebemodus: Beim Umschauen soll nichts aus Versehen wandern. Pool (und im KI-Garten die Fotos) bewegen sich
// nur, wenn der Knopf im Bild eingeschaltet ist oder Umschalt gedrückt gehalten wird.
let verschiebeModus = false;
const darfVerschieben = (e) => verschiebeModus || e.shiftKey;
function verschiebeKnopf() {
  const k = $('verschieben'), moeglich = zustand.umgebung === 'foto';
  if (!moeglich) verschiebeModus = false;
  k.hidden = !moeglich;
  k.setAttribute('aria-pressed', String(verschiebeModus));
  k.textContent = verschiebeModus ? '✓ Verschieben beenden' : '✥ Pool verschieben';
  canvas.classList.toggle('verschieben', verschiebeModus);
}
/** Kurz auf den Knopf aufmerksam machen, wenn jemand ohne Verschiebemodus am Pool zieht. */
function verschiebeKnopfZeigen() {
  const k = $('verschieben');
  k.classList.remove('pulsieren'); void k.offsetWidth; k.classList.add('pulsieren');
}
$('verschieben').addEventListener('click', () => { verschiebeModus = !verschiebeModus; verschiebeKnopf(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && verschiebeModus) { verschiebeModus = false; verschiebeKnopf(); } });

let ziehen = null;
function bodenPunkt(e) {
  const r = canvas.getBoundingClientRect();
  strahl.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  return strahl.ray.intersectPlane(bodenEbene, new THREE.Vector3());
}
canvas.addEventListener('pointerdown', (e) => {
  if (zustand.umgebung !== 'foto') return;
  if (!darfVerschieben(e)) { verschiebeKnopfZeigen(); return; }
  const p = bodenPunkt(e); if (!p) return;
  ziehen = { dx: zustand.foto.x - p.x, dz: zustand.foto.z - p.z };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!ziehen) return;
  const p = bodenPunkt(e); if (!p) return;
  zustand.foto.x = THREE.MathUtils.clamp(p.x + ziehen.dx, -20, 20);
  zustand.foto.z = THREE.MathUtils.clamp(p.z + ziehen.dz, -40, -2);
  neuBauen(false, false);
});
const ziehenEnde = () => { if (ziehen) { ziehen = null; zeichnePanel(); } };
canvas.addEventListener('pointerup', ziehenEnde);
canvas.addEventListener('pointercancel', ziehenEnde);
canvas.addEventListener('wheel', (e) => {
  if (zustand.umgebung !== 'foto') return;
  e.preventDefault();
  if (!darfVerschieben(e)) { verschiebeKnopfZeigen(); return; }
  zustand.foto.drehung = ((zustand.foto.drehung + Math.sign(e.deltaY || e.deltaX) * 3 + 540) % 360) - 180;
  neuBauen(false, false); clearTimeout(canvas._t); canvas._t = setTimeout(zeichnePanel, 300);
}, { passive: false });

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
async function konfigurationLaden(datei) {
  try {
    const neu = konfigLesen(await datei.text(), daten, zustand);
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
