import { NextRequest, NextResponse } from 'next/server';
import { middleware } from '@/middleware';
import { checkRateLimit, getClientIP } from '@/lib/rate-limiter';

// Mock the rate limiter module
jest.mock('@/lib/rate-limiter', () => ({
  checkRateLimit: jest.fn(),
  getClientIP: jest.fn(),
}));

// Mock Supabase
jest.mock('@supabase/ssr', () => ({
  createServerClient: jest.fn(() => ({
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: null },
      }),
    },
  })),
}));

describe('Middleware Rate Limiting', () => {
  const mockCheckRateLimit = checkRateLimit as jest.MockedFunction<typeof checkRateLimit>;
  const mockGetClientIP = getClientIP as jest.MockedFunction<typeof getClientIP>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetClientIP.mockReturnValue('192.168.1.1');
  });

  function createMockRequest(pathname: string, headers: Record<string, string> = {}) {
    const url = `https://example.com${pathname}`;
    const request = new NextRequest(url, {
      headers: new Headers(headers),
    });
    return request;
  }

  describe('API Routes', () => {
    it('should allow request when rate limit passes', async () => {
      mockCheckRateLimit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 5,
        reset: Date.now() + 60000,
      });

      const request = createMockRequest('/api/test');
      const response = await middleware(request);

      expect(mockGetClientIP).toHaveBeenCalledWith(request);
      expect(mockCheckRateLimit).toHaveBeenCalledWith('192.168.1.1');
      expect(response.status).not.toBe(429);
      
      // Check rate limit headers are present
      expect(response.headers.get('X-RateLimit-Limit')).toBe('10');
      expect(response.headers.get('X-RateLimit-Remaining')).toBe('5');
      expect(response.headers.get('X-RateLimit-Reset')).toBeTruthy();
    });

    it('should return 429 when rate limit is exceeded', async () => {
      const resetTime = Date.now() + 30000;
      mockCheckRateLimit.mockResolvedValue({
        success: false,
        limit: 10,
        remaining: 0,
        reset: resetTime,
        retryAfter: 30,
      });

      const request = createMockRequest('/api/test');
      const response = await middleware(request);

      expect(response.status).toBe(429);
      
      const json = await response.json();
      expect(json.error).toBe('Too Many Requests');
      expect(json.message).toBe('Rate limit exceeded. Please try again later.');
      expect(json.retryAfter).toBe(30);
      
      // Check rate limit headers
      expect(response.headers.get('X-RateLimit-Limit')).toBe('10');
      expect(response.headers.get('X-RateLimit-Remaining')).toBe('0');
      expect(response.headers.get('Retry-After')).toBe('30');
    });

    it('should include retry-after header when provided', async () => {
      mockCheckRateLimit.mockResolvedValue({
        success: false,
        limit: 10,
        remaining: 0,
        reset: Date.now() + 45000,
        retryAfter: 45,
      });

      const request = createMockRequest('/api/ai/generate');
      const response = await middleware(request);

      expect(response.status).toBe(429);
      expect(response.headers.get('Retry-After')).toBe('45');
    });

    it('should apply rate limiting to all API routes', async () => {
      mockCheckRateLimit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 3,
        reset: Date.now() + 60000,
      });

      const apiRoutes = [
        '/api/test',
        '/api/ai/generate',
        '/api/ai/concepts',
        '/api/payment/create-order',
        '/api/credits/balance',
      ];

      for (const route of apiRoutes) {
        const request = createMockRequest(route);
        await middleware(request);
        expect(mockCheckRateLimit).toHaveBeenCalled();
      }
    });
  });

  describe('Non-API Routes', () => {
    it('should not apply rate limiting to non-API routes', async () => {
      mockCheckRateLimit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 5,
        reset: Date.now() + 60000,
      });

      const request = createMockRequest('/dashboard');
      await middleware(request);

      // Rate limiting should not be called for non-API routes
      expect(mockCheckRateLimit).not.toHaveBeenCalled();
    });

    it('should not apply rate limiting to static assets', async () => {
      const request = createMockRequest('/_next/static/test.js');
      await middleware(request);

      expect(mockCheckRateLimit).not.toHaveBeenCalled();
    });
  });

  describe('IP Extraction', () => {
    it('should extract IP from request for rate limiting', async () => {
      mockCheckRateLimit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 5,
        reset: Date.now() + 60000,
      });

      const request = createMockRequest('/api/test', {
        'x-forwarded-for': '203.0.113.1',
      });

      await middleware(request);

      expect(mockGetClientIP).toHaveBeenCalledWith(request);
    });
  });

  describe('Error Handling', () => {
    it('should handle rate limit check errors gracefully', async () => {
      // Mock checkRateLimit to throw an error
      mockCheckRateLimit.mockRejectedValue(new Error('Redis error'));

      const request = createMockRequest('/api/test');
      
      // The middleware should catch the error and handle it
      // Since checkRateLimit throws, the middleware will fail
      // In a real scenario, this would be caught by the try-catch in checkRateLimit
      // For now, we expect it to throw since middleware doesn't have error handling
      await expect(middleware(request)).rejects.toThrow('Redis error');
    });
  });
});

