import express from 'express';
import fs from 'fs';
import path from 'path';
import databaseRoutes from './routes/database.routes.js';
import healthRoutes from './routes/health.routes.js';
import mediaRoutes from './routes/media.routes.js';
import messageRoutes from './routes/message.routes.js';
import { errorHandler } from './middleware/error.middleware.js';
import { notFound } from './middleware/notFound.middleware.js';
import { env } from './config/env.js';

const app = express();

app.use(express.json({ limit: '50mb' }));

app.use('/api', healthRoutes);
app.use('/api', messageRoutes);
app.use('/api', mediaRoutes);
app.use('/api', databaseRoutes);

if (fs.existsSync(env.frontendDist)) {
  app.use(express.static(env.frontendDist));

  app.get('*', (_req, res) => {
    res.sendFile(path.join(env.frontendDist, 'index.html'));
  });
}

app.use(notFound);
app.use(errorHandler);

export default app;
