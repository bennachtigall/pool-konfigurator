// Kopiert den aktuellen Stand der KI-Version (app-ki/, ohne Testordner) und die Produktdaten (daten/) nach
// desktop/app/. So bleibt app-ki/ die einzige Quelle – die Desktop-App baut nichts neu, sie verpackt nur.
import { cpSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = dirname(fileURLToPath(import.meta.url)), projekt = join(hier, '..'), ziel = join(hier, 'app');
const modell = join(projekt, 'app-ki', 'modelle', 'da3-base-4view-fp16.onnx');
if (!existsSync(modell)) { console.error('Raum-Modell fehlt: ' + modell); process.exit(1); }
// Versionsnummer der App (app-ki/version.js) und des Installers (package.json) müssen übereinstimmen.
const appVersion = readFileSync(join(projekt, 'app-ki', 'version.js'), 'utf8').match(/VERSION = '([^']+)'/)?.[1];
const paketVersion = JSON.parse(readFileSync(join(hier, 'package.json'), 'utf8')).version;
if (appVersion !== paketVersion) { console.error(`Versionsnummern passen nicht: app-ki/version.js = ${appVersion}, desktop/package.json = ${paketVersion}`); process.exit(1); }
rmSync(ziel, { recursive: true, force: true });
cpSync(join(projekt, 'app-ki'), join(ziel, 'app-ki'), { recursive: true, filter: (q) => !q.includes(sep + '_test') && !q.endsWith('.DS_Store') });
cpSync(join(projekt, 'daten'), join(ziel, 'daten'), { recursive: true });
console.log(`Kopiert: app-ki/ (ohne _test) und daten/ → desktop/app/ (Version ${appVersion})`);
