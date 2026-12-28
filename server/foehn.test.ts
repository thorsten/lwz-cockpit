import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Foehn, FoehnError } from './foehn.ts';
import { SourceError } from './source.ts';
import { createFoehnMock, type MockFoehn } from './testing/mock-foehn.ts';

let mock: MockFoehn;
let url: string;

beforeAll(async () => {
  mock = createFoehnMock();
  url = await mock.listen();
});
afterEach(() => mock.reset());
afterAll(() => mock.close());

describe('Foehn client', () => {
  it('reads readings with key, register, value and unit', async () => {
    mock.updated = '2026-12-28T08:00:00Z';
    const at = Date.UTC(2026, 11, 28, 8);
    const readings = await new Foehn(`${url}/`).readings();
    expect(readings.find((r) => r.key === 'sGlobal.flowTemp')).toEqual({ key: 'sGlobal.flowTemp', register: 'sGlobal', value: 42.1, unit: '°C', updated: at });
    expect(readings.find((r) => r.key === 'sGlobal.compressor')).toEqual({ key: 'sGlobal.compressor', register: 'sGlobal', value: true, updated: at });
    expect(readings.find((r) => r.key === 'pOpMode')).toEqual({ key: 'pOpMode', register: 'pOpMode', value: 'automatic', updated: at });
    expect(readings.find((r) => r.key === 'sHeatHCDay')).toEqual({ key: 'sHeatHCDay', register: 'sHeatHCDay', value: 11919, unit: 'Wh', updated: at });
  });

  it('reads registers with limits, layout and unit', async () => {
    const registers = await new Foehn(url).registers();
    expect(registers.find((r) => r.name === 'p01RoomTempDayHC1')).toEqual({ name: 'p01RoomTempDayHC1', layout: '5temp', min: '12', max: '30', unit: '°C' });
    expect(registers.find((r) => r.name === 'p07FanStageDay')).toEqual({ name: 'p07FanStageDay', layout: '1clean', min: '0', max: '3' });
    expect(registers.find((r) => r.name === 'sGlobal')).toEqual({ name: 'sGlobal' });
  });

  it('never sends anything but GET', async () => {
    const foehn = new Foehn(url);
    await foehn.readings();
    await foehn.registers();
    expect(mock.writes).toEqual([]);
  });

  it('reports a heat pump that Föhn has lost', async () => {
    mock.disconnected = true;
    const err = await new Foehn(url).readings().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FoehnError);
    expect(err).toBeInstanceOf(SourceError);
    expect((err as Error).message).toBe('Föhn hat keine Verbindung zur Wärmepumpe (serial port closed)');
  });

  it('reports HTTP errors', async () => {
    mock.down = true;
    await expect(new Foehn(url).readings()).rejects.toThrow('Föhn antwortet mit HTTP 500 auf /api/v1/health');
    await expect(new Foehn(url).registers()).rejects.toThrow('Föhn antwortet mit HTTP 500 auf /api/v1/registers');
  });

  it('reports answers that are not what Föhn should send', async () => {
    mock.garbled = 'text';
    await expect(new Foehn(url).readings()).rejects.toThrow('Föhn antwortet auf /api/v1/readings nicht mit JSON (HTTP 200)');
    mock.garbled = 'shape';
    await expect(new Foehn(url).readings()).rejects.toThrow('Unerwartete Antwort von Föhn auf /api/v1/readings');
    mock.garbled = false;
    mock.values['sGlobal.flowTemp'] = null;
    await expect(new Foehn(url).readings()).rejects.toThrow('Unerwartete Antwort von Föhn auf /api/v1/readings');
    mock.values['sGlobal.flowTemp'] = { nested: 1 };
    await expect(new Foehn(url).readings()).rejects.toThrow(FoehnError);
    mock.values['sGlobal.flowTemp'] = 42.1;
    mock.updated = 'gestern';
    await expect(new Foehn(url).readings()).rejects.toThrow('Unerwartete Antwort von Föhn auf /api/v1/readings');
  });

  it('reports a Föhn that cannot be reached or does not answer in time', async () => {
    // Ein Port, an dem sicher niemand mehr lauscht (feste niedrige Ports wie 1 lehnt fetch schon selbst ab)
    const gone = createFoehnMock();
    const goneUrl = await gone.listen();
    await gone.close();
    const refused = await new Foehn(goneUrl).readings().catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(FoehnError);
    expect((refused as Error).message).toBe(`${goneUrl}/api/v1/health: fetch failed (ECONNREFUSED)`);

    const slow = createFoehnMock({ delayMs: 300 });
    const slowUrl = await slow.listen();
    try {
      await expect(new Foehn(slowUrl, { timeoutMs: 30 }).readings()).rejects.toThrow(`keine Antwort von ${slowUrl} nach 0.03 s`);
    } finally {
      await slow.close();
    }
  });
});
