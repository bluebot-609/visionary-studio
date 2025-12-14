import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

// Mock Upstash modules before importing rate-limiter
jest.mock('@upstash/ratelimit');
jest.mock('@upstash/redis');

const mockRedis = {
  pipeline: jest.fn(),
};

const mockRatelimit = {
  limit: jest.fn(),
};

// Setup mocks before tests
(Redis as jest.MockedClass<typeof Redis>).mockImplementation(() => mockRedis as any);

// Mock Ratelimit class and its static method
(Ratelimit as jest.MockedClass<typeof Ratelimit>).mockImplementation(() => {
  // Return a new object each time, but with the same limit mock function
  return {
    limit: mockRatelimit.limit,
  } as any;
});

// Mock the static slidingWindow method
(Ratelimit.slidingWindow as jest.Mock) = jest.fn(() => ({}));

describe('Rate Limiter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    
    // Reset environment variables
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.REDIS_URL;
    delete process.env.REDIS_TOKEN;
  });

  describe('getClientIP', () => {
    it('should extract IP from x-forwarded-for header', async () => {
      const { getClientIP } = await import('@/lib/rate-limiter');
      const request = {
        headers: new Headers({
          'x-forwarded-for': '192.168.1.1, 10.0.0.1',
        }),
      };
      
      const ip = getClientIP(request);
      expect(ip).toBe('192.168.1.1');
    });

    it('should extract IP from x-real-ip header', async () => {
      const { getClientIP } = await import('@/lib/rate-limiter');
      const request = {
        headers: new Headers({
          'x-real-ip': '203.0.113.1',
        }),
      };
      
      const ip = getClientIP(request);
      expect(ip).toBe('203.0.113.1');
    });

    it('should extract IP from cf-connecting-ip header (Cloudflare)', async () => {
      const { getClientIP } = await import('@/lib/rate-limiter');
      const request = {
        headers: new Headers({
          'cf-connecting-ip': '198.51.100.1',
        }),
      };
      
      const ip = getClientIP(request);
      expect(ip).toBe('198.51.100.1');
    });

    it('should use request.ip if available', async () => {
      const { getClientIP } = await import('@/lib/rate-limiter');
      const request = {
        ip: '172.16.0.1',
        headers: new Headers(),
      };
      
      const ip = getClientIP(request);
      expect(ip).toBe('172.16.0.1');
    });

    it('should return "unknown" if no IP can be determined', async () => {
      const { getClientIP } = await import('@/lib/rate-limiter');
      const request = {
        headers: new Headers(),
      };
      
      const ip = getClientIP(request);
      expect(ip).toBe('unknown');
    });

    it('should handle plain object headers', async () => {
      const { getClientIP } = await import('@/lib/rate-limiter');
      const request = {
        headers: {
          get: (key: string) => key === 'x-forwarded-for' ? '192.168.1.100' : null,
        },
      };
      
      const ip = getClientIP(request);
      expect(ip).toBe('192.168.1.100');
    });
  });

  describe('checkRateLimit - without Redis', () => {
    it('should allow all requests when Redis is not configured', async () => {
      const { checkRateLimit } = await import('@/lib/rate-limiter');
      const result = await checkRateLimit('192.168.1.1');
      
      expect(result.success).toBe(true);
      expect(result.limit).toBe(Infinity);
      expect(result.remaining).toBe(Infinity);
    });
  });

  describe('checkRateLimit - with Redis', () => {
    beforeEach(() => {
      // Clear mocks first
      jest.clearAllMocks();
      mockRatelimit.limit.mockClear();
      
      // Re-setup mocks BEFORE resetting modules (mocks persist across resetModules)
      (Redis as jest.MockedClass<typeof Redis>).mockImplementation(() => mockRedis as any);
      (Ratelimit as jest.MockedClass<typeof Ratelimit>).mockImplementation(() => mockRatelimit as any);
      
      // Set up environment to enable Redis BEFORE resetting modules
      process.env.UPSTASH_REDIS_REST_URL = 'https://test.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
      
      // Reset modules so the rate-limiter picks up the new env vars
      // The mocks are already set up, so they'll be used when the module imports
      jest.resetModules();
    });

    it('should allow request when all limits pass', async () => {
      // Mock successful rate limit checks
      mockRatelimit.limit
        .mockResolvedValueOnce({ success: true, remaining: 5, reset: Math.floor(Date.now() / 1000) + 60 }) // IP limit
        .mockResolvedValueOnce({ success: true, remaining: 50, reset: Math.floor(Date.now() / 1000) + 60 }) // Global minute
        .mockResolvedValueOnce({ success: true, remaining: 500, reset: Math.floor(Date.now() / 1000) + 86400 }); // Global day

      const { checkRateLimit } = await import('@/lib/rate-limiter');
      const result = await checkRateLimit('192.168.1.1');
      
      expect(result.success).toBe(true);
      expect(result.limit).toBe(10);
      expect(result.remaining).toBeLessThanOrEqual(5);
    });

    it('should reject request when per-IP limit is exceeded', async () => {
      const resetTime = Math.floor(Date.now() / 1000) + 30;
      
      mockRatelimit.limit
        .mockResolvedValueOnce({ success: false, remaining: 0, reset: resetTime }) // IP limit exceeded
        .mockResolvedValueOnce({ success: true, remaining: 50, reset: Math.floor(Date.now() / 1000) + 60 })
        .mockResolvedValueOnce({ success: true, remaining: 500, reset: Math.floor(Date.now() / 1000) + 86400 });

      const { checkRateLimit } = await import('@/lib/rate-limiter');
      const result = await checkRateLimit('192.168.1.1');
      
      expect(result.success).toBe(false);
      expect(result.limit).toBe(10);
      expect(result.remaining).toBe(0);
      expect(result.retryAfter).toBeGreaterThanOrEqual(0);
      expect(result.retryAfter).toBeLessThanOrEqual(30);
    });

    it('should reject request when global minute limit is exceeded', async () => {
      const resetTime = Math.floor(Date.now() / 1000) + 45;
      
      mockRatelimit.limit
        .mockResolvedValueOnce({ success: true, remaining: 5, reset: Math.floor(Date.now() / 1000) + 60 })
        .mockResolvedValueOnce({ success: false, remaining: 0, reset: resetTime }) // Global minute exceeded
        .mockResolvedValueOnce({ success: true, remaining: 500, reset: Math.floor(Date.now() / 1000) + 86400 });

      const { checkRateLimit } = await import('@/lib/rate-limiter');
      const result = await checkRateLimit('192.168.1.1');
      
      expect(result.success).toBe(false);
      expect(result.limit).toBe(100);
      expect(result.remaining).toBe(0);
      expect(result.retryAfter).toBeGreaterThanOrEqual(0);
    });

    it('should reject request when global day limit is exceeded', async () => {
      const resetTime = Math.floor(Date.now() / 1000) + 3600;
      
      mockRatelimit.limit
        .mockResolvedValueOnce({ success: true, remaining: 5, reset: Math.floor(Date.now() / 1000) + 60 })
        .mockResolvedValueOnce({ success: true, remaining: 50, reset: Math.floor(Date.now() / 1000) + 60 })
        .mockResolvedValueOnce({ success: false, remaining: 0, reset: resetTime }); // Global day exceeded

      const { checkRateLimit } = await import('@/lib/rate-limiter');
      const result = await checkRateLimit('192.168.1.1');
      
      expect(result.success).toBe(false);
      expect(result.limit).toBe(1000);
      expect(result.remaining).toBe(0);
      expect(result.retryAfter).toBeGreaterThanOrEqual(0);
    });

    it('should handle Redis errors gracefully', async () => {
      mockRatelimit.limit.mockRejectedValueOnce(new Error('Redis connection failed'));

      const { checkRateLimit } = await import('@/lib/rate-limiter');
      const result = await checkRateLimit('192.168.1.1');
      
      // Should fail open (allow request) on error
      expect(result.success).toBe(true);
      expect(result.limit).toBe(Infinity);
    });

    it('should calculate retryAfter correctly', async () => {
      const resetTime = Math.floor(Date.now() / 1000) + 25; // 25 seconds from now
      
      mockRatelimit.limit
        .mockResolvedValueOnce({ success: false, remaining: 0, reset: resetTime })
        .mockResolvedValueOnce({ success: true, remaining: 50, reset: Math.floor(Date.now() / 1000) + 60 })
        .mockResolvedValueOnce({ success: true, remaining: 500, reset: Math.floor(Date.now() / 1000) + 86400 });

      const { checkRateLimit } = await import('@/lib/rate-limiter');
      const result = await checkRateLimit('192.168.1.1');
      
      expect(result.success).toBe(false);
      expect(result.retryAfter).toBeGreaterThanOrEqual(20);
      expect(result.retryAfter).toBeLessThanOrEqual(30);
    });
  });
});


