# Entscheidungen und offene Punkte

Neueste oben. Offene Punkte für den Betreiber stehen am Anfang.

## Offen

- **Homepage: einmal Pages einrichten.** In den Einstellungen des Repositorys Pages > Source „GitHub Actions“ wählen
  und unter Environments > github-pages > Deployment branches and tags eine Regel für Tags `v*.*.*` ergänzen. Ohne die
  Regel weist GitHub das Deployment zu einem Release-Tag ab; nur ein Start von Hand auf `main` ginge durch.
- **Föhn ist an keiner Anlage erprobt, die Zuordnung auch nicht.** `server/foehn-map.ts` bildet die Register von Föhn
  (Firmware 4.39 und 5.39) auf die Schlüssel des ISG ab. Geprüft ist das am Quelltext von Föhn 0.2 und an dessen
  Registertabelle, nicht an einer Wärmepumpe. Vor dem Vertrauen: Übersicht mit der Anzeige an der Anlage vergleichen.
  Besonders unsicher: die Einheit der Lüfterdrehzahlen (`sGlobal.*VentilatorSpeed`, hier als Hz gezeigt, Föhn nennt
  keine), welcher der drei Lüfter Zuluft, Abluft und Fortluft ist, und ob `sGlobal.insideTemp` der Raumfühler von HK1 ist.
- **Über Föhn wird nicht geschrieben.** Sollwerte, Betriebsart und Zeitprogramme sind mit `SOURCE=foehn` nur Anzeige.
  Schreiben kommt erst, wenn die gelesenen Werte an einer Anlage stimmen; dann braucht es ein eigenes `WRITABLE` für
  Föhn und das Token von Föhn als Secret.
- **Zeitfenster über Mitternacht zeigt die App mit Föhn nicht.** Die LWZ kennt Schaltpaare wie 22:00 bis 06:00, der
  Vertrag der App (`Range`) nicht. Ein solches Programm zeigt die App nicht:
  Unter „Programme“ steht stattdessen, welches Schaltpaar es ist. Die anderen Programme bleiben sichtbar.
- **Der Föhn-Nachbau ist selbst gebaut.** `server/testing/mock-foehn.ts` folgt `src/api.rs` und `src/store.rs` von Föhn
  (28.12.2026), ist aber kein Mitschnitt.
- **Schreiben ist an der echten Anlage nicht erprobt.** Der Weg über `save.php` ist aus dem Quelltext der Servicewelt
  abgeleitet und nur gegen das nachgebaute ISG getestet. Erster Versuch an der Anlage: etwas Harmloses, etwa die
  Lüfterstufe um eins hoch und zurück. Bis dahin lässt sich mit `READ_ONLY=true` rein lesend fahren.
- **Zeitprogramme mit mehreren Fenstern.** Die Anlage hatte am 26.12. und am 29.12.2026 je ein Fenster pro Tag. Dass
  das ISG weitere Fenster als weitere Zahlenpaare in `values: [...]` ausliefert, ist angenommen, nicht gesehen.
- **Der Mitschnitt zeigt nur eine ruhende Anlage ohne Fehler.** Nicht gesehen und im Nachbau deshalb selbst gebaut:
  die Zeilen `VERDICHTER` und `HEIZEN` auf der Statusseite bei laufendem Verdichter und eine Fehlerliste mit Eintrag
  (Spalten und Datumsformat sind geraten). Bei Gelegenheit mit `make samples` nachholen, während der Verdichter läuft.
- **Zugriff auf das Image.** Bei privatem Repository ist auch das Paket in der Registry privat. Entweder das Paket
  öffentlich stellen oder das NAS an `ghcr.io` anmelden.
- **Pipelines sind ungelaufen.** `ci.yml` und `docker.yml` sind noch nie auf GitHub gelaufen, und sie sind ohne Blick in
  die Vorlage (Singoldlive) entstanden: beim ersten Lauf mit ihr abgleichen. Die Versionen der Actions (`@v3` bis `@v6`)
  sind die zuletzt bekannten; Dependabot (`.github/dependabot.yml`) hebt sie an.
- **Party- und Ferienprogramm** lassen sich nicht ändern: Die Formularfelder des ISG sind dort mehrfach gleich benannt,
  und blind geschrieben wird nicht.

## Entscheidungen

- **Schaltpaare nur in die Felder der drei Zeitprogramme.** `saveable` ließ ein Schaltpaar bisher in jedes Feld
  `val<Zahl>` durch, das nicht in `WRITABLE` steht, weil die Nummern nur aus dem Nachbau bekannt waren. Der Mitschnitt
  vom 29.12.2026 nennt sie: 238–258 (Heizen), 298–318 (Warmwasser), 328–348 (Lüften), je 7 Tage mal 3 Paare. Sie
  stehen als `PROGRAM_FIELDS` in `server/isg.ts`, und `Isg.save()` lehnt ein Schaltpaar in jedem anderen Feld ab.
  Nennt eine andere ISG-Version andere Nummern, scheitert das Speichern eines Programms mit „Nicht zum Schreiben
  freigegeben“, statt in ein fremdes Feld zu schreiben: dann neu mitschneiden und die Bereiche anpassen.
- **Fixtures des ISG sind Mitschnitte.** `server/testing/fixtures/isg/` enthält die zwölf Seiten, die der Dienst
  liest, von einem echten ISG plus v12.1.2 (LWZ 304 Trend, 29.12.2026, 08:22, Anlage im Leerlauf). `make samples`
  schneidet sie nur lesend mit, `make fixtures` kürzt sie auf `<form id="werte">` und die Versionsnummer
  (`trimSample()` in `scripts/samples.ts`): Kopf, Menü und Fuß der Servicewelt mit Skripten, Hotline und Copyright
  kommen nicht ins Repository, am Formular ändert sich kein Zeichen. Geprüft vor dem Einchecken: keine Seriennummer,
  MAC, Adresse oder E-Mail. Die Parser-Tests lesen die Dateien direkt. `mock-isg.ts` liefert sie aus und setzt nur
  ein, was `save.php` ändern würde (Sollwerte, Betriebsart, Schaltpaare); im Ausgangszustand ist jede Antwort
  byte-gleich mit der Datei, und ein Test hält das fest. Der Nachbau startet deshalb wie der Mitschnitt mit stehendem
  Verdichter. Was er darüber hinaus selbst baut, steht in seinem Kopf und unter „Offen“.
- **Tageswert ist der Stand vor dem Zurücksetzen, nicht der letzte des Tages.** Die LWZ setzt `WM … TAG` und
  `P … TAG` nach ihrer eigenen Uhr zurück, und die ging am 28.12.2026 rund 42 Minuten vor: Der Sprung kam um 23:17:55,
  von 22,066 auf 0,066 kWh. Der letzte Stand des Kalendertags war deshalb nur der Rest danach (0,1 statt 22 kWh).
  `Store.record()` erkennt, dass ein Zähler fällt, und merkt sich den Stand davor als `total` des Tages, den der Sprung
  abschließt: bis 12 Uhr der Vortag, danach derselbe Tag. So stimmt es auch, wenn die Uhr der Anlage nachgeht. Die
  Tabelle zeigt `total`, für den laufenden Tag den letzten Stand. Tage vor dieser Änderung füllt der Schema-Schritt aus
  den Rohdaten nach. Die Anlage nimmt beim Zurücksetzen nur die ganzen kWh heraus und zählt sie erst dann zur Summe;
  der Tageswert enthält also bis zu 1 kWh Rest vom Vortag, wie an der Anlage selbst angezeigt.
- **Releases von Hand angestoßen, in Actions veröffentlicht.** `make release VERSION=x.y.z` (`scripts/release.sh`)
  prüft, dass man auf `main` mit sauberem Arbeitsbaum steht und `CHANGELOG.md` einen Abschnitt für die Version hat,
  setzt die Version, committet, lässt `make check` laufen und setzt erst dann den Tag. Gepusht wird von Hand: Der Tag
  löst `docker.yml` (Image `X.Y.Z` und `X.Y`) und `release.yml` (GitHub-Release mit dem Abschnitt aus dem Changelog)
  aus, und das lässt sich nicht zurücknehmen. Kein Werkzeug, das Versionen aus Commits errät: Das Changelog schreibt
  ein Mensch für den, der die Anlage betreibt. Die erste Version heißt 0.1.0; `package.json` stand bis dahin ohne
  Bedeutung auf 0.2.0.
- **-60 °C von Föhn heißt: kein Fühler.** Die LWZ meldet für einen nicht angeschlossenen Temperaturfühler -60 °C. An
  einer Anlage mit Föhn 0.3.3 ohne Raumfühler, Solar und zweiten Heizkreis galt das für `sGlobal.insideTemp`,
  `sGlobal.collectorTemp` und `sGlobal.flowTempHC2`. `server/foehn-map.ts` macht aus jedem Wert in °C, der genau -60
  ist, einen fehlenden Wert: Die Oberfläche zeigt „–“, der Verlauf bekommt nichts. Ein echter Messwert von -60 °C kommt
  an einer Wärmepumpe im Haus nicht vor. Was vor dieser Änderung schon als -60 °C im Verlauf steht, bleibt dort.
- **Alte Werte von Föhn sind keine aktuellen.** Föhn meldet sich als verbunden, sobald der Anschluss offen ist, und
  behält die zuletzt gelesenen Werte. Ist die Wärmepumpe aus oder das Kabel ab, sähe die Übersicht sonst „aktuell“ aus
  und der Verlauf bekäme gerade Striche. Jeder Wert trägt bei Föhn den Zeitpunkt des Lesens (`updated`): Ist auch der
  jüngste Wert der Statusregister älter als 15 Minuten, scheitert die Abfrage mit einer Meldung, und es wird nichts
  aufgezeichnet. Wer Föhn seltener als alle 15 Minuten lesen lässt, bekommt diese Meldung zu Unrecht.
- **Ein nicht darstellbares Programm trifft nur sich selbst.** `Program` hat dafür `error`: Die Quelle liefert das
  Programm dann ohne Tage und mit dem Grund. Vorher scheiterte das Lesen aller drei Programme, und der Dienst zeigte
  den zuletzt gelesenen Stand weiter.
- **Sollwerte und Programme von Föhn bei jeder Abfrage.** Föhn antwortet aus dem Speicher (`Source.refreshMs = 0`),
  das ISG braucht 2 s je Seite und bleibt bei zehn Minuten. So fehlt nach dem Start von Föhn nichts zehn Minuten lang.
- **Föhn als zweite Quelle hinter einer Schnittstelle.** `SOURCE=foehn` liest aus der REST-API von
  [Föhn](https://github.com/thorsten/foehn) statt vom ISG. `server/app.ts` kennt nur `Source` (`server/source.ts`);
  das ISG (`isgSource`) und Föhn (`foehnSource`) setzen sie um. Abfragetakt, Zwischenspeicher, Verlauf und die Prüfung
  der Anfragen gibt es dadurch einmal. Entwurf: `docs/superpowers/specs/2026-12-28-foehn-source-design.md`.
- **Föhn-Werte unter den Schlüsseln des ISG.** Statt eigener Schlüssel je Quelle bildet `server/foehn-map.ts` die
  Register auf `shared/keys.ts` ab, mit Beschriftung, Gruppe und Einheit des ISG (Tageszähler Wh → kWh, Summen
  kWh → MWh). Oberfläche und Verlauf merken nicht, woher ein Wert kommt, und wer die Quelle wechselt, behält seinen
  Verlauf. Stimmt eine Einheit nicht, entfällt der Wert. Was nicht zugeordnet ist, steht unter „Werte“ als
  `foehn.<register>.<feld>` und kommt nicht in den Verlauf (`Entry.history`).
- **Mit Föhn nur lesend, und das an zwei Stellen.** `foehnSource` hat keinen `writer`, also lehnt `app.ts` jede
  schreibende Anfrage mit 403 ab, egal was `READ_ONLY` sagt. Und der Client `Foehn` hat keine Methode für `PUT`,
  `refresh` oder `raw`. Ein Token für Föhn braucht die App deshalb nicht.
- **Quelle falsch eingestellt: nicht starten.** Unbekanntes `SOURCE` oder `SOURCE=foehn` ohne `FOEHN_URL` beendet den
  Dienst beim Start mit einer Meldung, statt still vom ISG zu lesen.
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
  Funktionen, Zweige). Ausgenommen: `server/main.ts`, `web/src/main.tsx`, `site/theme.ts` (Einstiege, mit Playwright
  geprüft), `scripts/screenshots.ts` (steuert nur Playwright), `scripts/run-samples.ts` (Einstieg von `make samples` und `make fixtures`)
  und `server/testing/` (das nachgebaute ISG).
- **Homepage auf GitHub Pages, bei jedem Release.** `site/` ist eine eigene, statische Vite-Seite ohne React, englisch
  wie die README; `pages.yml` baut und veröffentlicht sie bei Tags `v*.*.*` und von Hand. So zeigt sie den Stand eines
  Releases, nicht unveröffentlichte Änderungen. Entwurf: `docs/superpowers/specs/2026-12-29-homepage-design.md`.
- **Screenshots aus dem Nachbau, bei jedem Build neu.** `scripts/screenshots.ts` nimmt die App vor dem nachgebauten ISG
  auf; die Bilder sind als Beispieldaten gekennzeichnet und kommen nicht ins Repository. JPEG (Qualität 70) statt WebP,
  weil Playwright kein WebP schreibt und das Projekt keine Bildbibliothek hat. Die Desktop-Bilder gibt es zusätzlich
  mit 720 px Breite fürs Telefon (`srcset`), sonst reißt die Homepage auf dem Telefon das Lighthouse-Budget (LCP).
- **Hero als `<picture>`, Kacheln mit zwei Bildern.** Das große erste Bild wählt der Browser über
  `prefers-color-scheme` selbst und lädt nur eins; den Umschalter bildet `site/theme.ts` über das `media`-Attribut ab.
  Die Kacheln liegen unterhalb und laden lazy; das ausgeblendete Schema lädt der Browser dort gar nicht.
- **Farben und Farbschema einmal.** `shared/colors.css` und `web/src/theme-core.ts` nutzen App und Homepage gemeinsam.
- **Impressum und Datenschutz** stehen auf der Homepage (`site/imprint.html`, `site/privacy.html`). Name, Anschrift und
  E-Mail des Betreibers stehen damit öffentlich im Repository; das ist gewollt.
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
