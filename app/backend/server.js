import app from './app.js';
import { env } from '../../shared/backend/config/env.js';
import { verifyServiceStartup } from '../../shared/backend/config/startup.js';
import { registerGracefulShutdown } from '../../shared/backend/utils/gracefulShutdown.js';

async function main() {
  await verifyServiceStartup({ service: 'web' });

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
      // Drop idle keep-alive sockets before closing. This prevents Node's
      // watcher from racing the old process during a hot restart and trying
      // to bind the development port while it is still draining connections.
      server.closeIdleConnections?.();
      server.close((error) => {
        if (!error || error.code === 'ERR_SERVER_NOT_RUNNING') resolve();
        else reject(error);
      });
    })
  });
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
