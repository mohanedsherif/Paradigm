import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import '../config/env.js';
import { getDatabasePool } from '../db/client.js';

const integration = process.env.RUN_DATABASE_INTEGRATION_TESTS === 'true' ? test : test.skip;

integration('AI schema enforces canonical hashes, linked duplicates, and detection persistence', async () => {
  const database = getDatabasePool();
  assert.ok(database, 'DATABASE_URL must be configured');
  const client = await database.connect();
  const hash = crypto.createHash('sha256').update('controlled-media-fixture').digest('hex');
  try {
    await client.query('begin');
    const canonical = await client.query(
      `insert into public.media(file_name,mime_type,sha256,classification_status,embedding_status)
       values('canonical.jpg','image/jpeg',$1,'review','pending') returning id`,
      [hash],
    );
    const duplicate = await client.query(
      `insert into public.media(file_name,mime_type,sha256,duplicate_of_media_id,classification_status,embedding_status,processing_status)
       values('duplicate.jpg','image/jpeg',$1,$2,'skipped_duplicate','skipped_duplicate','skipped_duplicate')
       returning duplicate_of_media_id`,
      [hash, canonical.rows[0].id],
    );
    assert.equal(duplicate.rows[0].duplicate_of_media_id, canonical.rows[0].id);

    await assert.rejects(
      client.query(
        `insert into public.media(file_name,mime_type,sha256) values('second-canonical.jpg','image/jpeg',$1)`,
        [hash],
      ),
      (error) => error.code === '23505',
    );
    // Recover the transaction after the expected constraint violation.
    await client.query('rollback');
    await client.query('begin');

    const media = await client.query(
      `insert into public.media(file_name,mime_type,sha256) values('detection.jpg','image/jpeg',$1) returning id`,
      [crypto.createHash('sha256').update('detection-fixture').digest('hex')],
    );
    await client.query(
      `insert into public.media_detections
       (media_id,detection_index,class_name,confidence,x1,y1,x2,y2,model_name,model_version)
       values($1,0,'podium',0.91,1,2,30,40,'yoloe','test')`,
      [media.rows[0].id],
    );
    const stored = await client.query(
      `select class_name,confidence,x1,y1,x2,y2 from public.media_detections where media_id=$1`,
      [media.rows[0].id],
    );
    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].class_name, 'podium');
    assert.equal(Number(stored.rows[0].confidence), 0.91);
  } finally {
    await client.query('rollback').catch(() => {});
    client.release();
  }
});
