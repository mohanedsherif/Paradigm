const buckets = new Map();

function clientKey(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

export function createRateLimiter({ windowMs = 60_000, max = 120, scope = 'api' } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${scope}:${clientKey(req)}`;
    const current = buckets.get(key);
    const bucket = !current || current.resetAt <= now
      ? { count: 0, resetAt: now + windowMs }
      : current;

    bucket.count += 1;
    buckets.set(key, bucket);
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      res.status(429).json({ code: 'RATE_LIMITED', error: 'Too many requests. Please try again later.' });
      return;
    }

    // Opportunistic cleanup keeps the in-memory limiter bounded without a
    // background timer. Production multi-instance deployments should replace
    // this adapter with the shared rate-limit store documented in README.
    if (buckets.size > 10_000) {
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(bucketKey);
      }
    }

    next();
  };
}

export function clearRateLimitBuckets() {
  buckets.clear();
}

