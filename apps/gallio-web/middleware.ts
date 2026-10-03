import { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE_HINT = 'gallio.hasSession';

// Metadata/asset routes a browser (or an OS/PWA installer) requests before
// any session exists — must never redirect to /login. icon.svg is also
// listed in the matcher below since Next serves it very early; kept here
// too so this list stays the single source of truth for "what's public".
const PUBLIC_PATHS = ['/icon.svg', '/apple-icon.png', '/manifest.webmanifest'];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    pathname === '/login' ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/brand/') || pathname.startsWith('/promo/') ||
    PUBLIC_PATHS.includes(pathname)
  ) {
    return NextResponse.next();
  }

  const hasSessionHint = request.cookies.get(SESSION_COOKIE_HINT)?.value === '1';
  if (!hasSessionHint) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
