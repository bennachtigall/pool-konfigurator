# Checkliste: Pool-Konfigurator auf Windows testen

Installer: `desktop/dist/poolmaris-Pool-Konfigurator-Setup-1.1.0.exe` (Version 1.1.0, ca. 410 MB, Stand 16.12.2026)
Vorherige Version zum Vergleich: `desktop/dist/poolmaris-Pool-Konfigurator-Setup-1.0.0.exe` (Version 1.0.0: 1 Rechenkern, noch ohne Kundenprojekte; Git-Markierung `v1.0.0`).
Beide installieren sich an dieselbe Stelle – zum Vergleich die eine testen, dann die andere darüber installieren. Was sich geändert hat: `VERSIONEN.md`.

Bitte jeden Punkt abhaken. Wenn etwas nicht stimmt: Nummer + kurze Beschreibung oder Screenshot in den Chat.

## 1. Installation
- [ ] Installer auf den Windows-Rechner kopieren (USB-Stick oder Firmen-Laufwerk) und starten
- [ ] Warnung „Unbekannter Herausgeber" erscheint → „Weitere Informationen" → „Trotzdem ausführen"
- [ ] Installation läuft durch, Desktop-Symbol ist da
- [ ] Unter „Ergebnis festhalten“ steht ganz unten „Version 1.1.0“
- [ ] App startet über das Desktop-Symbol, Konfigurator ist sichtbar

## 2. Konfigurator
- [ ] Beckentypen und Größen durchklicken, 3D-Modell passt sich sofort an
- [ ] Folienfarbe, Einstieg, Beckenrand, Zubehör, Überdachung ändern
- [ ] Drehen, Zoomen, Verschieben mit Maus (und Touch, falls vorhanden)
- [ ] Qualität auf „Niedrig" stellen: läuft es flüssiger?

## 3. Abdeckungen (neu korrigiert)
- [ ] PP-Pool 8 × 3,5 m: Safety Individual ist **ausgegraut** mit Erklärung „gibt es nur in 6 × 3, 7 × 3,5, 8 × 4 und 9 × 4,5 m“
- [ ] Systemsteinpool 5 × 3 m: Safety Individual ausgegraut
- [ ] Systemsteinpool 7 × 3,5 m: Safety Individual wählbar, Abdeckung liegt bündig auf dem Becken
- [ ] Bei 8 × 3,5 m: WaluDeck, Roll'Top 100, 200, 300 sehen passend aus (nicht zu breit/zu lang)
- [ ] Rund-Pool: Roll'Top, WaluDeck, Safety sind ausgegraut

## 4. KI-Garten aus Fotos (neu: Schnell/Genau, Brusthöhe, Neigung der Fotos)
- [ ] Beim Start der App erscheint die Frage „Schnell oder Genau“
- [ ] **Schnell** wählen, 2–4 Gartenfotos laden: Zeit bis „3D-Garten … erstellt (Schnell-Modus)“: ______ Sekunden
- [ ] Danach unter „Garten & Ansicht“ „Genau berechnen“ drücken: Zeit bis „Genau berechnet“: ______ Minuten
  (Die Desktop-App rechnet jetzt mit bis zu 4 Rechenkernen – auf dem Mac 80 s statt 147 s. Bitte im Task-Manager schauen, ob mehrere Kerne ausgelastet sind.)
- [ ] Kamerahöhe steht jetzt standardmäßig auf 1,35 m (Brusthöhe)
- [ ] Schnell-Modus mit Fotos **ohne** GPS: Meldung „bitte Standort und Blickrichtung im Lageplan einstellen“ (keine falsche Verknüpfung mehr)
- [ ] Schnell-Modus mit Handyfotos **mit** GPS: Meldung „Lage aus GPS und Kompass“, Fotos im Lageplan an plausiblen Stellen
- [ ] Während „Genau“ rechnet, „Neu beginnen“ mit anderen Fotos: Die neuen Fotos werden richtig eingeordnet (nicht mit den Lagen der alten)
- [ ] Ein iPhone-Foto im HEIC-Format laden: verständliche Meldung „als JPG speichern“ (kein Hinweis auf Safari)
- [ ] Mit KI-Garten: Screenshot, 3D-Modell (GLB), Konfiguration speichern und Zusammenfassung drucken – öffnet sich jeweils der Speichern-/Drucken-Dialog?
- [ ] Gespeicherte Konfiguration wieder laden, während die Gartenfotos geladen sind: Pool und Garten passen weiter zusammen

### Kundenprojekt speichern und öffnen (neu)
- [ ] Unter „Ergebnis festhalten“ einen Kunden eintragen (z. B. Kundennummer), „Projekt speichern (mit Gartenfotos)“: Speichern-Dialog öffnet sich, Dateiname „<Kunde>-<Datum>.poolmaris“, Größe ca. 10–25 MB: ______ MB
- [ ] App schließen und neu starten → auf dem Startbildschirm „Gespeichertes Kundenprojekt öffnen …“ → Garten und Pool erscheinen wie gespeichert, ohne Rechnen. Dauer: ______ s
- [ ] Gleiche Ansichten wie vor dem Speichern (Hauptfoto, Ansicht 2–4, Lageplan)
- [ ] Projektdatei auf einen anderen Rechner/USB-Stick kopieren und dort öffnen
- [ ] Eine beliebige andere Datei (z. B. ein Foto) über „Projekt öffnen …“ wählen: verständliche Meldung, die laufende Ansicht bleibt
- [ ] **Zurück zur Vorversion:** Installer 1.0.0 über 1.1.0 installieren → App startet (1.0.0 zeigt noch keine Versionsnummer). Danach 1.1.0 wieder darüber installieren → gespeichertes Projekt geht weiterhin auf
- [ ] App neu starten, **Genau** wählen, dieselben Fotos laden, **Zeit stoppen** bis „3D-Garten aus … erstellt“: ______ Minuten
- [ ] Während es rechnet, in ein anderes Programm wechseln und nach 2 Minuten zurück: Ist es spürbar weitergekommen (nicht hängen geblieben)?
- [ ] Task-Manager offen lassen, höchsten Speicherbedarf der App notieren: ______ GB
- [ ] Im Lageplan steht je Foto einer dieser Texte:
  „räumlich eingeordnet“ · „Richtung räumlich eingeordnet, Standort unsicher – nur Startwert, bitte im Lageplan prüfen“ · „Raum-Modell unsicher – bitte einstellen“
- [ ] **Bezugsgegenstand-Test:** Vor dem Fotografieren etwas Auffälliges auf den Rasen legen (z. B. Stab, Gartenschlauch).
  Pool so verschieben, dass er im Hauptfoto genau daneben liegt. Dann alle Ansichten durchschalten:
  Liegt der Pool überall an derselben Stelle neben dem Gegenstand (auf etwa 1 m genau)?
- [ ] Ein Foto, das auf eine Hauswand oder Hecke zeigt (ohne Horizont): Liegt der Pool dort richtig auf dem Boden und nicht zu weit weg?
- [ ] Ein schräg gehaltenes Foto: Steht der Pool darin trotzdem gerade zum Garten?
- [ ] **Genau-Modus, Kamera bewegen:** In einer Fotoansicht die Ansicht mit der Maus etwas zur Seite ziehen.
  Hinter Büschen und Bäumen erscheinen echte Bildteile aus den anderen Fotos statt verschmierter Streifen? Läuft es dabei flüssig?

## 5. Lageplan
- [ ] Richtung eines Fotos am Griff ziehen
- [ ] Standort eines Fotos ziehen, Punkt springt nicht unter dem Finger/der Maus weg
- [ ] Pool im Lageplan ziehen
- [ ] Punkt eines anderen Fotos antippen → Ansicht wechselt auf dieses Foto

## 6. Maßstab nachmessen (neu korrigiert)
- [ ] „Zwei Punkte anklicken“ → zwei Punkte setzen, gelbe Punkte und Linie erscheinen
- [ ] Echte Länge eingeben → „Maßstab übernehmen“ → **gelbe Punkte und Linie verschwinden**
- [ ] Erneut messen, dann „Messen beenden“ ohne Übernehmen → Punkte verschwinden ebenfalls

## 7. Ergebnis festhalten
- [ ] Zusammenfassung drucken / als PDF speichern (keine Preise darin)
- [ ] Screenshot speichern
- [ ] 3D-Datei (GLB) exportieren
- [ ] Konfiguration speichern, App schließen, neu öffnen, Konfiguration laden

## 8. Sicherheit
- [ ] App funktioniert ohne Internet (WLAN aus, App neu starten, Fotos laden)
- [ ] Nirgends erscheinen Preise

## Notizen
Rechner (Modell, Arbeitsspeicher): ________________________________

Auffälligkeiten:
