# Homepage auf GitHub Pages

Stand: 29.12.2026. Status: vom Betreiber freigegeben (Plan: `docs/superpowers/plans/2026-12-29-homepage.md`).

Bei der Planung geändert: Screenshots als JPEG statt WebP (Playwright schreibt kein WebP); zehn statt sechzehn Bilder
(vier Seiten am Desktop hell und dunkel, die Übersicht am Telefon hell und dunkel); die Logik des Umschalters liegt in
`web/src/theme-core.ts` und ist dort mit Vitest geprüft, `site/theme.ts` ist ein Einstieg und mit Playwright geprüft;
`shared/colors.css` enthält auch den Block `@theme inline`; die Hilfen für den Build stehen in `scripts/site-html.ts`.

## Ziel

Eine statische Homepage für LWZ Cockpit auf GitHub Pages. Sie richtet sich an andere Besitzer einer Stiebel Eltron LWZ:
Was die App kann, wie sie aussieht, wie man sie auf einem NAS startet. Die App ist bisher nur an einer LWZ 304 Trend
erprobt; die Seite sucht ausdrücklich weitere Tester.

Erfolg heißt: Nach einem Release-Tag steht unter der Pages-Adresse des Repositorys eine Seite, die aktuelle Screenshots
zeigt, zur Installation führt und zu Berichten über weitere Anlagen einlädt. Sie besteht dieselben Prüfungen wie die App
(axe hell und dunkel, Lighthouse-Budget) und lädt nichts von fremden Hosts.

## Abgrenzung

Nicht Teil dieses Schritts:

- Eine deutsche Fassung. Die Seite ist englisch wie die README; nur die Überschrift „Impressum“ bleibt deutsch.
- Eine eigene Domain.
- Echte Screenshots einer Anlage.
- Blog, Changelog-Seite, Suche.

## Rahmen

- Das Repository ist öffentlich. Pages-Quelle „GitHub Actions“ stellt der Betreiber einmal in den Einstellungen ein.
- Keine Logos, Marken oder Produktfotos von Stiebel Eltron. Footer jeder Seite: „Not affiliated with Stiebel Eltron.“
- Keine Cookies, kein Tracking, keine Drittanbieter-Skripte, keine extern geladenen Fonts, kein CDN.
- Keine erfundenen Daten: Screenshots stammen aus dem nachgebauten ISG und tragen den Hinweis
  „Example data from a simulated plant“.

## Aufbau

```
site/
  index.html        Homepage
  imprint.html      Impressum
  privacy.html      Datenschutz
  site.css          Tailwind, Barlow, Farben aus shared/colors.css
  theme.ts          Umschalter für das Farbschema
  theme.test.ts     Vitest
  public/shots/     Screenshots, beim Build erzeugt, nicht im Repository
shared/colors.css   Farbwerte hell und dunkel, von web/src/style.css und site/site.css importiert
vite.site.config.ts root: 'site', Einstiege index, imprint, privacy, Ausgabe nach site-dist/
scripts/screenshots.ts
.github/workflows/pages.yml
.github/ISSUE_TEMPLATE/plant-report.yml
e2e/site.spec.ts
lighthouserc.site.json
```

- `shared/colors.css`: Die Blöcke mit `--paper`, `--panel`, `--ink`, `--muted`, `--line`, `--flow`, `--return`, `--air`,
  `--warn`, `--bad`, `--grid` (hell, dunkel per Medienabfrage, dunkel und hell per `data-theme`) ziehen aus
  `web/src/style.css` um. Die App sieht danach unverändert aus.
- `site/site.css` importiert Tailwind, die Barlow-Schriften aus `@fontsource` und `shared/colors.css`.
- `site/theme.ts`: gleiche Logik wie `web/src/theme.ts` (System, Hell, Dunkel; gespeichert unter `lwz-theme` im
  `localStorage`), ohne React. Ein kleines Inline-Skript im `<head>` setzt `data-theme` vor dem ersten Zeichnen.
- Kein React auf der Homepage. Das einzige JavaScript ist der Umschalter.
- `site-dist/` und `site/public/shots/` stehen in `.gitignore`.
- Die Version kommt beim Build aus der Umgebung (`SITE_VERSION`, im Workflow der Tag, lokal `package.json`) und steht im
  Abschnitt „Get started“ mit Link auf das Release.

## Screenshots

`scripts/screenshots.ts` startet `e2e/server.ts` (Dienst vor dem nachgebauten ISG) auf einem freien Port und nimmt mit
Playwright auf:

| Seite     | Datei               |
| --------- | ------------------- |
| Übersicht | `overview-<v>.webp` |
| Verlauf   | `history-<v>.webp`  |
| Steuern   | `control-<v>.webp`  |
| Programme | `programs-<v>.webp` |

`<v>` ist `light-desktop`, `dark-desktop`, `light-mobile`, `dark-mobile`. Desktop 1280×800, Telefon wie `Pixel 7` in
`playwright.config.ts`, Sprache `de-DE`, Zeitzone `Europe/Berlin`. Das Skript wartet, bis die Seite Daten zeigt.
Die Bilder werden als `<picture>` mit `prefers-color-scheme` eingebunden, mit `width`/`height`; alle außer dem ersten
mit `loading="lazy"`.

Chromium kommt von Playwright oder aus `CHROME_PATH`, wie bei `make e2e`.

## Inhalt der Homepage

Englisch, eine Seite, von oben nach unten:

1. **Kopf**: „LWZ Cockpit“. Satz: „A local web app for Stiebel Eltron LWZ heat pumps with ISG plus: the plant as a
   schematic, history, setpoints and weekly programs, in your home network.“ Darunter klein: „So far tested on one
   LWZ 304 Trend. Looking for testers.“ Buttons „Get started“ (Anker zur Installation) und „GitHub“. Screenshot
   der Übersicht.
2. **Features**: vier Kacheln mit Screenshot: Übersicht als Anlagenschema mit Live-Werten; Verlauf über bis zu 30 Tage
   und Tageswerte; Sollwerte und Betriebsart, nur mit Rückfrage; Zeitprogramme als Wochenplan. Ein Satz zu hell/dunkel
   und Telefon.
3. **Two sources**: ISG plus (lesen und schreiben); Föhn über die Serviceschnittstelle (nur lesen, „experimental,
   mapping not yet verified on every plant“), Link auf Föhn.
4. **Help wanted**: „The Cockpit has only run on a single LWZ 304 Trend so far. If you have another LWZ model, or use
   Föhn instead of an ISG, please try it and report what works and what doesn't.“ Empfehlung `READ_ONLY: 'true'` für
   den ersten Versuch. Button „Report your plant“ auf `issues/new?template=plant-report.yml`.
5. **Safety**: schreibt nur freigegebene Werte, nur innerhalb der Grenzen des ISG, nur nach Bestätigung; keine
   Anmeldung, deshalb nur fürs Heimnetz; keine Cloud, kein Tracking.
6. **Get started**: Inhalt von `compose.nas.yaml` als Codeblock (beim Build aus der Datei gelesen, nicht abgeschrieben),
   Hinweis auf `SOURCE=foehn`, Link auf die Variablentabelle der README, aktuelle Version mit Link aufs Release.
7. **Footer** (jede Seite): „Not affiliated with Stiebel Eltron.“, MIT-Lizenz, GitHub, Impressum, Privacy.

Icon: `web/public/icon.svg`.

## Impressum

`site/imprint.html`, Überschrift „Impressum“, Angaben nach § 5 DDG wie vom Betreiber geliefert: Name, Anschrift in
Schwabmünchen, E-Mail. Name, Anschrift und E-Mail stehen damit öffentlich im Repository; das ist so gewollt.

## Datenschutz

`site/privacy.html`, nur was tatsächlich geschieht:

- Verantwortlicher: wie im Impressum.
- Hosting bei GitHub Pages (GitHub, Inc.). GitHub verarbeitet beim Abruf Server-Logs mit IP-Adresse; Rechtsgrundlage
  Art. 6 Abs. 1 lit. f DSGVO; Link auf das GitHub Privacy Statement.
- Keine Cookies, keine Statistik, keine externen Inhalte.
- Das gewählte Farbschema liegt nur im `localStorage` des Browsers und wird nicht übertragen.
- Die App selbst läuft im Heimnetz des Nutzers und sendet nichts an den Betreiber.
- Rechte der Betroffenen (Auskunft, Berichtigung, Löschung, Einschränkung, Widerspruch, Beschwerde); Aufsichtsbehörde
  Bayerisches Landesamt für Datenschutzaufsicht (BayLDA).

Kein Rechtsrat; der Betreiber lässt den Text bei Bedarf gegenlesen.

## Issue-Vorlage

`.github/ISSUE_TEMPLATE/plant-report.yml`, Titel „Plant report: <model>“, Felder: Modell (Pflicht), Firmware, Quelle
(ISG plus / Föhn, Pflicht), Cockpit-Version, was stimmt, was falsch ist oder „–“ zeigt, Screenshots (optional). Hinweis
im Formular: keine Zugangsdaten oder Adressen aus dem eigenen Netz posten.

## Build und Veröffentlichung

- `make site`: `scripts/screenshots.ts`, dann `vite build --config vite.site.config.ts`.
- `make site-dev`: Vite-Dev-Server für `site/` (Screenshots vorher einmal mit `make site`).
- `.github/workflows/pages.yml`: Auslöser Tags `v*.*.*` und `workflow_dispatch`. Rechte `contents: read`,
  `pages: write`, `id-token: write`; `concurrency: pages`. Schritte: Checkout, Node 26, `make install`,
  `npx playwright install --with-deps chromium`, `make site` mit `SITE_VERSION` aus dem Tag,
  `actions/upload-pages-artifact` (`site-dist/`), `actions/deploy-pages`.
- Die Seite zeigt damit immer den Stand eines Releases, nicht unveröffentlichte Änderungen auf `main`.

## Prüfungen

- Playwright: neues Projekt `site` mit `e2e/site.spec.ts` gegen `vite preview --config vite.site.config.ts`. Prüft: alle
  drei Seiten laden, Links im Footer führen auf existierende Seiten, keine Anfrage an einen anderen Host als den der
  Seite, axe ohne Verstöße hell und dunkel, Umschalter wechselt das Farbschema.
- Lighthouse: `lighthouserc.site.json` mit `staticDistDir: site-dist`, drei Seiten, dasselbe Budget wie die App.
- `make check` und `ci.yml` bekommen `make site`, das Playwright-Projekt und den zweiten Lighthouse-Lauf. Erwartet:
  rund 30 s mehr.
- Abdeckung: `site/theme.ts` mit `site/theme.test.ts` im Vitest-Lauf der Oberfläche (`include` erweitert).
  `scripts/screenshots.ts` ist ausgenommen wie die Einstiege, weil es nur Playwright steuert; die Ausnahme steht in
  `docs/DECISIONS.md`.

## Doku

- README: Link auf die Homepage.
- `docs/DECISIONS.md`: Homepage auf Pages bei Release-Tags; Screenshots aus dem Nachbau; Farben in `shared/colors.css`;
  Ausnahme `scripts/screenshots.ts` von der Abdeckung; Impressum und Datenschutz.
- CLAUDE.md: `site/` und `make site` im Abschnitt Stack.

## Risiken

- Lighthouse-Budget (600 kB) mit acht Bildern im Viewport-Umfeld: WebP mit Qualität um 80, nur das erste Bild sofort.
- Screenshots hängen an der Oberfläche: Ändert sich eine Seite stark, wartet das Skript auf ein anderes Merkmal und
  scheitert laut statt ein leeres Bild zu liefern.
