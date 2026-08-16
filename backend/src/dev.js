import net from 'node:net';

const port = Number(process.env.PORT) || 3001;

function isPortOpen(value) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: value });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };

    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(500, () => finish(false));
  });
}

async function isParadigmBackend(value) {
  try {
    const response = await fetch(`http://127.0.0.1:${value}/api/health`, {
      signal: AbortSignal.timeout(750)
    });
    return response.ok;
  } catch {
    return false;
  }
}

if (await isPortOpen(port)) {
  if (await isParadigmBackend(port)) {
    console.log(`Paradigm backend is already running on port ${port}; reusing the existing server.`);
  } else {
    console.error(`Port ${port} is already in use by another process. Set PORT to a free port and update the frontend proxy if needed.`);
    process.exitCode = 1;
  }
} else {
  await import('./server.js');
}
