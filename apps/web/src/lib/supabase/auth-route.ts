import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { NextRequest, NextResponse } from 'next/server';

type PendingCookie = { name: string; value: string; options: CookieOptions };

/**
 * Create a Supabase client for auth API routes and explicitly copy auth cookies
 * onto the JSON response. This avoids relying on implicit cookies() response
 * mutation when the browser must receive a newly created session.
 */
export function createAuthRouteClient(request: NextRequest) {
  const pendingCookies: PendingCookie[] = [];
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: PendingCookie[]) {
          pendingCookies.push(...cookiesToSet);
        },
      },
    },
  );

  function applyAuthCookies<T extends NextResponse>(response: T): T {
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    return response;
  }

  return { supabase, applyAuthCookies };
}
