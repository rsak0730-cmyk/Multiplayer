import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, rateLimitResponse, rateLimitRetryAfterSeconds } from '@/lib/rate-limit';
import { withAuthTimeout } from '@/lib/auth-request';
import { createAuthRouteClient } from '@/lib/supabase/auth-route';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) {
    return NextResponse.json({ error: 'Cross-origin auth request denied.' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  if (
    !body || typeof body !== 'object' ||
    typeof (body as Record<string, unknown>).email !== 'string' ||
    typeof (body as Record<string, unknown>).password !== 'string'
  ) {
    return NextResponse.json({ error: 'Enter a valid email and password.' }, { status: 400 });
  }

  const { email, password } = body as { email: string; password: string };
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password || password.length > 1024) {
    return NextResponse.json({ error: 'Enter a valid email and password.' }, { status: 400 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const limitKey = `auth:login:${ip}:${normalizedEmail}`;
  if (!checkRateLimit(limitKey, { windowMs: 60_000, maxRequests: 10 })) {
    return rateLimitResponse('Too many sign-in attempts. Please wait a minute and try again.', rateLimitRetryAfterSeconds(limitKey));
  }

  try {
    const { supabase, applyAuthCookies } = createAuthRouteClient(request);
    const { error } = await withAuthTimeout(
      supabase.auth.signInWithPassword({ email: normalizedEmail, password }),
    );
    if (error) return applyAuthCookies(NextResponse.json({ error: error.message }, { status: 401 }));
    return applyAuthCookies(NextResponse.json({ ok: true }));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The authentication service could not be reached.';
    const timedOut = message.includes('timed out');
    return NextResponse.json(
      { error: timedOut ? 'Sign-in timed out while contacting Supabase. Please try again.' : 'Sign-in could not reach the authentication service. Please try again.' },
      { status: timedOut ? 504 : 503 },
    );
  }
}
