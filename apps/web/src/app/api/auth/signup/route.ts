import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, rateLimitResponse, rateLimitRetryAfterSeconds } from '@/lib/rate-limit';
import { withAuthTimeout } from '@/lib/auth-request';
import { getSiteUrl } from '@/lib/site-url';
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
    typeof (body as Record<string, unknown>).password !== 'string' ||
    ((body as Record<string, unknown>).displayName !== undefined && typeof (body as Record<string, unknown>).displayName !== 'string')
  ) {
    return NextResponse.json({ error: 'Enter a valid email and password.' }, { status: 400 });
  }

  const { email, password } = body as { email: string; password: string; displayName?: string };
  const normalizedEmail = email.trim().toLowerCase();
  const displayName = (body as { displayName?: string }).displayName?.trim().slice(0, 40);
  if (!normalizedEmail || password.length < 8 || password.length > 1024) {
    return NextResponse.json({ error: 'Enter a valid email and a password with at least 8 characters.' }, { status: 400 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const limitKey = `auth:signup:${ip}:${normalizedEmail}`;
  if (!checkRateLimit(limitKey, { windowMs: 60_000, maxRequests: 5 })) {
    return rateLimitResponse('Too many account creation attempts. Please wait a minute and try again.', rateLimitRetryAfterSeconds(limitKey));
  }

  try {
    const { supabase, applyAuthCookies } = createAuthRouteClient(request);
    const { data, error } = await withAuthTimeout(
      supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: { display_name: displayName || normalizedEmail.split('@')[0] },
          emailRedirectTo: `${getSiteUrl(request.nextUrl.origin)}/auth/callback`,
        },
      }),
    );
    if (error) return applyAuthCookies(NextResponse.json({ error: error.message }, { status: 400 }));
    if (!data.session) {
      return applyAuthCookies(NextResponse.json(
        { error: 'Account created, but Supabase did not start a session. Please try signing in.' },
        { status: 409 },
      ));
    }
    return applyAuthCookies(NextResponse.json({ ok: true }));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The authentication service could not be reached.';
    const timedOut = message.includes('timed out');
    return NextResponse.json(
      { error: timedOut ? 'Account creation timed out while contacting Supabase. Please try again.' : 'Account creation could not reach the authentication service. Please try again.' },
      { status: timedOut ? 504 : 503 },
    );
  }
}
