// Einstieg des Dienstes: Konfiguration aus der Umgebung lesen und starten.
import { createApp, loadConfig } from './app.ts';

const app = createApp(loadConfig(process.env));
await app.start();
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void app.stop().then(() => process.exit(0)));
