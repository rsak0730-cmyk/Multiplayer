import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSiteUrl } from '@/lib/site-url';

export const runtime = 'nodejs';

/** Supabase auth callback. Exchanges an authorization code for a session. */
export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const { searchParams } = requestUrl;
  const siteUrl = getSiteUrl(requestUrl.origin);
  const code = searchParams.get('code');
  const next = searchParams.get('next') ?? '/dashboard';

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const safeNext = next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
        ? next
        : '/dashboard';
      return NextResponse.redirect(new URL(safeNext, siteUrl));
    }
  }
  return NextResponse.redirect(new URL('/login?error=auth_callback_failed', siteUrl));
}
