import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

// Initialize Redis client
// Supports both Upstash Redis (REST API) and standard Redis connections
const redis = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    })
  : process.env.REDIS_URL
  ? new Redis({
      url: process.env.REDIS_URL,
      token: process.env.REDIS_TOKEN || '',
    })
  : null;

// Per-IP rate limiter: 10 requests per minute
export const perIpRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '1 m'),
      analytics: true,
      prefix: '@upstash/ratelimit/ip',
    })
  : null;

// Global rate limiter: 100 requests per minute
export const globalMinuteRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(100, '1 m'),
      analytics: true,
      prefix: '@upstash/ratelimit/global/minute',
    })
  : null;

// Global rate limiter: 1000 requests per day
export const globalDayRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(1000, '1 d'),
      analytics: true,
      prefix: '@upstash/ratelimit/global/day',
    })
  : null;

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
  retryAfter?: number;
}

/**
 * Check rate limits for a given IP address
 * Returns the most restrictive limit that was hit
 */
export async function checkRateLimit(ip: string): Promise<RateLimitResult> {
  // If Redis is not configured, allow all requests (development mode)
  if (!redis || !perIpRateLimiter || !globalMinuteRateLimiter || !globalDayRateLimiter) {
    console.warn('Rate limiting disabled: Redis not configured');
    return {
      success: true,
      limit: Infinity,
      remaining: Infinity,
      reset: Date.now() + 60000,
    };
  }

  try {
    // Check all three rate limits in parallel
    const [ipResult, globalMinuteResult, globalDayResult] = await Promise.all([
      perIpRateLimiter.limit(ip),
      globalMinuteRateLimiter.limit('global'),
      globalDayRateLimiter.limit('global'),
    ]);

    // Find the most restrictive limit (first one that failed)
    if (!ipResult.success) {
      const resetTime = ipResult.reset * 1000; // Convert to milliseconds
      const retryAfter = Math.ceil((resetTime - Date.now()) / 1000);
      return {
        success: false,
        limit: 10,
        remaining: ipResult.remaining,
        reset: resetTime,
        retryAfter: retryAfter > 0 ? retryAfter : 0,
      };
    }

    if (!globalMinuteResult.success) {
      const resetTime = globalMinuteResult.reset * 1000;
      const retryAfter = Math.ceil((resetTime - Date.now()) / 1000);
      return {
        success: false,
        limit: 100,
        remaining: globalMinuteResult.remaining,
        reset: resetTime,
        retryAfter: retryAfter > 0 ? retryAfter : 0,
      };
    }

    if (!globalDayResult.success) {
      const resetTime = globalDayResult.reset * 1000;
      const retryAfter = Math.ceil((resetTime - Date.now()) / 1000);
      return {
        success: false,
        limit: 1000,
        remaining: globalDayResult.remaining,
        reset: resetTime,
        retryAfter: retryAfter > 0 ? retryAfter : 0,
      };
    }

    // All limits passed - return the most restrictive remaining count
    const minRemaining = Math.min(
      ipResult.remaining,
      globalMinuteResult.remaining,
      globalDayResult.remaining
    );
    const maxReset = Math.max(
      ipResult.reset * 1000,
      globalMinuteResult.reset * 1000,
      globalDayResult.reset * 1000
    );

    return {
      success: true,
      limit: 10, // Per-IP limit is the most restrictive
      remaining: minRemaining,
      reset: maxReset,
    };
  } catch (error) {
    // On Redis errors, log and allow the request (fail open)
    // In production, you might want to fail closed instead
    console.error('Rate limit check failed:', error);
    return {
      success: true,
      limit: Infinity,
      remaining: Infinity,
      reset: Date.now() + 60000,
    };
  }
}

/**
 * Extract client IP from request headers
 * Handles proxies, load balancers, and CDNs
 * Works with both Request and NextRequest types
 */
export function getClientIP(request: { headers: Headers | { get: (key: string) => string | null }; ip?: string }): string {
  // Try to get IP from NextRequest.ip property first (if available)
  if (request.ip && typeof request.ip === 'string') {
    return request.ip;
  }

  // Get headers - handle both Headers object and plain object
  const getHeader = (key: string): string | null => {
    if (request.headers instanceof Headers) {
      return request.headers.get(key);
    }
    return request.headers.get(key);
  };

  // Check various headers that might contain the real IP
  const forwardedFor = getHeader('x-forwarded-for');
  if (forwardedFor) {
    // x-forwarded-for can contain multiple IPs, take the first one
    const ips = forwardedFor.split(',').map(ip => ip.trim());
    return ips[0] || 'unknown';
  }

  const realIP = getHeader('x-real-ip');
  if (realIP) {
    return realIP;
  }

  const cfConnectingIP = getHeader('cf-connecting-ip'); // Cloudflare
  if (cfConnectingIP) {
    return cfConnectingIP;
  }

  // Last resort fallback - use a consistent value for unknown IPs
  // This ensures rate limiting still works even if IP can't be determined
  return 'unknown';
}

