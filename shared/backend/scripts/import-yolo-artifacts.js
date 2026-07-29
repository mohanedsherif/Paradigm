#!/usr/bin/env node
import fs from 'fs/promises';
import path from 'path';
import { pathToFileURL } from 'url';
import '../config/env.js';
import { findMediaForYoloArtifact, replaceMediaDetections } from '../db/repositories/mediaDetections.repository.js';

function parseArgs(argv) {
  const options = {
    jsonDir: path.resolve('AI_models/yolo/outputs/event_final/json'),
    modelName: 'yoloe',
    modelVersion: 'yoloe-26s-seg',
  };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--json-dir') options.jsonDir = path.resolve(argv[++index]);
    else if (argv[index] === '--model-name') options.modelName = argv[++index];
    else if (argv[index] === '--model-version') options.modelVersion = argv[++index];
  }
  return options;
}

export async function importYoloArtifacts(options = {}) {
  const config = { ...parseArgs([]), ...options };
  const files = (await fs.readdir(config.jsonDir)).filter((name) => name.endsWith('_detections.json')).sort();
  const result = { discovered: files.length, imported: 0, unmatched: 0, failed: 0, review: 0, detections: 0, errors: [] };

  for (const file of files) {
    try {
      const payload = JSON.parse(await fs.readFile(path.join(config.jsonDir, file), 'utf8'));
      const imageName = path.basename(payload.image || file.replace(/_detections\.json$/i, ''));
      const media = await findMediaForYoloArtifact(imageName);
      if (!media) {
        result.unmatched += 1;
        continue;
      }
      await replaceMediaDetections({
        mediaId: media.id,
        detections: payload.detections || [],
        primaryCategory: payload.sorted_category,
        classificationReason: payload.category_reason,
        categoryScores: payload.category_scores,
        modelName: config.modelName,
        modelVersion: config.modelVersion,
      });
      result.imported += 1;
      result.detections += (payload.detections || []).length;
      if (payload.sorted_category === 'review') result.review += 1;
    } catch (error) {
      result.failed += 1;
      result.errors.push({ file, code: error.code || 'YOLO_IMPORT_FAILED', message: error.message });
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await importYoloArtifacts(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify(result, null, 2));
  if (result.failed) process.exitCode = 1;
}
