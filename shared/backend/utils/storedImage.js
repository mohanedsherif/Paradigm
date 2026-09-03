const DATA_IMAGE_PATTERN = /^data:image\/(png|jpe?g|webp|gif);base64,([a-z0-9+/=\s]+)$/i;
const URL_IMAGE_PATTERN = /^(https?:\/\/|\/)/i;
const DEFAULT_MAX_IMAGE_BYTES = 1024 * 1024;

function defaultError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function normalizeStoredImage(value, fieldName = 'Image', options = {}) {
  const source = String(value ?? '').trim();
  if (!source) return '';

  const createError = options.createError || defaultError;
  const maxBytes = Number(options.maxBytes || DEFAULT_MAX_IMAGE_BYTES);
  const fail = (message) => { throw createError(message, 400); };

  if (URL_IMAGE_PATTERN.test(source) && !source.startsWith('data:')) {
    if (source.length > 1000) fail(`${fieldName} URL is too long.`);
    return source;
  }

  const match = DATA_IMAGE_PATTERN.exec(source);
  if (!match) fail(`${fieldName} must be a PNG, JPG, WEBP, or GIF image.`);

  const base64 = match[2].replace(/\s/g, '');
  const estimatedBytes = Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
  if (estimatedBytes > maxBytes) {
    fail(`${fieldName} must be smaller than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }

  return `data:image/${match[1].toLowerCase().replace('jpg', 'jpeg')};base64,${base64}`;
}
