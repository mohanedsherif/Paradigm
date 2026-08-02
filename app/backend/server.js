import app from './app.js';
import { env } from '../../shared/backend/config/env.js';
import { registerGracefulShutdown } from '../../shared/backend/utils/gracefulShutdown.js';

const server = app.listen(env.port, env.host, () => {
  console.log(`Backend running on http://${env.host}:${env.port}`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `Port ${env.port} is already in use on ${env.host}. Stop the existing process or start this server with a different PORT value.`
    );
    console.error(`Examples: lsof -nP -iTCP:${env.port} -sTCP:LISTEN, PORT=3001 npm run dev`);
    process.exit(1);
  }

  throw error;
});

registerGracefulShutdown({
  name: 'backend-server',
  onShutdown: () => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  })
});
