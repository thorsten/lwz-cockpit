// Startet das nachgebaute Föhn für die Entwicklung: make mock-foehn, dann
// SOURCE=foehn FOEHN_URL=http://localhost:8580 make dev
import { createFoehnMock } from './mock-foehn.ts';

const mock = createFoehnMock({ delayMs: Number(process.env.MOCK_DELAY_MS ?? 0) });
console.log(`Mock-Föhn auf ${await mock.listen(Number(process.env.MOCK_PORT ?? 8580))}`);
