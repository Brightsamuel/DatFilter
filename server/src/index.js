import { aiAvailable, config } from './config.js';
import { createApp } from './app.js';

// `npm run dev` passes --api-only: Vite serves the Vue app then (with live updates).
const apiOnly = process.argv.includes('--api-only');
const app = createApp({}, { serveClient: !apiOnly });
const address = `http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${config.port}`;

app.listen(config.port, config.host, () => {
  if (app.locals.servesClient) console.log(`DatFilter on ${address}`);
  else if (apiOnly) console.log(`DatFilter API on ${address} (open the app at the address Vite shows, normally http://localhost:5173)`);
  else console.log(`DatFilter API on ${address}. The app isn't built yet: run "npm run build", then start the server again.`);
  console.log(aiAvailable() ? `AI mode: on (${config.ai.model})` : 'AI mode: off (add ANTHROPIC_API_KEY to server/.env to enable)');
});
