import { flushDataStoreWrites } from '../services/dataStore.service.js';
import { usingPostgres } from '../config/env.js';

export function dataStoreWriteBarrier(req, res, next) {
  if (!usingPostgres || !req.path.startsWith('/api')) {
    next();
    return;
  }

  const send = res.send.bind(res);
  let finalizing = false;
  res.send = function sendAfterPostgresFlush(body) {
    if (finalizing) return send(body);
    finalizing = true;
    flushDataStoreWrites()
      .then(() => send(body))
      .catch(next);
    return res;
  };
  next();
}

