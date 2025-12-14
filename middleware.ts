import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { checkRateLimit, getClientIP } from '@/lib/rate-limiter';

// Define protected routes that require authentication
const protectedRoutes = ['/dashboard'];

// Define public routes that should redirect to dashboard if authenticated
const publicRoutes = ['/'];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtectedRoute = protectedRoutes.some(route => pathname.startsWith(route));
  const isPublicRoute = publicRoutes.includes(pathname);
  const isApiRoute = pathname.startsWith('/api');

  // Apply rate limiting to all API routes
  let rateLimitResult: Awaited<ReturnType<typeof checkRateLimit>> | null = null;
  if (isApiRoute) {
    const clientIP = getClientIP(request);
    rateLimitResult = await checkRateLimit(clientIP);

    // If rate limit exceeded, return 429 Too Many Requests
    if (!rateLimitResult.success) {
      const headers = new Headers();
      headers.set('X-RateLimit-Limit', rateLimitResult.limit.toString());
      headers.set('X-RateLimit-Remaining', rateLimitResult.remaining.toString());
      headers.set('X-RateLimit-Reset', Math.floor(rateLimitResult.reset / 1000).toString());
      
      if (rateLimitResult.retryAfter !== undefined) {
        headers.set('Retry-After', rateLimitResult.retryAfter.toString());
      }

      // Log rate limit violation for monitoring
      console.warn(`Rate limit exceeded for IP: ${clientIP}, Path: ${pathname}`);

      return NextResponse.json(
        {
          error: 'Too Many Requests',
          message: 'Rate limit exceeded. Please try again later.',
          retryAfter: rateLimitResult.retryAfter,
        },
        {
          status: 429,
          headers,
        }
      );
    }
  }

  // Create a response object to modify cookies
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // Add rate limit headers to API responses
  if (isApiRoute && rateLimitResult) {
    response.headers.set('X-RateLimit-Limit', rateLimitResult.limit.toString());
    response.headers.set('X-RateLimit-Remaining', rateLimitResult.remaining.toString());
    response.headers.set('X-RateLimit-Reset', Math.floor(rateLimitResult.reset / 1000).toString());
  }

  // Create Supabase client
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            request.cookies.set(name, value);
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  // Get session
  const {
    data: { session },
  } = await supabase.auth.getSession();

  // Check if this is a navigation request (has referer from same origin)
  // This allows client-side redirects to work even if cookie isn't set yet
  const referer = request.headers.get('referer');
  const isNavigation = referer && new URL(referer).origin === new URL(request.url).origin;

  // Redirect unauthenticated users away from protected routes
  // But allow navigation requests (client-side redirects) to pass through
  // The client-side auth check will handle the redirect if needed
  if (isProtectedRoute && !session && !isNavigation) {
    const loginUrl = new URL('/', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Redirect authenticated users away from public routes (optional)
  // Uncomment if you want to redirect logged-in users from landing to dashboard
  // if (isPublicRoute && session) {
  //   return NextResponse.redirect(new URL('/dashboard', request.url));
  // }

  return response;
}

// Configure which routes middleware should run on
export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * 
     * Note: API routes are now included for rate limiting
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
