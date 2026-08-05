import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { getItemContentBuffer } from './graphDrive.service.js';
import {
  findMediaNeedingClassification,
  markMediaClassificationStatus,
  replaceMediaDetections,
} from '../db/repositories/mediaDetections.repository.js';

const execFileAsync = promisify(execFile);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function resolveProjectPath(value, fallback) {
  const candidate = String(value || fallback);
  return path.isAbsolute(candidate) ? candidate : path.resolve(projectRoot, candidate);
}

export function resolveYoloConfig() {
  return {
    python: process.env.YOLO_PYTHON_EXECUTABLE
      ? resolveProjectPath(process.env.YOLO_PYTHON_EXECUTABLE)
      : 'python',
    script: resolveProjectPath(process.env.YOLO_SCRIPT_PATH, 'AI_models/yolo/model.py'),
    weights: resolveProjectPath(process.env.YOLO_WEIGHTS_PATH, 'AI_models/yolo/models/yoloe-26s-seg.pt'),
    device: process.env.YOLO_DEVICE || 'auto',
    modelName: process.env.YOLO_MODEL_NAME || 'yoloe',
    modelVersion: process.env.YOLO_MODEL_VERSION || 'yoloe-26s-seg',
    podiumFallback: process.env.YOLO_PODIUM_FALLBACK !== 'false',
    timeoutMs: Number(process.env.YOLO_BATCH_TIMEOUT_MS) || 30 * 60 * 1000,
  };
}

function extensionFor(media) {
  const extension = String(media.extension || path.extname(media.file_name || '')).replace(/^\./, '').toLowerCase();
  return ['jpg', 'jpeg', 'png', 'webp'].includes(extension) ? `.${extension}` : '.jpg';
}

function safeFailure(error) {
  if (error?.killed) return 'YOLO processing timed out.';
  return String(error?.message || 'YOLO processing failed.').slice(0, 1_000);
}

async function prepareBatch(mediaRows, inputDir) {
  const mapping = new Map();
  for (const media of mediaRows) {
    await markMediaClassificationStatus(media.id, 'processing');
    const fileName = `${media.id}${extensionFor(media)}`;
    const content = await getItemContentBuffer(media.onedrive_drive_id, media.onedrive_item_id);
    await fs.writeFile(path.join(inputDir, fileName), content);
    mapping.set(media.id, media);
  }
  return mapping;
}

async function executeBatch(mediaRows, rootDir) {
  const settings = resolveYoloConfig();
  const inputDir = path.join(rootDir, 'input');
  const outputDir = path.join(rootDir, 'output');
  await fs.mkdir(inputDir, { recursive: true });
  await fs.mkdir(outputDir, { recursive: true });
  const mapping = await prepareBatch(mediaRows, inputDir);
  const args = [
    settings.script,
    inputDir,
    '--weights', settings.weights,
    '--output', outputDir,
    '--json', outputDir,
    '--device', settings.device,
  ];
  if (!settings.podiumFallback) args.push('--no-podium-fallback');
  const startedAt = performance.now();
  await execFileAsync(settings.python, args, {
    cwd: path.dirname(settings.script),
    timeout: settings.timeoutMs,
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024,
  });
  const yoloMs = performance.now() - startedAt;

  const jsonDir = path.join(outputDir, 'json');
  let detectionsStored = 0;
  let review = 0;
  for (const [mediaId] of mapping) {
    const matches = (await fs.readdir(jsonDir)).filter((name) => name.startsWith(mediaId) && name.endsWith('_detections.json'));
    if (matches.length !== 1) throw new Error(`YOLO did not produce exactly one artifact for media ${mediaId}.`);
    const payload = JSON.parse(await fs.readFile(path.join(jsonDir, matches[0]), 'utf8'));
    await replaceMediaDetections({
      mediaId,
      detections: payload.detections || [],
      primaryCategory: payload.sorted_category,
      classificationReason: payload.category_reason,
      categoryScores: payload.category_scores,
      modelName: settings.modelName,
      modelVersion: settings.modelVersion,
    });
    detectionsStored += (payload.detections || []).length;
    if (payload.sorted_category === 'review') review += 1;
  }
  return { completed: mediaRows.length, review, detectionsStored, yoloMs };
}

async function processWithIsolation(mediaRows, tempRoot) {
  const batchRoot = await fs.mkdtemp(path.join(tempRoot, 'batch-'));
  try {
    return await executeBatch(mediaRows, batchRoot);
  } catch (error) {
    if (mediaRows.length > 1) {
      const midpoint = Math.floor(mediaRows.length / 2);
      const left = await processWithIsolation(mediaRows.slice(0, midpoint), tempRoot);
      const right = await processWithIsolation(mediaRows.slice(midpoint), tempRoot);
      return {
        completed: left.completed + right.completed,
        review: left.review + right.review,
        detectionsStored: left.detectionsStored + right.detectionsStored,
        failed: (left.failed || 0) + (right.failed || 0),
        errors: [...(left.errors || []), ...(right.errors || [])],
        yoloMs: left.yoloMs + right.yoloMs,
      };
    }
    await markMediaClassificationStatus(mediaRows[0].id, 'failed', safeFailure(error)).catch(() => {});
    return { completed: 0, review: 0, detectionsStored: 0, failed: 1, errors: [safeFailure(error)], yoloMs: 0 };
  } finally {
    const resolved = path.resolve(batchRoot);
    const tempResolved = path.resolve(tempRoot);
    if (resolved.startsWith(`${tempResolved}${path.sep}`)) {
      await fs.rm(resolved, { recursive: true, force: true });
    }
  }
}

// Forces detection on specific, already-known media rows (bypassing the
// classification_status/retry filters in findMediaNeedingClassification),
// for callers that just re-categorized a photo and want its detections
// refreshed immediately rather than waiting for the next backfill sweep.
export async function runYoloForMedia(mediaRows) {
  if (!mediaRows.length) return { scanned: 0, completed: 0, review: 0, failed: 0, detectionsStored: 0, yoloMs: 0 };
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'paradigm-yolo-'));
  try {
    const result = await processWithIsolation(mediaRows, tempRoot);
    return { scanned: mediaRows.length, failed: 0, ...result };
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

export async function runYoloBackfill(options = {}) {
  const mediaRows = await findMediaNeedingClassification(options);
  if (!mediaRows.length) return { scanned: 0, completed: 0, review: 0, failed: 0, detectionsStored: 0, yoloMs: 0 };
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'paradigm-yolo-'));
  try {
    const result = await processWithIsolation(mediaRows, tempRoot);
    return { scanned: mediaRows.length, failed: 0, ...result };
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}
