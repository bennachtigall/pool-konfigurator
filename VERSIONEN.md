# Versionen und Änderungen (Patch Notes)

Gilt für die KI-Version (`app-ki/`) und die Windows-App (`desktop/`). Die Version ohne KI (`app/`) bekommt Produktänderungen mit, hat aber keine eigene Versionsnummer; in 1.1.0 ist sie unverändert.
Die Versionsnummer steht im Namen des Installers und ab 1.1.0 in der App ganz unten unter „Ergebnis festhalten“.

## Zu einer älteren Version zurück

- **Windows:** Den Installer der gewünschten Version ausführen (`poolmaris-Pool-Konfigurator-Setup-<Version>.exe`). Er ersetzt die installierte Version. Falls er sich weigert: erst über „Apps & Features“ deinstallieren, dann installieren.
- **Code:** Jede Version hat auf GitHub eine Markierung (Tag) und eine Seite unter „Releases“. Lokal: `git checkout v1.0.0` (zurück zum neuesten Stand: `git checkout main`).
- **Kundenprojekte** (`.poolmaris`) gibt es erst ab Version 1.1.0. Eine ältere Version kann sie nicht öffnen; die Dateien bleiben aber erhalten und gehen mit 1.1.0 oder neuer wieder auf.

---

## Version 1.1.0 – 16.12.2026

### Neu: Kundenprojekt speichern und wieder öffnen
- „Projekt speichern (mit Gartenfotos)“ legt eine einzige Datei an, z. B. `Mueller-2026-12-16.poolmaris`. Darin stecken Konfiguration, Gartenfotos, Tiefe, KI-ergänzte Bereiche und die Lage der Fotos.
- Öffnen über „Projekt öffnen …“ oder direkt auf dem Startbildschirm („Gespeichertes Kundenprojekt öffnen …“). Der Garten steht ohne neue Berechnung da: im Test 0,8 s statt rund 90 s. Der Modus (Schnell/Genau) wird mitgespeichert.
- Beschädigte oder falsche Dateien werden mit einer klaren Meldung abgelehnt, die aktuelle Ansicht bleibt erhalten (Prüfsumme je Dateiteil).
- Speichern während einer laufenden Berechnung wird abgelehnt, bis sie fertig ist.
- Der Knopf „Projekt öffnen …“ öffnet auch die bisherigen Konfigurationsdateien (`.json`). „Nur Konfiguration speichern (ohne Fotos)“ gibt es weiterhin.
- Datenschutz: Die Datei enthält Fotos des Kunden und ggf. den GPS-Standort. Die App weist beim Speichern darauf hin. Projektdateien sind von Git ausgeschlossen und landen nie auf GitHub.

### Schneller
- Desktop-App: Das Raum-Modell (Modus „Genau“) rechnet mit bis zu 4 Rechenkernen. Garten 2 auf dem Mac: 80–95 s statt 147 s, gleiches Ergebnis. Hängt das Laden länger als 3 Minuten, startet es automatisch mit 1 Kern neu.

### Behoben
- Wurde ein Projekt oder ein neuer Fotosatz geladen, während noch andere Fotos berechnet wurden, konnte die alte Rechnung danach die Meldung überschreiben oder sogar die neuen Fotos ersetzen. Eine überholte Rechnung hört jetzt still auf.
- Konfiguration laden bei geladenen Gartenfotos: Die Standorte passen sich an die Kamerahöhe aus der Datei an.
- HEIC-Fotos: Die Meldung in der Desktop-App verweist nicht mehr auf Safari.

### Noch nicht geprüft
- Auf Windows: Speichern-Dialog, Geschwindigkeit beim Öffnen, kopierte Projektdatei auf einem anderen Rechner, Zurückinstallieren auf 1.0.0 (siehe `desktop/CHECKLISTE-Windows.md`).
- Ein Doppelklick auf eine `.poolmaris`-Datei startet die App noch nicht; Öffnen geht über die App.

---

## Version 1.0.0 – 16.12.2026 (Ausgangsstand)

Erster Stand mit Versionsnummer und Windows-Installer (Git-Markierung `v1.0.0`, gleich `vorher-2026-12-16`).

- Alle Beckentypen und Optionen aus `daten/poolmaris-konfiguration.json` mit Regeln (nicht Kombinierbares ist ausgegraut und begründet), keine Preise.
- Ergebnis festhalten: Zusammenfassung drucken/als PDF, Screenshot, 3D-Modell als GLB, Konfiguration als Datei speichern und laden.
- KI-Garten: 1–4 Gartenfotos werden lokal zu einem 3D-Garten. Modus „Schnell“ (Sekunden) oder „Genau“ mit Raum-Modell (Standorte, Blickrichtungen und Neigungen aus allen Fotos gemeinsam, Brusthöhe 1,35 m). Verdeckte Bereiche ergänzt die KI LaMa oder zeigen die anderen Fotos.
- Windows-App (Electron) mit allen Modellen, ohne Internetverbindung. Raum-Modell mit 1 Rechenkern.
