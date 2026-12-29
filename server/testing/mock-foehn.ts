// SELBST GEBAUT: nachgebautes Föhn (https://github.com/thorsten/foehn) für Tests und Entwicklung. Die Form der
// Antworten folgt src/api.rs und src/store.rs von Föhn (Stand 28.12.2026, v0.2), die Namen der Register der Tabelle
// data/thz-registers.json für Firmware 5.39. Es ist kein Mitschnitt; die Zahlen entsprechen denen des nachgebauten ISG.
import { createServer, type Server } from 'node:http';

export interface MockFoehn {
  server: Server;
  /** Aktuelle Werte nach Schlüssel ("sGlobal.flowTemp", "p01RoomTempDayHC1"). Tests dürfen sie ändern und löschen. */
  values: Record<string, unknown>;
  /** Einheiten nach Schlüssel, die von der Regel in unitOf abweichen sollen ('' = keine Einheit) */
  units: Record<string, string>;
  /** true: jede Anfrage endet mit HTTP 500 */
  down: boolean;
  /** true: Föhn läuft, hat aber keine Verbindung zur Wärmepumpe (health 503) */
  disconnected: boolean;
  /** 'text': readings ist kein JSON, 'shape': JSON, aber keine Liste */
  garbled: false | 'text' | 'shape';
  /** Zeitpunkt, zu dem Föhn die Werte gelesen haben will (RFC 3339); null = gerade eben */
  updated: string | null;
  /** Code des einen Eintrags in der Fehlerliste, leer = keine Fehler */
  fault: string;
  /** Alle Anfragen, die nicht GET waren. Die App darf über Föhn nicht schreiben: Die Liste muss leer bleiben. */
  writes: string[];
  reset(): void;
  listen(port?: number): Promise<string>;
  close(): Promise<void>;
}

const PARAMETERS: Record<string, { layout: string; min: string; max: string; unit?: string }> = {
  p01RoomTempDayHC1: { layout: '5temp', min: '12', max: '30', unit: '°C' },
  p02RoomTempNightHC1: { layout: '5temp', min: '12', max: '30', unit: '°C' },
  p03RoomTempStandbyHC1: { layout: '5temp', min: '12', max: '30', unit: '°C' },
  p04DHWsetDayTemp: { layout: '5temp', min: '10', max: '55', unit: '°C' },
  p05DHWsetNightTemp: { layout: '5temp', min: '10', max: '55', unit: '°C' },
  p06DHWsetStandbyTemp: { layout: '5temp', min: '10', max: '55', unit: '°C' },
  p07FanStageDay: { layout: '1clean', min: '0', max: '3' },
  p08FanStageNight: { layout: '1clean', min: '0', max: '3' },
  p09FanStageStandby: { layout: '1clean', min: '0', max: '3' },
  p99FanStageParty: { layout: '1clean', min: '0', max: '3' },
};

const COUNTER_UNITS: Record<string, string> = {
  sHeatHCDay: 'Wh',
  sHeatDHWDay: 'Wh',
  sHeatRecoveredDay: 'Wh',
  sElectrHCDay: 'Wh',
  sElectrDHWDay: 'Wh',
  sHeatHCTotal: 'kWh',
  sHeatDHWTotal: 'kWh',
  sElectrHCTotal: 'kWh',
  sElectrDHWTotal: 'kWh',
};

/** Einheit wie Model::unit in src/registers.rs: bei einzelnen Registern aus der Tabelle, sonst aus dem Feldnamen. */
function unitOf(key: string): string {
  const [register = '', field = ''] = key.split('.');
  const single = COUNTER_UNITS[register] ?? PARAMETERS[register]?.unit;
  if (single) return single;
  const lower = field.toLowerCase();
  if (lower.includes('temp')) return '°C';
  if (lower.includes('humidity')) return '%';
  if (['P_Nd', 'P_Hd', 'p_HCw'].includes(field)) return 'bar';
  if (field === 'flowRate') return 'l/min';
  return '';
}

const DAY_CODES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'So'];
const PROGRAM_START: Record<string, [string, string]> = {
  programHC1: ['00:00', '24:00'],
  programDHW: ['04:00', '22:00'],
  programFan: ['06:00', '22:00'],
};

function initial(): Record<string, unknown> {
  const values: Record<string, unknown> = {
    'sGlobal.outsideTemp': -1.8,
    'sGlobal.flowTemp': 42.1,
    'sGlobal.returnTemp': 38.7,
    'sGlobal.hotGasTemp': 76.9,
    'sGlobal.dhwTemp': 40.5,
    'sGlobal.evaporatorTemp': 4.6,
    'sGlobal.condenserTemp': 40.6,
    'sGlobal.insideTemp': 20,
    // Nicht angeschlossene Fühler meldet die LWZ mit -60 °C (echte Anlage ohne Solar und zweiten Heizkreis)
    'sGlobal.collectorTemp': -60,
    'sGlobal.flowTempHC2': -60,
    'sGlobal.flowRate': 22.5,
    'sGlobal.p_HCw': 1.7,
    'sGlobal.P_Hd': 17.89,
    'sGlobal.P_Nd': 4.6,
    'sGlobal.inputVentilatorSpeed': 41,
    'sGlobal.outputVentilatorSpeed': 26,
    'sGlobal.mainVentilatorSpeed': 18,
    'sGlobal.relHumidity': 38.5,
    'sGlobal.compressor': true,
    'sGlobal.heatingCircuitPump': true,
    'sGlobal.dhwPump': false,
    'sGlobal.boosterStage1': false,
    'sGlobal.boosterStage2': false,
    'sGlobal.boosterStage3': false,
    'sGlobal.diverterValve': false,
    'sGlobal.evuRelease': true,
    'sHC1.heatSetTemp': 26.6,
    'sHC1.heatTemp': 39.6,
    'sHC1.roomSetTemp': 20,
    'sDHW.dhwSetTemp': 45,
    'sFan.pFanstageXAirflowInlet': 162,
    'sTimedate.hour': 14,
    sHeatHCDay: 11919,
    sHeatHCTotal: 54390,
    sHeatDHWDay: 9084,
    sHeatDHWTotal: 32387,
    sHeatRecoveredDay: 8996,
    sElectrHCDay: 4147,
    sElectrHCTotal: 20726,
    sElectrDHWDay: 4383,
    sElectrDHWTotal: 15395,
    pOpMode: 'automatic',
    p01RoomTempDayHC1: 20,
    p02RoomTempNightHC1: 21,
    p03RoomTempStandbyHC1: 10,
    p04DHWsetDayTemp: 45,
    p05DHWsetNightTemp: 45,
    p06DHWsetStandbyTemp: 10,
    p07FanStageDay: 2,
    p08FanStageNight: 1,
    p09FanStageStandby: 0,
    p99FanStageParty: 3,
  };
  for (const [prefix, [start, end]] of Object.entries(PROGRAM_START)) {
    for (const day of DAY_CODES) {
      for (const slot of [0, 1, 2]) {
        values[`${prefix}_${day}_${slot}.start`] = slot === 0 ? start : 'n.a.';
        values[`${prefix}_${day}_${slot}.end`] = slot === 0 ? end : 'n.a.';
      }
    }
  }
  return values;
}

export function createFoehnMock({ delayMs = 0 }: { delayMs?: number } = {}): MockFoehn {
  const readings = (): unknown[] => {
    const updated = mock.updated ?? new Date().toISOString();
    const all: Record<string, unknown> = {
      ...mock.values,
      'sLast10errors.number_of_faults': mock.fault ? 1 : 0,
      ...(mock.fault ? { 'sLast10errors.fault0CODE': mock.fault, 'sLast10errors.fault0TIME': '14:54', 'sLast10errors.fault0DATE': '26.12' } : {}),
    };
    return Object.entries(all).map(([key, value]) => {
      const [register = '', field] = key.split('.');
      const unit = mock.units[key] ?? unitOf(key);
      return { key, register, ...(field ? { field } : {}), value, ...(unit ? { unit } : {}), updated };
    });
  };
  const registers = (): unknown[] => {
    const names = new Set([...Object.keys(mock.values).map((key) => key.split('.')[0] ?? ''), ...Object.keys(PARAMETERS)]);
    return [...names].map((name) => ({
      name,
      cmd: '0A0000',
      layout: PARAMETERS[name]?.layout ?? null,
      ...(PARAMETERS[name] ? { min: PARAMETERS[name].min, max: PARAMETERS[name].max } : {}),
      ...(PARAMETERS[name]?.unit ? { unit: PARAMETERS[name].unit } : {}),
      writable: false,
      category: name.startsWith('program') ? 'program' : name.startsWith('p') ? 'parameter' : 'status',
      fields: [],
    }));
  };

  const server = createServer((req, res) => {
    const send = (status: number, body: unknown): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const answer = (): void => {
      if (req.method !== 'GET') {
        mock.writes.push(`${req.method} ${path}`);
        return send(405, { error: 'the mock is read-only' });
      }
      if (mock.down) return send(500, { error: 'down' });
      if (path === '/api/v1/health') {
        const connected = !mock.disconnected;
        return send(connected ? 200 : 503, {
          status: connected ? 'ok' : 'disconnected',
          version: '0.2.0',
          firmware: '5.39',
          tables: 'FHEM 00_THZ.pm v0.210',
          read_only: true,
          readings: Object.keys(mock.values).length,
          link: { connected, requests: 1, errors: connected ? 0 : 1, ...(connected ? {} : { last_error: 'serial port closed' }), unsupported: [] },
        });
      }
      if (path === '/api/v1/readings') {
        if (mock.garbled === 'text') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>oops</html>');
        return send(200, mock.garbled === 'shape' ? { oops: true } : readings());
      }
      if (path === '/api/v1/registers') return send(200, registers());
      send(404, { error: `not found: ${path}` });
    };
    if (delayMs) setTimeout(answer, delayMs);
    else answer();
  });

  const mock: MockFoehn = {
    server,
    values: initial(),
    units: {},
    down: false,
    disconnected: false,
    garbled: false,
    updated: null,
    fault: '',
    writes: [],
    reset() {
      mock.values = initial();
      mock.units = {};
      mock.down = false;
      mock.disconnected = false;
      mock.garbled = false;
      mock.updated = null;
      mock.fault = '';
      mock.writes = [];
    },
    listen: (port = 0) =>
      new Promise((done) => {
        server.listen(port, '127.0.0.1', () => {
          const address = server.address();
          done(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}`);
        });
      }),
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
  return mock;
}
