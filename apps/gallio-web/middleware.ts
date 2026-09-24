import { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE_HINT = 'gallio.hasSession';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === '/login' || pathname.startsWith('/_next') || pathname.startsWith('/api')) {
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
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
