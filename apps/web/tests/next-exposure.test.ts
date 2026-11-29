import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Defense-in-depth guards for risky Next.js features. The production tree is
 * currently on patched Next 15.5.29 and `npm audit --omit=dev` is clean.
 * These checks keep Image Optimization, Server Actions, nonce CSP and other
 * opt-in surfaces deliberate if a future change or dependency upgrade brings
 * new advisories or changes the app's exposure profile.
 */

const WEB_SRC = fileURLToPath(new URL('../src', import.meta.url));
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|js|mjs|jsx)$/.test(entry)) out.push(full);
  }
  return out;
}

const SOURCE_FILES = walk(WEB_SRC);

/** Every source file that imports or references a given token. */
function filesContaining(needle: RegExp): string[] {
  return SOURCE_FILES.filter((file) => needle.test(readFileSync(file, 'utf8')));
}

const NEXT_CONFIG = readFileSync(join(WEB_SRC, '..', 'next.config.mjs'), 'utf8');

describe('the Image Optimization API stays switched off', () => {
  // Keep the image optimizer out of the application unless it is intentionally reviewed.
  it('never imports next/image', () => {
    const offenders = filesContaining(/from\s+['"]next\/image['"]/);
    expect(offenders, `unexpected next/image import: ${offenders.join(', ')}`).toEqual([]);
  });

  it('never renders an <Image> component', () => {
    const offenders = filesContaining(/<Image[\s/>]/);
    expect(offenders, `unexpected Image component: ${offenders.join(', ')}`).toEqual([]);
  });

  it('configures no images block, so no remotePatterns exist to abuse', () => {
    // With no image proxy configured, there is no remote image host policy to widen.
    expect(NEXT_CONFIG).not.toMatch(/^\s*images\s*:/m);
    expect(NEXT_CONFIG).not.toContain('remotePatterns');
  });

  it('documents why the middleware matcher mentions _next/image', () => {
    const middleware = readFileSync(join(WEB_SRC, 'middleware.ts'), 'utf8');
    expect(middleware).toContain('_next/image');
    expect(middleware).toMatch(/matcher/);
  });
});

describe('Server Actions stay unused', () => {
  // This app intentionally uses typed API route handlers rather than Server Actions.
  it("has no 'use server' directive anywhere", () => {
    const offenders = filesContaining(/^\s*['"]use server['"]/m);
    expect(offenders, `unexpected Server Action directive: ${offenders.join(', ')}`).toEqual([]);
  });
});

describe('optional Next.js features stay deliberate', () => {
  it('configures no rewrites', () => {
    // Keep URL rewriting an explicit infrastructure decision.
    expect(NEXT_CONFIG).not.toMatch(/^\s*rewrites\s*[:(]/m);
  });

  it('is App Router only, with no Pages Router i18n', () => {
    let pagesDir = false;
    try {
      statSync(join(WEB_SRC, 'pages'));
      pagesDir = true;
    } catch {
      pagesDir = false;
    }
    expect(pagesDir, 'unexpected Pages Router directory alongside App Router').toBe(false);
    expect(NEXT_CONFIG).not.toMatch(/^\s*i18n\s*:/m);
  });

  it('uses no CSP nonces', () => {
    // CSP policies need deliberate nonce/inline-script review; avoid accidental configuration drift.
    const offenders = filesContaining(/Content-Security-Policy/);
    expect(offenders, `unexpected CSP configuration; review nonce and script policy first: ${offenders.join(', ')}`).toEqual([]);
  });

  it('loads no beforeInteractive scripts', () => {
    const offenders = filesContaining(/beforeInteractive|from\s+['"]next\/script['"]/);
    expect(offenders, `unexpected early script: ${offenders.join(', ')}`).toEqual([]);
  });
});

describe('the current dependency assessment is written down', () => {
  const SECURITY = readFileSync(join(REPO_ROOT, 'docs', 'SECURITY.md'), 'utf8');

  it('records the current production dependency audit result', () => {
    const packageJson = JSON.parse(readFileSync(join(REPO_ROOT, 'apps/web/package.json'), 'utf8')) as {
      dependencies: { next: string; zod: string };
    };
    expect(packageJson.dependencies.next).toMatch(/^\^15\./);
    expect(packageJson.dependencies.zod).toMatch(/^\^4\./);
    expect(SECURITY).toMatch(/`npm audit --omit=dev` reports \*\*0 vulnerabilities\*\*/);
    expect(SECURITY).toContain('Next.js **15.5.29**');
  });

  it('distinguishes development-tool findings from production dependencies', () => {
    expect(SECURITY).toContain('Development dependencies');
    expect(SECURITY).toContain('not packages shipped in the production bundle');
  });

  it('points at this guard so the coupling survives', () => {
    expect(SECURITY).toContain('next-exposure.test.ts');
  });
});
