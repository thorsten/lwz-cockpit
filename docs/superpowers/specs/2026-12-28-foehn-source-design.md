# Föhn als zweite Datenquelle

Stand: 28.12.2026. Status: umgesetzt (Plan: `docs/superpowers/plans/2026-12-28-foehn-source.md`).

## Ziel

LWZ Cockpit läuft wahlweise an einem ISG oder an [Föhn](https://github.com/thorsten/foehn). Föhn ist ein Dienst, der
die LWZ über die Serviceschnittstelle (USB/seriell) liest und die Werte als REST-API anbietet. Wer kein ISG hat, kann
das Cockpit damit an einem Raspberry Pi mit Föhn betreiben.

Erfolg heißt: Mit `SOURCE=foehn` zeigt das Cockpit Übersicht, Werte, Verlauf, Fehlerliste, Sollwerte und Zeitprogramme
aus Föhn. Mit `SOURCE=isg` (Vorgabe) ändert sich nichts.

## Abgrenzung

Nicht Teil dieses Schritts:

- Schreiben über Föhn. Föhn 0.2 ist an keiner echten Anlage erprobt. Mit Föhn läuft das Cockpit nur lesend.
- MQTT.
- ISG und Föhn gleichzeitig.
- Firmware 2.x. Die Zuordnung gilt für die Registertabellen 4.39 und 5.39.

## Konfiguration

| Variable    | Vorgabe | Bedeutung                                                                |
| ----------- | ------- | ------------------------------------------------------------------------ |
| `SOURCE`    | `isg`   | `isg` oder `foehn`. Anderes: Dienst startet nicht.                       |
| `FOEHN_URL` | –       | Adresse von Föhn, z. B. `http://raspi:8580`. Pflicht bei `SOURCE=foehn`. |

Mit `SOURCE=foehn` ist der Dienst immer im Nur-Lese-Modus, unabhängig von `READ_ONLY`. Das Protokoll nennt das beim
Start. Das Cockpit ruft bei Föhn nur `GET`-Endpunkte auf (`/api/v1/health`, `/api/v1/readings`, `/api/v1/registers`).
Diese verlangen kein Token; ein Token wird weder gebraucht noch gespeichert. `PUT`, `refresh` und `raw` ruft das
Cockpit nie auf.

## Aufbau im Dienst

### `server/source.ts`

Die Schnittstelle zwischen `app.ts` und der Anlage:

```ts
/** Die Quelle ist nicht erreichbar oder antwortet nicht wie erwartet (für den Aufrufer: HTTP 502). */
export class SourceError extends Error {}

/** Die Quelle nimmt die Anfrage so nicht an, z. B. ein unmögliches Zeitprogramm (für den Aufrufer: HTTP 400). */
export class RefusedError extends Error {}

/** Gelesene Zeile: Messwert oder Zustand (flag). */
export interface ParsedEntry extends Entry {
  flag?: boolean;
}

/** Ein Lesedurchlauf: alle Messwerte und Zustände, dazu Betriebsart und Meldungen der Anlage. */
export interface Reading {
  entries: ParsedEntry[];
  mode: Mode | null;
  modes: Mode[];
  energyManagement: EnergyManagement | null;
  system: SystemStatus | null;
}

export type ModeState = Pick<Reading, 'mode' | 'modes'>;

/** Ein Sollwert, der geschrieben werden soll. value liegt schon im Raster und innerhalb der Grenzen von setting. */
export interface SettingWrite {
  setting: Setting;
  value: number;
}

export interface Writer {
  /** Betriebsarten lesen, wenn sie noch nicht bekannt sind */
  modes(): Promise<ModeState>;
  /** Betriebsart schreiben und neu lesen */
  mode(mode: Mode): Promise<ModeState>;
  settings(writes: SettingWrite[]): Promise<void>;
  /** Zeitprogramm schreiben. Passt wanted nicht zu current: RefusedError. */
  program(current: ProgramDay[], wanted: ProgramWrite['days']): Promise<void>;
}

export interface Source {
  readonly id: SourceId;
  /** Name für Meldungen und Protokoll */
  readonly label: string;
  /** Adresse, nur für die Startmeldung */
  readonly url: string;
  read(): Promise<Reading>;
  /** Fehlerliste der Anlage, je Eintrag eine Zeile */
  errors(): Promise<string[][]>;
  /** urgent: Anfrage aus der Oberfläche, vor der Hintergrundabfrage */
  settings(page: SettingsPage, urgent: boolean): Promise<Setting[]>;
  program(name: ProgramName, urgent: boolean): Promise<Program>;
  /** Fehlt bei Quellen, über die nicht geschrieben wird */
  readonly writer?: Writer;
}
```

`app.ts` behält Zwischenspeicher, Abfragetakt, Verlauf, HTTP und die Prüfung der Anfragen. Es kennt nur noch `Source`.
Fehlt `writer`, antworten die schreibenden Endpunkte mit 403 „Mit Föhn läuft die App nur lesend.“

### ISG

Was heute in `app.ts` ISG-spezifisch ist (Seiten lesen, parsen, `save.php`-Felder bauen), wandert als `isgSource` nach
`server/isg.ts`. Verhalten, `WRITABLE`, `saveable` und `Isg.save()` bleiben unverändert; die Schreibschranke sitzt
weiter in `Isg.save()`. `IsgError` erbt von `SourceError`. Die bestehenden Tests laufen ohne inhaltliche Änderung.

### `server/foehn.ts`

- `Foehn`: Client mit `fetch` und Zeitlimit. Liest `/api/v1/health`, `/api/v1/readings`, `/api/v1/registers`.
  Antwortet Föhn nicht, mit einem Status ≥ 400 oder meldet `health` „disconnected“ (503), wirft er `FoehnError`
  (erbt von `SourceError`). Keine Warteschlange: Föhn antwortet aus seinem eigenen Speicher.
- `foehnSource` (eigene Datei `server/foehn-source.ts`, damit Client und Zuordnung sich nicht gegenseitig
  importieren): setzt die Antworten mit `server/foehn-map.ts` in `Reading`, Fehlerliste, Sollwerte und Programme um.
- Was von Föhn kommt, ist ungeprüft: Form prüfen (Liste von Objekten mit `key`, `register`, `value`), sonst
  `FoehnError`.

Die API antwortet auf `SourceError` mit 502.

## Zuordnung

### Messwerte

`server/foehn-map.ts` enthält eine Tabelle von Föhn-Schlüssel auf Cockpit-Schlüssel, Gruppe, Beschriftung und, wo
nötig, Umrechnung. Der Verlauf läuft dadurch unter denselben Schlüsseln wie beim ISG.

| Cockpit (`KEYS`)    | Föhn                            | Umrechnung |
| ------------------- | ------------------------------- | ---------- |
| `flow`              | `sGlobal.flowTemp`              |            |
| `return`            | `sGlobal.returnTemp`            |            |
| `volumeFlow`        | `sGlobal.flowRate`              |            |
| `outside`           | `sGlobal.outsideTemp`           |            |
| `circuitTarget`     | `sHC1.heatSetTemp`              |            |
| `circuitActual`     | `sHC1.heatTemp`                 |            |
| `circuitPressure`   | `sGlobal.p_HCw`                 |            |
| `roomActual`        | `sGlobal.insideTemp`            |            |
| `roomTarget`        | `sHC1.roomSetTemp`              |            |
| `waterActual`       | `sGlobal.dhwTemp`               |            |
| `waterTarget`       | `sDHW.dhwSetTemp`               |            |
| `supplyFan`         | `sGlobal.inputVentilatorSpeed`  |            |
| `exhaustFan`        | `sGlobal.outputVentilatorSpeed` |            |
| `outgoingFan`       | `sGlobal.mainVentilatorSpeed`   |            |
| `airflowTarget`     | `sFan.pFanstageXAirflowInlet`   |            |
| `hotGas`            | `sGlobal.hotGasTemp`            |            |
| `condenser`         | `sGlobal.condenserTemp`         |            |
| `evaporator`        | `sGlobal.evaporatorTemp`        |            |
| `highPressure`      | `sGlobal.P_Hd`                  |            |
| `lowPressure`       | `sGlobal.P_Nd`                  |            |
| `heatHeatingDay`    | `sHeatHCDay`                    | Wh → kWh   |
| `heatHeatingTotal`  | `sHeatHCTotal`                  | kWh → MWh  |
| `heatWaterDay`      | `sHeatDHWDay`                   | Wh → kWh   |
| `heatWaterTotal`    | `sHeatDHWTotal`                 | kWh → MWh  |
| `heatRecoveryDay`   | `sHeatRecoveredDay`             | Wh → kWh   |
| `powerHeatingDay`   | `sElectrHCDay`                  | Wh → kWh   |
| `powerHeatingTotal` | `sElectrHCTotal`                | kWh → MWh  |
| `powerWaterDay`     | `sElectrDHWDay`                 | Wh → kWh   |
| `powerWaterTotal`   | `sElectrDHWTotal`               | kWh → MWh  |

Regeln:

- Einheit und Wert eines zugeordneten Messwerts entsprechen dem, was das ISG zeigt. Weicht die Einheit von Föhn ab,
  steht die Umrechnung in der Tabelle. Liefert Föhn eine Einheit, die weder der erwarteten noch der umrechenbaren
  entspricht, entfällt der Wert (Oberfläche: „–“) und das Protokoll nennt ihn einmal.
- Fehlt ein Wert in Föhn (Register nicht unterstützt), fehlt er auch im Cockpit. Es wird nichts geschätzt.
- Die berechnete Heizleistung (`values.ts`) entsteht wie bisher aus Volumenstrom und Spreizung.
- Nicht zugeordnete Zahlenwerte erscheinen auf der Seite „Werte“ unter `foehn.<register>.<feld>`, Gruppe ist der
  Registername, Beschriftung der Feldname. In den Verlauf kommen sie nicht: `Entry` bekommt dafür `history?: false`,
  und `app.ts` zeichnet solche Einträge nicht auf.
- Parameter (`p…`), Programme (`program…`) und Uhrzeit/Datum sind keine Messwerte und erscheinen dort nicht.

### Zustände

Wahrheitswerte aus `sGlobal` werden zu Zuständen, nur wenn sie aktiv sind (wie beim ISG):

| Föhn                         | Beschriftung    | Schlüssel                |
| ---------------------------- | --------------- | ------------------------ |
| `sGlobal.heatingCircuitPump` | HEIZKREISPUMPE  | `KEYS.circuitPump`       |
| `sGlobal.compressor`         | VERDICHTER      | `status.verdichter`      |
| `sGlobal.dhwPump`            | WARMWASSERPUMPE | `status.warmwasserpumpe` |
| `sGlobal.boosterStage1`–`3`  | NHZ STUFE 1–3   | `status.nhz_stufe_1`–`3` |
| `sGlobal.diverterValve`      | UMSCHALTVENTIL  | `status.umschaltventil`  |
| `sGlobal.evuRelease`         | EVU-FREIGABE    | `status.evu_freigabe`    |

Die Schlüssel der Zustände, die die Oberfläche gezielt anspricht, müssen mit denen des ISG übereinstimmen; der Plan
gleicht sie mit `mock-isg.ts` und der Oberfläche ab und nimmt neue in `shared/keys.ts` auf.

### Betriebsart, Störung, Fehlerliste

- Betriebsart: `pOpMode` (Text wie `automatic`) wird über die Tabelle `opmode` von Föhn zu `Mode`. Deutsche
  Beschriftungen: `automatic` AUTOMATIK, `standby` BEREITSCHAFT, `DAYmode` TAGBETRIEB, `setback` ABSENKBETRIEB,
  `DHWmode` WARMWASSER, `manual` HANDBETRIEB, `emergency` NOTBETRIEB. Unbekannter Text: `mode` ist `null`.
- `energyManagement` und `system` gibt Föhn nicht her: beide `null`, die Oberfläche zeigt „–“.
- Fehlerliste: `sLast10errors` (vier Plätze, `fault0CODE`, `fault0TIME`, `fault0DATE` bis `fault3…`) wird zu Zeilen
  `[Code, Datum, Zeit]`, höchstens `number_of_faults` Zeilen.

### Sollwerte (nur Anzeige)

| Seite        | Föhn-Parameter                                                                 |
| ------------ | ------------------------------------------------------------------------------ |
| `heizen`     | `p01RoomTempDayHC1`, `p02RoomTempNightHC1`, `p03RoomTempStandbyHC1`            |
| `warmwasser` | `p04DHWsetDayTemp`, `p05DHWsetNightTemp`, `p06DHWsetStandbyTemp`               |
| `lueften`    | `p07FanStageDay`, `p08FanStageNight`, `p09FanStageStandby`, `p99FanStageParty` |

`Setting.id` ist der Registername. `min` und `max` kommen aus `min`/`max` von `/api/v1/registers`, die Einheit
ebenfalls. Schrittweite aus `layout`: `5temp` 0,1, `1clean` 1; ohne Grenzen oder mit anderem Aufbau fehlt der Sollwert. Die Beschriftungen sind deutsch und stehen in
`foehn-map.ts`. Fehlt ein Parameter in Föhn, fehlt er in der Liste.

### Zeitprogramme (nur Anzeige)

`programHC1_<Tag>_<n>`, `programDHW_<Tag>_<n>`, `programFan_<Tag>_<n>` mit Tag `Mo`, `Tu`, `We`, `Th`, `Fr`, `Sa`, `So`
und n = 0…2 werden zu `ProgramDay`. Jedes Schaltpaar besteht aus zwei Werten, `…_<n>.start` und `…_<n>.end`:
`06:00` und `22:00` werden `[24, 88]` (Viertelstunden), zweimal `n.a.` ist kein Fenster. `ids` sind die drei
Registernamen des Tages. Die Sammelregister (`Mo-Fr`, `Sa-So`, `Mo-So`) und `HC2` werden nicht gelesen.
Zeiten außerhalb des Viertelstundenrasters werden nicht gerundet, und Fenster über Mitternacht (Beginn ≥ Ende) kann
`Range` nicht darstellen: Das Programm gilt dann als nicht lesbar: Es kommt ohne Tage und mit dem Grund in `Program.error`,
die Oberfläche zeigt den Grund statt der Tage. Die anderen Programme bleiben sichtbar. Dasselbe gilt, solange Föhn die
Programme noch nicht gelesen hat. Sollwerte und Programme liest der Dienst bei Föhn mit jeder Abfrage neu.

## API und Oberfläche

- `StateResponse` bekommt `source: 'isg' | 'foehn'`. `SettingsResponse` und `ProgramsResponse` ebenfalls.
- `readOnly` ist bei Föhn immer `true`; die Oberfläche sperrt die Bedienelemente wie heute im Nur-Lese-Modus.
- Texte, die das ISG nennen („Vom ISG gelesen um …“, „ISG nicht erreichbar“), nennen die aktive Quelle. Ladetexte,
  die erscheinen, bevor die Oberfläche die Quelle kennt, nennen keine („Liest Einstellungen …“). Der Hinweis im Nur-Lese-Modus lautet bei Föhn: „Mit Föhn läuft die App nur lesend.“
- Sonst keine Änderung an Ansichten, Schema oder Diagrammen.

## Fehlerfälle

| Fall                                      | Verhalten                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| Föhn nicht erreichbar, Zeitlimit          | `state.ok = false`, „Föhn nicht erreichbar: …“, alte Werte bleiben mit Alter stehen   |
| Föhn läuft, Anlage getrennt (503)         | wie oben, Meldung nennt die getrennte Verbindung                                      |
| Föhn meldet „ok“, Werte älter als 15 min  | wie oben: Abfrage scheitert, nichts wird aufgezeichnet (`updated` der Statusregister) |
| Antwort nicht in erwarteter Form          | `FoehnError`, 502 bzw. fehlgeschlagene Abfrage                                        |
| Keine zuordenbaren Messwerte              | fehlgeschlagene Abfrage mit eigener Meldung, wie heute beim ISG                       |
| Schreibende Anfrage                       | 403                                                                                   |
| `SOURCE` unbekannt oder `FOEHN_URL` fehlt | Dienst startet nicht, Meldung im Protokoll                                            |

## Tests

- `server/testing/mock-foehn.ts`: nachgebautes Föhn, selbst gebaut und so gekennzeichnet. Form der Antworten nach
  `src/api.rs` und `src/store.rs` von Föhn (Stand 28.12.2026), Registernamen aus `data/thz-registers.json` (5.39).
  Schaltbar wie der ISG-Nachbau: Ausgangszustand, nicht erreichbar, Anlage getrennt, Fehlerliste.
- `make mock-foehn` startet es auf :8580.
- Vitest: Zuordnung und Umrechnung, Zustände, Betriebsart, Fehlerliste, Sollwerte, Programme (auch `n.a.` und Zeiten
  außerhalb des Rasters), Fehlerfälle des Clients, `app.ts` mit `SOURCE=foehn` einschließlich 403 auf allen
  schreibenden Endpunkten, `loadConfig`. Abdeckung bleibt ≥ 90 %.
- Playwright: eine Spec gegen den Dienst vor dem Föhn-Nachbau. Übersicht zeigt Werte, Sollwerte und Programme sind
  sichtbar und gesperrt, axe besteht hell und dunkel. `e2e/server.ts` nimmt die Quelle als Parameter.
- Kein Test und kein Agent spricht mit einem echten Föhn an einer echten Anlage.

## Dokumentation

- `docs/DECISIONS.md`, Entscheidungen: Föhn als zweite Quelle hinter `Source`; Schlüssel zugeordnet statt eigener
  Schlüssel; nur lesend.
- `docs/DECISIONS.md`, offen: Zuordnung und Einheiten sind nicht an der Anlage geprüft (Föhn 0.2 selbst auch nicht);
  Fixtures des Föhn-Nachbaus sind selbst gebaut; Schreiben über Föhn fehlt.
- `CLAUDE.md`: Stack um `source.ts`, `foehn.ts`, `foehn-map.ts` ergänzen; die Regel zum Schreiben um den Satz, dass
  über Föhn nicht geschrieben wird.
- `README` und `compose.nas.yaml`: `SOURCE`, `FOEHN_URL`.
