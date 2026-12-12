# Zündfunk Direkt

Minimaler, bildschirmfüllender Next.js/Vercel-Player für die neuesten Zündfunk-Sendungen.

## Lokal starten

```bash
npm install
npm run dev
```

Dann `http://localhost:3000` öffnen.

## Auf Vercel veröffentlichen

1. Ordner in ein neues GitHub-Repository kopieren und pushen.
2. Auf Vercel **Add New → Project** wählen.
3. Repository importieren.
4. Framework Preset **Next.js** verwenden und deployen.

Es werden keine Environment Variables benötigt.

## Funktionsweise

- `/api/episodes` liest aus dem BR-Programmkalender die Zündfunk-Sendungen der letzten zehn Tage und lädt deren Detailseiten.
- Datum, Sendezeit, Titel, Moderation und Bild stammen aus den dafür vorgesehenen Elementen der Detailseite (`lib/br.ts`).
- Die Antwort wird bis 20:00 Uhr gecacht. Konnten einzelne BR-Seiten nicht geladen werden, nur fünf Minuten.
- BR archiviert das Programm in Stundenblöcken. Die Links werden aus Datum und Berliner Sommer-/Winterzeit erzeugt (`lib/stream.ts`).
- Sendungen über mehrere Stunden werden von `/api/stream` zu einer durchgehenden Playlist verbunden.
- Browser mit eigener HLS-Unterstützung (Safari, neuere Chrome-Versionen) spielen nativ; andere verwenden `hls.js`.

## Tests

```bash
npm test
```

Benötigt Node.js 22.18 oder neuer.

## Bekannte Grenzen

Der Archivlink ist eine nicht dokumentierte BR-URL-Konvention. Ändert BR das Schema, muss `lib/stream.ts` angepasst werden, bei geändertem HTML `lib/br.ts`.

## Playback behavior

BR archive URLs represent complete hourly streams. The app uses the real schedule time from the BR page and seeks to the correct minute automatically. Clicking an episode selects it and starts playback immediately when the browser permits it.

## Playback resume

Playback progress is stored locally in the browser. Clicking an episode resumes five seconds before the last saved position. Progress entries are automatically removed when an episode is no longer present in BR's current episode list.


## Interface

- Maximal sechs Sendungen in einem 2 × 3 Raster
- Großer, dauerhaft sichtbarer Player ohne Seitennavigation
- Eigene Play/Pause- und Sprungsteuerung
- Fortschrittsanzeige und automatisches Fortsetzen
- Disclaimer und BR-Link im Info-Dialog
- Auf normalen Desktop- und Smartphone-Displays ohne Scrollen ausgelegt
