import { aiAvailable, config } from './config.js';
import { createApp } from './app.js';

const app = createApp();

app.listen(config.port, config.host, () => {
  console.log(`DatFilter API on http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${config.port}`);
  console.log(aiAvailable() ? `AI mode: on (${config.ai.model})` : 'AI mode: off (add ANTHROPIC_API_KEY to server/.env to enable)');
});
