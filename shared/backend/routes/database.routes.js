import { Router } from 'express';
import {
  deleteRows,
  getStorageObject,
  insertRows,
  listRows,
  removeStorageObjects,
  saveStorageObject,
  updateRows,
  upsertRow
} from '../services/localDatabase.service.js';

const router = Router();

function parseQuery(req) {
  return {
    columns: req.query.columns || '*',
    filters: req.query.filters ? JSON.parse(req.query.filters) : [],
    order: req.query.order ? JSON.parse(req.query.order) : null,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    from: req.query.from ? Number(req.query.from) : undefined,
    to: req.query.to ? Number(req.query.to) : undefined,
    single: req.query.single === 'true',
    count: req.query.count === 'true'
  };
}

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

router.get('/db/:table', asyncHandler((req, res) => {
  res.json(listRows(req.params.table, parseQuery(req)));
}));

router.post('/db/:table', asyncHandler((req, res) => {
  res.status(201).json(insertRows(req.params.table, req.body.rows || req.body));
}));

router.patch('/db/:table', asyncHandler((req, res) => {
  res.json(updateRows(req.params.table, req.body.filters || [], req.body.patch || {}));
}));

router.delete('/db/:table', asyncHandler((req, res) => {
  res.json(deleteRows(req.params.table, req.body.filters || []));
}));

router.put('/db/:table/upsert', asyncHandler((req, res) => {
  res.json(upsertRow(req.params.table, req.body.row || req.body, req.body.key || 'key'));
}));

router.post('/storage/:bucket', asyncHandler((req, res) => {
  const result = saveStorageObject(req.params.bucket, req.body.path, {
    dataUrl: req.body.dataUrl,
    contentType: req.body.contentType,
    name: req.body.name
  });
  res.status(201).json({ data: result });
}));

router.get('/storage/:bucket/:path', asyncHandler((req, res) => {
  const object = getStorageObject(req.params.bucket, req.params.path);
  if (!object) {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  const match = /^data:(.+);base64,(.+)$/.exec(object.dataUrl || '');
  if (!match) {
    res.status(422).json({ error: 'Invalid stored file' });
    return;
  }

  res.type(match[1]);
  res.send(Buffer.from(match[2], 'base64'));
}));

router.delete('/storage/:bucket', asyncHandler((req, res) => {
  res.json(removeStorageObjects(req.params.bucket, req.body.paths || []));
}));

export default router;
