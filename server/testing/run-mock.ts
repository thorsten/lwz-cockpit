// Startet das nachgebaute ISG für die Entwicklung: npm run mock
import { createMock } from './mock-isg.ts';

const mock = createMock({ delayMs: Number(process.env.MOCK_DELAY_MS ?? 0) });
console.log(`Mock-ISG auf ${await mock.listen(Number(process.env.MOCK_PORT ?? 8099))}`);
