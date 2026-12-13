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

### Podcast-Feed

- `/feed.xml` ist ein privater Podcast-Feed (`itunes:block`) mit denselben Sendungen. Sendungen über mehrere Stunden erscheinen als „Teil 1/2“ usw.
- `/api/episode/<BR-Sendungs-ID>.m4a` (bzw. `-2.m4a` für die zweite Stunde) liefert BRs MP4-Stundenaufnahme unverändert durchgereicht. BRs Server nennt keine Dateigröße, ignoriert Range-Anfragen und meldet `video/mp4`; damit kann Apple Podcasts nicht abspielen. Die Route ergänzt Größe (aus BRs ETag), Byte-Ranges und `audio/x-m4a`, setzt die M4A-Marke im `ftyp` und hängt Tags samt Cover an das Ende von `moov` an. Der Ton und alle Offsets bleiben unverändert (`lib/byte-range.ts`, `lib/mp4-metadata.ts`).
- Range-Anfragen werden emuliert: BR liefert immer von Anfang an, die Route verwirft die Bytes davor. Ein Sprung ans Ende dauert daher einige Sekunden.
- `/api/artwork/<ID>.jpg` und `/api/artwork/show.jpg` erzeugen quadratische Bilder (1400 px) aus BRs 16:9-Bildern (`lib/artwork.ts`).

## Tests

```bash
npm test
```

Benötigt Node.js 22.18 oder neuer.

## Bekannte Grenzen

Die Aufnahmen beginnen zur vollen Stunde, also mit den Nachrichten vor der Sendung.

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
