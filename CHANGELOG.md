# Änderungen

Was sich für den Betrieb ändert, neueste Version oben. Versionen nach [SemVer](https://semver.org/lang/de/); vor 1.0.0
darf auch eine Minor-Version etwas brechen, das steht dann hier. Jede Version ist ein Tag `vX.Y.Z`, ein Image
`ghcr.io/thorsten/lwz-cockpit:X.Y.Z` und ein GitHub-Release mit dem Abschnitt von hier. Ablauf: `make release`
(siehe README).

## [0.2.0] – 2026-12-29

### Behoben

- Tageswerte und Arbeitszahl im Verlauf waren viel zu klein. Die LWZ setzt ihre Tageszähler nach der eigenen Uhr
  zurück, nicht um Mitternacht des Dienstes; gezeigt wurde nur der Rest danach. Jetzt zählt der Stand vor dem
  Zurücksetzen. Frühere Tage werden beim ersten Start aus den Rohdaten nachgetragen.
- Meldet Föhn −60 °C, gilt der Fühler als nicht angeschlossen, und die App zeigt „–“.

### Neu

- Die Kopfzeile nennt die Quelle der Daten (ISG oder Föhn).
- Homepage des Projekts auf GitHub Pages, mit Impressum und Datenschutz.
- `make samples ISG_URL=http://…` schneidet die Seiten des ISG nur lesend nach `var/samples/` mit, als Grundlage für
  echte Fixtures.

### Geändert

- **Schema der Datenbank 2.** Die Datenbank wird beim Start umgestellt. Ein Image 0.1.0 startet danach mit ihr nicht
  mehr: vor dem Update `lwz.sqlite` sichern, wenn der Weg zurück offen bleiben soll.
- Die Kommentare in `compose.yaml` und `compose.nas.yaml` sind englisch.

## [0.1.0] – 2026-12-28

Erste Version.

### Neu

- Übersicht als Anlagenschema, Verlauf mit Tageswerten und Arbeitszahl, alle Werte mit Zuständen und Fehlerliste.
- Steuern: Betriebsart und Sollwerte für Heizen, Warmwasser und Lüften, mit Rückfrage und gegen die Grenzen des ISG
  geprüft. Zeitprogramme mit bis zu drei Fenstern je Tag. `READ_ONLY=true` zeigt nur an.
- Quelle ISG plus (Servicewelt, getestet gegen v12.1.2) für die LWZ 304 Trend.
- Zweite Quelle [Föhn](https://github.com/thorsten/foehn) für Anlagen ohne ISG: `SOURCE=foehn` und `FOEHN_URL`.
  Mit Föhn zeigt die App alles an, ändert aber nichts.
- Docker-Image für amd64 und arm64, Betrieb auf dem NAS mit `compose.nas.yaml`.

### Bekannt

- Schreiben auf das ISG und die Zuordnung der Föhn-Werte sind an keiner Anlage erprobt, siehe
  [`docs/DECISIONS.md`](docs/DECISIONS.md).
