function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function mergeTranslations(...sources) {
  return sources.reduce((result, source) => {
    Object.entries(source || {}).forEach(([key, value]) => {
      result[key] = isRecord(value) && isRecord(result[key])
        ? mergeTranslations(result[key], value)
        : value;
    });
    return result;
  }, {});
}
