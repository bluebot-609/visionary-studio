# Rate Limiting Tests

This directory contains comprehensive tests for the rate limiting functionality.

## Test Files

- **`rate-limiter.test.ts`**: Unit tests for the rate limiter utility functions
  - Tests IP extraction from various headers
  - Tests rate limit checking logic
  - Tests error handling

- **`middleware-rate-limit.test.ts`**: Tests for middleware integration
  - Tests rate limiting on API routes
  - Tests 429 responses when limits are exceeded
  - Tests rate limit headers in responses
  - Verifies non-API routes are not rate limited

- **`integration-rate-limit.test.ts`**: Integration tests (requires Redis)
  - Tests actual rate limiting behavior with Redis
  - Tests per-IP and global limits
  - Requires `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` environment variables

## Running Tests

### Run all tests:
```bash
npm test
```

### Run tests in watch mode:
```bash
npm run test:watch
```

### Run specific test file:
```bash
npm test rate-limiter
npm test middleware-rate-limit
npm test integration-rate-limit
```

## Environment Setup for Integration Tests

To run integration tests, create a `.env.test` file with:

```env
UPSTASH_REDIS_REST_URL=https://your-redis-instance.upstash.io
UPSTASH_REDIS_REST_TOKEN=your_upstash_redis_token
```

Integration tests will be automatically skipped if Redis is not configured.

## Test Coverage

The tests verify:
- ✅ Per-IP rate limiting (10 req/min)
- ✅ Global rate limiting (100 req/min, 1000 req/day)
- ✅ Proper 429 responses with headers
- ✅ IP extraction from various headers
- ✅ Error handling and graceful degradation
- ✅ Middleware integration



