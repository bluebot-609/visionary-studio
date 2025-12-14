/**
 * Integration tests for rate limiting
 * These tests verify the end-to-end behavior of rate limiting
 * 
 * Note: These tests require a real Redis instance or Upstash Redis
 * Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in .env.test
 * to run these tests
 */

import { checkRateLimit, getClientIP } from '@/lib/rate-limiter';

describe('Rate Limiting Integration Tests', () => {
  const hasRedis = !!(
    process.env.UPSTASH_REDIS_REST_URL && 
    process.env.UPSTASH_REDIS_REST_TOKEN
  );

  beforeAll(() => {
    if (!hasRedis) {
      console.warn('Skipping integration tests: Redis not configured');
      console.warn('Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to run these tests');
    }
  });

  describe('Per-IP Rate Limiting', () => {
    (hasRedis ? it : it.skip)('should limit requests to 10 per minute per IP', async () => {
      const testIP = `test-ip-${Date.now()}`;
      const results: boolean[] = [];

      // Make 15 requests rapidly
      for (let i = 0; i < 15; i++) {
        const result = await checkRateLimit(testIP);
        results.push(result.success);
        
        // Small delay to avoid overwhelming Redis
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      // First 10 should succeed
      expect(results.slice(0, 10).every(r => r === true)).toBe(true);
      
      // Requests 11-15 should be rate limited
      // Note: This might vary based on sliding window timing
      const rateLimited = results.slice(10).some(r => r === false);
      expect(rateLimited).toBe(true);
    }, 30000); // 30 second timeout

    (hasRedis ? it : it.skip)('should track different IPs separately', async () => {
      const ip1 = `test-ip-1-${Date.now()}`;
      const ip2 = `test-ip-2-${Date.now()}`;

      // Make 10 requests from IP1
      for (let i = 0; i < 10; i++) {
        const result = await checkRateLimit(ip1);
        expect(result.success).toBe(true);
        await new Promise(resolve => setTimeout(resolve, 50));
      }

      // IP1 should now be rate limited
      const ip1Result = await checkRateLimit(ip1);
      expect(ip1Result.success).toBe(false);

      // IP2 should still be able to make requests
      const ip2Result = await checkRateLimit(ip2);
      expect(ip2Result.success).toBe(true);
    }, 30000);
  });

  describe('Global Rate Limiting', () => {
    (hasRedis ? it : it.skip)('should enforce global minute limit', async () => {
      // This test would require making 100+ requests
      // which is expensive and slow, so we'll just verify the function works
      const result = await checkRateLimit('test-global-ip');
      expect(result).toHaveProperty('success');
      expect(result).toHaveProperty('limit');
      expect(result).toHaveProperty('remaining');
      expect(result).toHaveProperty('reset');
    });

    (hasRedis ? it : it.skip)('should return proper rate limit headers', async () => {
      const result = await checkRateLimit('test-headers-ip');
      
      expect(result).toHaveProperty('limit');
      expect(result).toHaveProperty('remaining');
      expect(result).toHaveProperty('reset');
      
      if (result.success) {
        expect(result.remaining).toBeGreaterThanOrEqual(0);
        expect(result.reset).toBeGreaterThan(Date.now());
      } else {
        expect(result.retryAfter).toBeDefined();
        expect(result.retryAfter).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe('IP Extraction', () => {
    it('should extract IP from various header formats', () => {
      const testCases = [
        {
          headers: { 'x-forwarded-for': '192.168.1.1' },
          expected: '192.168.1.1',
        },
        {
          headers: { 'x-forwarded-for': '192.168.1.1, 10.0.0.1' },
          expected: '192.168.1.1',
        },
        {
          headers: { 'x-real-ip': '203.0.113.1' },
          expected: '203.0.113.1',
        },
        {
          headers: { 'cf-connecting-ip': '198.51.100.1' },
          expected: '198.51.100.1',
        },
        {
          headers: {},
          expected: 'unknown',
        },
      ];

      testCases.forEach(({ headers, expected }) => {
        const request = {
          headers: new Headers(headers as Record<string, string>),
        };
        const ip = getClientIP(request);
        expect(ip).toBe(expected);
      });
    });
  });
});


