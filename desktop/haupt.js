// Desktop-App (Electron) für den poolmaris Pool-Konfigurator – KI-Version.
// Sicherheit: keine Verbindung nach außen. Die App lädt nur eigene Dateien über das interne Schema app://,
// jede andere Adresse (http, https, ws …) wird blockiert. Keine automatischen Updates, keine Telemetrie.
// Die Seite läuft „isoliert“ (COOP/COEP), damit die KI mehrere Rechenkerne nutzen kann.
const { app, BrowserWindow, protocol, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Readable } = require('node:stream');

const ARTEN = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.onnx': 'application/octet-stream' };

const WURZEL = path.join(__dirname, 'app');                     // enthält app-ki/ und daten/
const START = 'app://pool/app-ki/index.html';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
app.commandLine.appendSwitch('disable-features', 'AutofillServerCommunication,MediaRouter,OptimizationHints,Translate');
// Rechenleistung auch bei verdecktem Fenster: Chromium stuft sonst Fenster im Hintergrund herunter (macOS: nur noch
// Effizienzkerne, im Test 4× langsamer; Windows: niedrigere Priorität). Die KI rechnet minutenlang – der Nutzer soll
// währenddessen in andere Programme wechseln können.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.setAppUserModelId('de.poolmaris.konfigurator');

function fenster() {
  const w = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600, title: 'poolmaris Pool-Konfigurator', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }, // rechnet weiter, auch wenn das Fenster verdeckt ist
  });
  w.loadURL(START);
  // Neue Fenster (z. B. Foto-Anleitung zum Drucken) nur mit eigenen Seiten; fremde Links gar nicht
  w.webContents.setWindowOpenHandler(({ url }) => (url.startsWith('app://') ? { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true } } : { action: 'deny' }));
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
}

app.whenReady().then(() => {
  // Eigene Dateien ausliefern; nur innerhalb von app/, mit Isolations-Headern
  protocol.handle('app', async (req) => {
    const u = new URL(req.url), datei = path.normalize(path.join(WURZEL, decodeURIComponent(u.pathname)));
    if (u.host !== 'pool' || !datei.startsWith(WURZEL + path.sep)) return new Response('Nicht erlaubt', { status: 403 });
    let info; try { info = await fs.promises.stat(datei); } catch { return new Response('Nicht gefunden', { status: 404 }); }
    if (!info.isFile()) return new Response('Nicht gefunden', { status: 404 });
    const kopf = { 'Content-Type': ARTEN[path.extname(datei).toLowerCase()] || 'application/octet-stream', 'Content-Length': String(info.size),
      'Cache-Control': 'no-store', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' };
    if (req.method === 'HEAD') return new Response(null, { status: 200, headers: kopf });
    return new Response(Readable.toWeb(fs.createReadStream(datei)), { status: 200, headers: kopf }); // direkt von der Festplatte
  });
  // Alles außer eigenen Dateien blockieren (kein Internet, keine Tracker)
  session.defaultSession.webRequest.onBeforeRequest((d, ok) => ok({ cancel: !/^(app|data|blob|devtools|chrome-extension):/.test(d.url) }));
  session.defaultSession.setPermissionRequestHandler((wc, recht, ok) => ok(false)); // keine Kamera, kein Standort usw.
  fenster();
});
app.on('window-all-closed', () => app.quit());
