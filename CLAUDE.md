# LWZ Cockpit

Eigene Web-App für die Stiebel Eltron LWZ 304 Trend mit ISG plus: Übersicht als Anlagenschema, Verlauf, Steuern,
Zeitprogramme. Ersetzt im Heimnetz die Servicewelt-Oberfläche des ISG.
Aufbau, Tooling, CI und Hooks folgen Singoldtakt und Singoldlive (`thorsten/singoldlive.de`): Was dort gelöst ist,
wird übernommen und nicht neu erfunden. Anders ist nur das Backend (Node statt PHP) und das Ziel (Docker-Image statt FTP).

Entscheidungen, Abweichungen und offene Punkte für den Betreiber stehen mit Begründung in `docs/DECISIONS.md`.

## Stack

- Dienst: Node 26, TypeScript (strict), ohne Laufzeit-Abhängigkeiten. Node führt die `.ts`-Dateien direkt aus
  (kein Build), deshalb nur löschbare Typ-Syntax (`erasableSyntaxOnly`: keine Enums, keine Parameter-Properties).
  `server/source.ts` ist die Schnittstelle zur Anlage, hinter der entweder das ISG oder Föhn liegt (`SOURCE`).
  `server/isg.ts` liest und schreibt das ISG, `server/foehn.ts` liest die REST-API von Föhn, `server/foehn-map.ts`
  bildet dessen Register auf die Schlüssel des ISG ab, `server/foehn-source.ts` fügt beides zur Quelle zusammen.
  `server/db.ts` hält den Verlauf in SQLite (`node:sqlite`),
  `server/values.ts` macht aus den gelesenen Zeilen Messwerte und Zustände, `server/http.ts` ist das HTTP-Handwerkszeug
  (Antworten, gzip, gebaute Oberfläche ausliefern), `server/app.ts` ist die Abfrage und die JSON-API unter `/api`,
  `server/main.ts` startet.
- Oberfläche: React 19, TypeScript (strict), Tailwind CSS 4, Vite in `web/`, Build nach `dist/`.
- Homepage: `site/` (statisch, Tailwind, ohne React), Build mit `vite.site.config.ts` nach `site-dist/`, Screenshots
  aus dem nachgebauten ISG (`scripts/screenshots.ts`). `make site`, veröffentlicht von `pages.yml` bei Release-Tags.
- `shared/types.ts` ist der API-Vertrag, `shared/keys.ts` nennt die Schlüssel der Messwerte, die gezielt angesprochen
  werden. Dienst und Oberfläche importieren beide; Schlüssel stehen nirgends sonst als Zeichenkette im Code (Tests ausgenommen).
- Lokal: `make help` zeigt alle Befehle. `make dev` (Dienst :8080, Vite :5173), `make mock` (nachgebautes ISG :8099),
  `make mock-foehn` (nachgebautes Föhn :8580), `make up` (Container wie auf dem NAS).
- Betrieb: Docker-Image aus GitHub Actions in der GitHub Container Registry, auf dem NAS per `compose.nas.yaml`.

## Regeln

- Sprache in UI und Doku: Deutsch. Code, Bezeichner und Commits: Englisch. Ausnahmen: `README.md` ist englisch, weil
  sie die erste Seite auf GitHub ist, `CHANGELOG.md`, weil daraus die GitHub-Releases entstehen, und `compose.yaml`
  und `compose.nas.yaml`, weil die englische Homepage `compose.nas.yaml` zeigt.
- Commits nach **Conventional Commits**: `<type>(<scope>): <description>`, Beschreibung im Imperativ, klein geschrieben, ohne Punkt.
  - Typen: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`
  - Scopes: `api`, `isg`, `store`, `frontend`, `ui`, `e2e`, `docker`, `deploy`, `deps`
  - Breaking Changes mit `!` und `BREAKING CHANGE:` im Body
  - Keine `Co-Authored-By`-Zeile und kein „Generated with Claude Code“ in Commits oder PR-Beschreibungen.
  - Ein Commit pro logischer Änderung. Der Hook `.githooks/commit-msg` prüft mit commitlint und `commitlint.config.mjs`, also mit denselben Regeln wie die CI. Nur die Scopes oben sind erlaubt, sonst keinen Scope angeben.
- Testabdeckung mindestens 90 %, sowohl Dienst als auch Oberfläche (Vitest, je ein eigener Lauf). Die CI bricht darunter ab.
  Ausgenommen sind nur die Einstiege (`server/main.ts`, `web/src/main.tsx`) und das nachgebaute ISG (`server/testing/`);
  jede weitere Ausnahme steht in `docs/DECISIONS.md`.
- Lokal läuft alles, was die CI prüft, bevor es dort landet. Die Git-Hooks (`make hooks`) erzwingen das für Menschen und Agenten:
  - `commit-msg`: commitlint
  - `pre-commit`: `make precommit` (oxlint, oxfmt, `tsc --noEmit`)
  - `pre-push`: commitlint über die neuen Commits und `make check` (zusätzlich Vitest mit Coverage ≥ 90 % für Dienst und Oberfläche, Vite-Build, Playwright und das Lighthouse-Budget; einzeln `make e2e` und `make lighthouse`). Hat `make check` genau den gepushten Stand bei sauberem Arbeitsbaum schon bestanden (`var/check-passed`), läuft es im Hook nicht noch einmal: also erst `make check`, dann pushen.
- Agenten führen diese Checks selbst aus: `make precommit` vor jedem Commit, `make check` und commitlint vor jedem Merge, Push oder „fertig“. Kommt ein neuer Check in `.github/workflows/ci.yml` dazu, gehört er auch in `make check`.
- Kann ein Check in der Umgebung nicht laufen (z. B. Docker in einer Sandbox), ihn mit dem nächstbesten Ersatz ausführen und im Bericht ausdrücklich nennen, was nicht geprüft wurde. `--no-verify` nur in diesem Fall und nie stillschweigend. In einer Sandbox ohne geladenes Chromium: `CHROME_PATH=<Pfad zu Chrome>` vor `make e2e` und `make lighthouse`.
- Kein `any`, weder in der Oberfläche noch im Dienst.
- Releases: `make release VERSION=x.y.z` auf `main` (Version, Commit `chore: release vX.Y.Z`, `make check`, Tag), vorher den
  Abschnitt in `CHANGELOG.md` schreiben. Den Tag pusht der Betreiber oder ein Agent nur nach ausdrücklicher Zustimmung:
  Daraus entstehen Image und GitHub-Release (`docker.yml`, `release.yml`).
- Gebaut wird ausschließlich in GitHub Actions. Das Image kommt aus `.github/workflows/docker.yml`, nie von Hand vom Rechner in die Registry.
- **Das ISG ist eine echte Heizung.** Geschrieben wird nur, was in `WRITABLE` (`server/isg.ts`) steht, dazu die Schaltpaare
  der Zeitprogramme, nur nach Prüfung gegen die Grenzen, die das ISG selbst nennt, und nur auf ausdrückliche Aktion des
  Nutzers mit Rückfrage. Die Schranke sitzt in `Isg.save()` (`saveable`, `readOnly`): Kein Aufrufer kommt an ihr vorbei,
  und sie wird nicht gelockert, um etwas „kurz“ zu schreiben. Tests und Agenten schreiben
  nie auf das echte ISG, auch nicht „nur zum Ausprobieren“: Dafür gibt es `make mock`.
- **Über Föhn wird nicht geschrieben.** `foehnSource` hat keinen `writer`, und der Client `Foehn` bekommt keine
  Methode für `PUT /registers`, `POST /refresh` oder `GET /raw`. Tests und Agenten sprechen nur mit
  `server/testing/mock-foehn.ts` (`make mock-foehn`), nie mit einem Föhn an einer echten Anlage.
- Externe HTTP-Calls (das ISG, Föhn) in Tests immer mocken, über `server/testing/mock-isg.ts` bzw.
  `server/testing/mock-foehn.ts`. Fixtures stammen aus echten, gekürzten Antworten; selbst gebaute Beispiele sind als solche gekennzeichnet.
  Die Seiten des ISG in `server/testing/fixtures/isg/` sind Mitschnitte (`make samples`, dann `make fixtures`); selbst
  gebaut sind der Föhn-Nachbau und, was der Mitschnitt nicht enthält (siehe `docs/DECISIONS.md`).
- Ändert sich, was die Parser lesen, gehören Parser, `mock-isg.ts` und die Tests in denselben Commit. Dasselbe gilt für
  `foehn-map.ts` und `mock-foehn.ts`.
- Keine Daten erfinden. Fehlt ein Wert, zeigt die Oberfläche „–“. Berechnete Werte heißen auch auf der Seite so
  (z. B. „Heizleistung (thermisch, berechnet)“).
- Das ISG verträgt keine parallelen Anfragen und braucht rund 2 s je Seite: Alle Zugriffe laufen über die Warteschlange
  in `Isg`, Anfragen aus der Oberfläche als `urgent`. Die Oberfläche wartet nie auf das ISG, wenn der Dienst die Daten schon hat.
- Der Browser spricht nur mit dem Dienst. Keine Cookies, kein Tracking, keine Drittanbieter-Skripte, keine extern geladenen
  Fonts, kein CDN.
- Keine Logos oder Marken von Stiebel Eltron oder SMA. Die App darf nicht wie ein Angebot des Herstellers wirken.
- Die App hat keine Anmeldung und gehört nur ins Heimnetz. Schreibende Endpoints nehmen Anfragen nur mit dem Kopf
  `X-Requested-With: lwz-cockpit` und passender Herkunft an. Der Dienst antwortet nur unter Namen, die eine fremde
  Webseite nicht übernehmen kann (`hostAllowed` in `server/http.ts`, weitere über `ALLOWED_HOSTS`).
- Was über `/api` hereinkommt, ist ungeprüft: erst die Form prüfen (`parse…Write` in `server/app.ts`), dann verwenden.
  Antworten: eigene Absagen 4xx, Ärger mit dem ISG 502 (`IsgError`), Fehler der App 500 ohne Einzelheiten.
- Zugangsdaten und Tokens nur in den Secrets von GitHub. Nie auslesen, nie ausgeben, nie in Dateien schreiben, die ins Repository gehen.
- Farben, Schriften und das Anlagenschema sind in `docs/DECISIONS.md` begründet. Hell und Dunkel müssen beide die
  Kontrastprüfung von axe bestehen (`e2e/a11y.spec.ts`).
- Vor Unumkehrbarem fragen: Repository veröffentlichen, auf `main` pushen, Image veröffentlichen, Daten löschen,
  auf das echte ISG schreiben.
