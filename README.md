# LWZ Cockpit

Eigene Web-App für die Stiebel Eltron LWZ 304 Trend mit ISG plus. Ein kleiner Dienst im Heimnetz liest die
Servicewelt-Seiten des ISG, speichert den Verlauf und liefert die Oberfläche aus: die Anlage als Schema mit
Live-Werten, Diagramme über bis zu 30 Tage, Sollwerte und Betriebsart, Zeitprogramme als Wochenplan.

Kein Angebot von Stiebel Eltron. Die App hat keine Anmeldung und gehört nur ins Heimnetz.

- Dienst: Node 26, TypeScript, ohne Laufzeit-Abhängigkeiten, Verlauf in SQLite (`server/`)
- Oberfläche: React 19, TypeScript, Tailwind CSS 4, Vite (`web/`), hell und dunkel
- API-Vertrag für beide Seiten: `shared/types.ts`

## Auf dem NAS starten

Das Image baut GitHub Actions und legt es unter `ghcr.io/thorsten/lwz-cockpit` ab. Auf dem UGREEN NAS in der
Docker-App ein Projekt anlegen und den Inhalt von [`compose.nas.yaml`](compose.nas.yaml) einfügen, `ISG_URL` anpassen,
starten. Die App läuft dann unter `http://<nas>:8180`.

Ist das Repository privat, ist es auch das Image: Dann das Paket in den GitHub-Einstellungen auf öffentlich stellen
oder das NAS einmal an `ghcr.io` anmelden (Token mit `read:packages`).

| Variable           | Standard               | Bedeutung                                                |
| ------------------ | ---------------------- | -------------------------------------------------------- |
| `ISG_URL`          | `http://192.168.2.147` | Adresse des ISG                                          |
| `SOURCE`           | `isg`                  | `foehn`: aus Föhn lesen statt vom ISG, dann nur lesend   |
| `FOEHN_URL`        | leer                   | Adresse von Föhn, z. B. `http://raspi:8580`              |
| `POLL_SECONDS`     | `60`                   | Abfrageintervall, mindestens 20                          |
| `RAW_DAYS`         | `30`                   | danach werden Messwerte auf 15-Minuten-Mittel verdichtet |
| `READ_ONLY`        | `false`                | `true`: nur anzeigen, nichts schreiben                   |
| `ALLOWED_HOSTS`    | leer                   | weitere Namen, unter denen die App antwortet (mit Komma) |
| `PORT`, `DATA_DIR` | `8080`, `/data`        | Port im Container, Ablage der Datenbank                  |

Die App antwortet nur unter Namen, die eine fremde Webseite nicht übernehmen kann: IP-Adressen, `localhost`, Namen ohne
Punkt (`nas`), `*.local` und `*.home.arpa`. Ist sie unter einem anderen Namen erreichbar, etwa hinter einem Reverse
Proxy, gehört der Name in `ALLOWED_HOSTS`. Das schützt vor DNS-Rebinding: Ohne Anmeldung wäre eine Webseite, die ihren
Namen auf die Adresse der App zeigen lässt, sonst dieselbe Herkunft und dürfte schreiben.

### Ohne ISG: Föhn

Wer kein ISG hat, kann die Wärmepumpe mit [Föhn](https://github.com/thorsten/foehn) über die Serviceschnittstelle
lesen und das Cockpit davor stellen: `SOURCE=foehn` und `FOEHN_URL=http://<raspi>:8580`. Das Cockpit zeigt dann
Übersicht, Verlauf, Werte, Sollwerte und Zeitprogramme, ändert aber nichts. Föhn braucht dafür `read_only = true`
(seine Vorgabe) und kein Token. Die Zuordnung der Werte ist noch an keiner Anlage geprüft, siehe
[`docs/DECISIONS.md`](docs/DECISIONS.md).

## Lokal entwickeln

```
make hooks          # Git-Hooks aktivieren: commitlint, schnelle Checks vor dem Commit, make check vor dem Push
make mock           # nachgebautes ISG auf :8099, damit nichts an der echten Heizung dreht
ISG_URL=http://localhost:8099 make dev   # Dienst :8080 und Vite :5173
make mock-foehn     # nachgebautes Föhn auf :8580
SOURCE=foehn FOEHN_URL=http://localhost:8580 make dev
make up             # Container wie auf dem NAS, http://localhost:8180
```

Prüfen wie die CI: `make check` (oxlint, oxfmt, `tsc`, Vitest mit Coverage ≥ 90 % für Dienst und Oberfläche, Vite-Build,
Playwright, Lighthouse-Budget). Nach einem bestandenen Lauf bei sauberem Arbeitsbaum merkt sich `make check` den Stand;
`git push` prüft genau diesen Stand dann nicht noch einmal. In `make check` läuft Lighthouse je Seite einmal
(`LH_RUNS=3 make check` für drei Läufe wie in der CI).
Einzeln: `make e2e` (Playwright, Desktop und Mobil, mit axe) und `make lighthouse`. Beide bauen die Oberfläche nach
`e2e/.build` und starten den echten Dienst vor einem nachgebauten ISG (`e2e/server.ts`).
Commit-Nachrichten: `make commitlint MSG=<Datei>` oder `make commitlint FROM=<sha> TO=<sha>`.

## Wie die App mit dem ISG spricht

Das ISG hat keine API. Gelesen werden dieselben HTML-Seiten wie im Browser (`?s=0`, `?s=1,0`, `?s=1,1`, `?s=2,0`,
`?s=2,3`, nacheinander, einmal pro Abfrage), geschrieben wird über dasselbe `save.php` wie in der Servicewelt.
Schreibbar sind nur die Parameter aus `WRITABLE` in `server/isg.ts` und die Schaltpaare der Zeitprogramme; alles andere
lehnt `Isg.save()` ab, im Nur-Lese-Modus schreibt es gar nicht. Vor jedem Schreiben prüft der Dienst den Wert gegen die
Grenzen, die das ISG nennt.

| Aufruf                                   | Zweck                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------- |
| `GET /api/state`                         | aktueller Stand: Messwerte, Zustände, Betriebsart, Fehlerliste        |
| `GET /api/history?keys=&from=&to=`       | Zeitreihen, `GET /api/daily?days=` Tageswerte der Zähler              |
| `GET /api/settings`, `GET /api/programs` | Sollwerte und Zeitprogramme aus dem Speicher, `?fresh` liest neu      |
| `POST /api/settings`                     | Sollwerte schreiben: `{ "changes": [{ "id": "val5", "value": 21 }] }` |
| `PUT /api/mode`                          | Betriebsart schreiben: `{ "value": 11 }`                              |
| `PUT /api/programs/<name>`               | Zeitprogramm schreiben: `{ "days": [{ "ranges": [[24, 88]] }] }`      |

Entwickelt gegen ISG plus v12.1.2 mit Regler 304 trend. Was noch nicht an der echten Anlage erprobt ist, steht in
[docs/DECISIONS.md](docs/DECISIONS.md).

## Dokumentation

- [CLAUDE.md](CLAUDE.md) – Regeln für Menschen und Agenten
- [docs/DECISIONS.md](docs/DECISIONS.md) – getroffene Entscheidungen und offene Punkte

## Lizenz

[MIT](LICENSE)

## Release

Eine Version ist ein Tag `vX.Y.Z` auf `main`. Aus dem Tag baut GitHub Actions das Image
`ghcr.io/thorsten/lwz-cockpit:X.Y.Z` (und `X.Y`) und legt ein GitHub-Release an, dessen Text der Abschnitt der Version
aus [`CHANGELOG.md`](CHANGELOG.md) ist.

1. Auf `main`, alles gemergt. In `CHANGELOG.md` den Abschnitt `## [X.Y.Z] – JJJJ-MM-TT` schreiben (darf ungesichert
   bleiben, er kommt in den Release-Commit).
2. `make release VERSION=X.Y.Z`: setzt die Version in `package.json`, legt den Commit `chore: release vX.Y.Z` an, lässt
   `make check` über genau diesen Stand laufen und setzt danach den Tag. Scheitert etwas, gibt es keinen Tag.
3. `git push origin main vX.Y.Z`. Erst dieser Schritt veröffentlicht, und er lässt sich nicht zurücknehmen.

Auf dem NAS zieht `compose.nas.yaml` `latest`, also den Stand von `main`. Wer eine feste Version fahren will, trägt dort
`ghcr.io/thorsten/lwz-cockpit:X.Y.Z` ein.
