import app from './app.js';
import { env } from '../../shared/backend/config/env.js';

app.listen(env.port, env.host, () => {
  console.log(`Backend running on http://${env.host}:${env.port}`);
});
