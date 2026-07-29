#!/usr/bin/env node
import crypto from 'crypto';
import '../config/env.js';
import { getDatabasePool } from '../db/client.js';

const SCALES = [40, 100, 1_000, 4_000];
const DIMENSIONS = 768;

function vectorLiteral(index) {
  const first = ((index % 97) + 1) / 100;
  const second = ((index % 53) + 1) / 100;
  const norm = Math.sqrt(first * first + second * second);
  return `[${[first / norm, second / norm, ...Array(DIMENSIONS - 2).fill(0)].join(',')}]`;
}

function controlledHashBenchmark(size) {
  const startedAt = performance.now();
  const hashes = new Set();
  for (let index = 0; index < size; index += 1) {
    const content = Buffer.alloc(32 * 1024, index % 251);
    content.writeUInt32BE(index, 0);
    hashes.add(crypto.createHash('sha256').update(content).digest('hex'));
  }
  return { sha256Ms: performance.now() - startedAt, uniqueHashes: hashes.size };
}

async function insertVectors(client, tableName, size) {
  const startedAt = performance.now();
  const batchSize = 100;
  for (let offset = 0; offset < size; offset += batchSize) {
    const count = Math.min(batchSize, size - offset);
    const ids = Array.from({ length: count }, (_, index) => offset + index);
    const vectors = ids.map(vectorLiteral);
    await client.query(
      `insert into ${tableName}(id, embedding)
       select ids.id, vectors.value::extensions.vector
       from unnest($1::integer[]) with ordinality ids(id, position)
       join unnest($2::text[]) with ordinality vectors(value, position) using(position)`,
      [ids, vectors],
    );
  }
  return performance.now() - startedAt;
}

async function benchmarkScale(client, size) {
  const tableName = `media_ai_benchmark_${size}`;
  const hashes = controlledHashBenchmark(size);
  await client.query(`create temporary table ${tableName}(id integer primary key, embedding extensions.vector(768) not null) on commit drop`);
  const databaseWriteMs = await insertVectors(client, tableName, size);
  const indexStartedAt = performance.now();
  await client.query(`create index ${tableName}_hnsw on ${tableName} using hnsw(embedding extensions.vector_cosine_ops)`);
  await client.query(`analyze ${tableName}`);
  const vectorIndexBuildMs = performance.now() - indexStartedAt;
  const queryVector = vectorLiteral(Math.floor(size / 2));
  const searchStartedAt = performance.now();
  await client.query(
    `select id, 1 - (embedding <=> $1::extensions.vector) similarity
     from ${tableName} order by embedding <=> $1::extensions.vector limit 30`,
    [queryVector],
  );
  const vectorSearchMs = performance.now() - searchStartedAt;
  const plan = await client.query(
    `explain (format json)
     select id from ${tableName} order by embedding <=> $1::extensions.vector limit 30`,
    [queryVector],
  );
  const planText = JSON.stringify(plan.rows[0]['QUERY PLAN']);
  return {
    images: size,
    uniqueHashes: hashes.uniqueHashes,
    sha256Ms: +hashes.sha256Ms.toFixed(2),
    databaseWriteMs: +databaseWriteMs.toFixed(2),
    vectorIndexBuildMs: +vectorIndexBuildMs.toFixed(2),
    vectorSearchMs: +vectorSearchMs.toFixed(2),
    hnswUsed: planText.includes(`${tableName}_hnsw`),
  };
}

const database = getDatabasePool();
if (!database) throw new Error('DATABASE_URL is required for the media AI performance test.');
const client = await database.connect();
try {
  await client.query('begin');
  const results = [];
  for (const size of SCALES) results.push(await benchmarkScale(client, size));
  console.log(JSON.stringify({
    type: 'controlled_infrastructure_scale_test',
    note: 'Synthetic hashes/vectors measure infrastructure only; they do not claim YOLO, CLIP, or retrieval-quality results.',
    results,
  }, null, 2));
} finally {
  await client.query('rollback').catch(() => {});
  client.release();
  await database.end();
}
