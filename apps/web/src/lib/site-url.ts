/**
 * Canonical site URL used for Supabase Auth callback URLs.
 *
 * Production should set NEXT_PUBLIC_SITE_URL to its free vercel.app deployment.
 * For previews and local browser requests, the current origin is a safe fallback
 * so no deployment hostname is baked into source code.
 */
export function getSiteUrl(fallbackOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return new URL(configured).origin;

  if (fallbackOrigin) return new URL(fallbackOrigin).origin;
  if (typeof window !== 'undefined') return window.location.origin;

  const vercelHost = process.env.VERCEL_URL?.trim();
  if (vercelHost) return new URL(`https://${vercelHost}`).origin;

  throw new Error('NEXT_PUBLIC_SITE_URL is required to build the authentication callback URL.');
}
