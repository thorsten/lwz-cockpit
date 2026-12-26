# Entscheidungen und offene Punkte

Neueste oben. Offene Punkte für den Betreiber stehen am Anfang.

## Offen

- **Schreiben ist an der echten Anlage nicht erprobt.** Der Weg über `save.php` ist aus dem Quelltext der Servicewelt
  abgeleitet und nur gegen das nachgebaute ISG getestet. Erster Versuch an der Anlage: etwas Harmloses, etwa die
  Lüfterstufe um eins hoch und zurück. Bis dahin lässt sich mit `READ_ONLY=true` rein lesend fahren.
- **Zeitprogramme mit mehreren Fenstern.** Die Anlage hatte am 26.12.2026 je ein Fenster pro Tag. Dass das ISG weitere
  Fenster als weitere Zahlenpaare in `values: [...]` ausliefert, ist angenommen, nicht gesehen.
- **Fixtures sind selbst gebaut.** `server/testing/mock-isg.ts` bildet den Aufbau der echten Seiten nach (gelesen am
  26.12.2026, ISG plus v12.1.2), ist aber kein Mitschnitt. Besser wären echte, gekürzte Antworten des ISG als Dateien;
  dafür fehlt ein `make samples`, das sie holt.
- **Zugriff auf das Image.** Bei privatem Repository ist auch das Paket in der Registry privat. Entweder das Paket
  öffentlich stellen oder das NAS an `ghcr.io` anmelden.
- **Pipelines sind ungelaufen.** `ci.yml` und `docker.yml` sind noch nie auf GitHub gelaufen, und sie sind ohne Blick in
  die Vorlage (Singoldlive) entstanden: beim ersten Lauf mit ihr abgleichen. Die Versionen der Actions (`@v3` bis `@v6`)
  sind die zuletzt bekannten; Dependabot (`.github/dependabot.yml`) hebt sie an.
- **Feldnamen der Zeitprogramme sind nicht festgeschrieben.** `Isg.save()` lässt Schaltpaare in jedes Feld `val<Zahl>`
  durch, das nicht in `WRITABLE` steht; welche Felder es sind, nennt das ISG auf der Programmseite. Sobald die Nummern an
  der echten Anlage gesehen sind (im Nachbau 238–258, 298–318, 328–348), gehören sie als feste Bereiche in `saveable`.
- **Party- und Ferienprogramm** lassen sich nicht ändern: Die Formularfelder des ISG sind dort mehrfach gleich benannt,
  und blind geschrieben wird nicht.

## Entscheidungen

- **Die Schreibschranke sitzt im ISG-Client.** `Isg.save()` schreibt im Nur-Lese-Modus nie und sonst nur, was `saveable`
  durchlässt: einen Parameter aus `WRITABLE` mit einer Zahl oder ein Schaltpaar (`a;b` mit a < b ≤ 96, unbenutzt
  `128;128`). Vorher prüfte nur der eine Aufrufer in `app.ts`; ein neuer Aufrufer hätte alles schreiben können.
- **Nur unter unverfänglichen Namen erreichbar (DNS-Rebinding).** Ohne Anmeldung schützt die Herkunftsprüfung nicht vor
  einer Webseite, deren DNS-Name auf die Adresse der App zeigt: Für den Browser ist das dieselbe Herkunft. Der Dienst
  antwortet deshalb nur, wenn der `Host` eine IP-Adresse, `localhost`, ein Name ohne Punkt, `*.local` oder `*.home.arpa`
  ist; solche Namen kann niemand von außen vergeben. Alles andere steht in `ALLOWED_HOSTS`. `fritz.box` ist bewusst nicht
  dabei: `.box` ist eine öffentliche Endung.
- **Eigener Endpoint für die Betriebsart.** `PUT /api/mode` statt eines zweiten Rumpfformats auf `POST /api/settings`;
  die Oberfläche kennt den Feldnamen des ISG (`val39`) nicht mehr.
- **Alles Seltene hat ein Alter, keinen Zähler.** Fehlerliste, Einstellungen und Programme liest der Dienst alle zehn
  Minuten, verdichtet wird stündlich, jeweils nach Zeitstempel des letzten Erfolgs. Eine gescheiterte Abfrage schiebt
  dadurch nichts mehr um zehn Abfragen hinaus. `poll(true)` liest alles sofort (dafür: der Testserver in `e2e/`).
- **Schlüssel der Messwerte an einer Stelle.** Ein Schlüssel entsteht aus der Beschriftung auf der ISG-Seite
  (`anlage.vorlauftemp`). Benennt eine neue ISG-Version eine Zeile um, zeigt die Oberfläche dort „–“ und der Verlauf
  beginnt unter neuem Schlüssel. Deshalb stehen alle gezielt verwendeten Schlüssel in `shared/keys.ts`.
- **Schema mit Versionsnummer.** `server/db.ts` führt die Schritte aus `MIGRATIONS` der Reihe nach aus und merkt sich den
  Stand in `PRAGMA user_version`. Eine Datenbank mit höherem Stand wird nicht geöffnet.
- **Die Oberfläche fragt im Takt des Dienstes.** Sie holt den Stand kurz nachdem der Dienst das ISG wieder gelesen haben
  sollte (`pollSeconds` − Alter + 3 s), nicht starr alle 20 s; ohne frische Daten alle 20 s.

- **Kein Next.js, sondern Node-Dienst plus Vite-App.** Der Kern ist ein Dauerläufer (Abfrage jede Minute, Warteschlange
  zum ISG, Zwischenspeicher, SQLite). Next.js ist auf einzelne Anfragen ausgelegt; Server-Rendering und SEO braucht eine
  App im Heimnetz nicht.
- **Dienst ohne Build und ohne Laufzeit-Abhängigkeiten.** Node führt TypeScript direkt aus. Das Image besteht aus Node,
  `server/` und der gebauten Oberfläche; es gibt nichts, was auf dem NAS veraltet. Preis: nur löschbare Typ-Syntax.
- **oxlint und oxfmt statt Mago.** Die Vorlage prüft PHP mit Mago (Lint, Format, Analyse). Für ein reines
  TypeScript-Projekt übernehmen oxlint (Regeln für TypeScript, React, Barrierefreiheit, Importe, Vitest; Kategorien
  „correctness“ und „suspicious“ als Fehler) und oxfmt, die Analyse macht `tsc` mit denselben strengen Schaltern wie in
  der Vorlage. Ausnahmen stehen mit Begründung an der Stelle im Code (`oxlint-disable-next-line`); für das nachgebaute
  ISG ist `consistent-function-scoping` aus, damit die Seiten beieinander bleiben.
- **Checks laufen mit dem Node des Rechners**, nicht in einem Container wie in der Vorlage (`LOCAL=1` entfällt): Es gibt
  keine Datenbank und kein PHP, die einen Container nötig machten.
- **90 % Abdeckung, getrennt für Dienst und Oberfläche**, je ein Vitest-Lauf mit eigenem Gate (Zeilen, Anweisungen,
  Funktionen, Zweige). Ausgenommen: `server/main.ts`, `web/src/main.tsx` (Einstiege, mit Playwright geprüft) und
  `server/testing/` (das nachgebaute ISG).
- **E2E gegen den echten Dienst.** Playwright und Lighthouse starten `e2e/server.ts`: der echte Dienst mit gebauter
  Oberfläche vor dem nachgebauten ISG. Ein Steuerkanal schaltet den Nachbau um (Ausgangszustand, nicht erreichbar,
  Fehlerliste). Die Tests laufen nacheinander, weil sie sich ein ISG teilen.
- **Lighthouse-Budget:** Barrierefreiheit und Best Practices je ≥ 0,95, Performance ≥ 0,9, CLS ≤ 0,1, LCP ≤ 2,5 s,
  höchstens 600 kB je Seite. Dafür packt der Dienst Text mit gzip, und Diagramme halten ihren Platz schon beim Laden frei.
- **Image nach GHCR, für amd64 und arm64.** Entspricht „gebaut wird ausschließlich in GitHub Actions“; das NAS zieht nur.
  `docker.yml` läuft nach grüner CI auf `main` und bei Tags `v*.*.*`.
- **Benanntes Volume statt Ordnerfreigabe auf dem NAS.** Der Container läuft als `node` (UID 1000) und dürfte in einen
  vom NAS angelegten Ordner nicht schreiben. Port 8180 statt 8080, weil 8080 auf dem NAS oft belegt ist.
- **Keine PWA.** Die App läuft nur über HTTP vom NAS; ohne HTTPS gibt es weder Installation noch Offline-Hülle.
- **Gestaltung: Hydraulikschema.** Die Übersicht zeigt die Anlage so, wie ein Heizungsbauer sie zeichnet: Luft links,
  Wärmepumpe in der Mitte, Heizung und Warmwasser rechts, dazwischen Leitungen, deren Striche wandern, solange etwas
  fließt. Farben nach Konvention: Vorlauf rot, Rücklauf blau, Luft grün, sonst Tusche auf Millimeterpapier; dunkel als
  Blaupause. Schrift: Barlow und Barlow Semi Condensed (an DIN-Beschriftung angelehnt), selbst ausgeliefert.
  Flächen und Bedienelemente haben runde Ecken; Schaltflächen sind leicht erhaben und sinken beim Drücken ein, damit
  sie als Schaltflächen erkennbar sind. Umschalter System, Hell, Dunkel; die Wahl bleibt im Browser.
- **Nach dem Schreiben sofort neu lesen.** Der Dienst liest die betroffene Seite nach `save.php` neu und zeigt, was die
  Anlage übernommen hat. Das kostet einige Sekunden und bleibt so, bis das Schreiben an der Anlage erprobt ist.
- **Einstellungen und Programme im Speicher.** Der Dienst liest sie im Hintergrund alle zehn Minuten; die Oberfläche
  bekommt sie sofort. Änderungen an der Anlage selbst erscheinen deshalb bis zu zehn Minuten später („Neu lesen“).
- **Tageswerte:** Die Zähler „… TAG“ des ISG laufen über den Tag hoch (am 26.12.2026 beobachtet); der letzte Wert des
  Tages ist die Tagessumme. Die Arbeitszahl ist Wärme (Heizen + Warmwasser) durch Strom (Heizen + Warmwasser).
- **Heizleistung ist berechnet**, nicht gemessen: Volumenstrom × Spreizung × 4,18 / 60. So heißt sie auch auf der Seite.
