import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The app runs Next.js 14.2.35. There is no patched 14.x release, and every
 * available fix is a major bump that also moves React 18 → 19, so the version
 * stays where it is and the cost is documented in `docs/SECURITY.md`.
 *
 * That decision is only defensible because of *how this app is written*. npm
 * audit reports 26 advisories against `next`, and three of them are
 * **unauthenticated remote code execution**:
 *
 *   GHSA-p293-qw3h-jr36  RCE on windows-hosted servers
 *   GHSA-2xp9-vwfh-vxw4  RCE in the Image Optimization API via AVIF files
 *   GHSA-2464-fhr4-w9xw  RCE in the Image Optimization API via SVG files
 *
 * None of the three is reachable here, for reasons that are invisible at the
 * point where someone would break them. Adding an `<Image>` tag looks like a
 * one-line improvement to a page. It would also open an unauthenticated RCE on
 * the deployed site, and nothing in the build, the linter or the type checker
 * would object.
 *
 * So these tests exist to make that trade-off loud. They do not assert that
 * Next 14 is safe — it is not, and SECURITY.md says so. They assert that the
 * specific features which turn "critical advisory" into "reachable critical
 * advisory" are still absent.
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
  // GHSA-2xp9-vwfh-vxw4 and GHSA-2464-fhr4-w9xw are both critical
  // unauthenticated RCE in next/image's optimizer, reached by asking it to
  // optimise a hostile AVIF or SVG. The route only exists if the app uses it.
  it('never imports next/image', () => {
    const offenders = filesContaining(/from\s+['"]next\/image['"]/);
    expect(offenders, `next/image re-opens GHSA-2xp9-vwfh-vxw4 and GHSA-2464-fhr4-w9xw on Next 14: ${offenders.join(', ')}`).toEqual([]);
  });

  it('never renders an <Image> component', () => {
    const offenders = filesContaining(/<Image[\s/>]/);
    expect(offenders, `<Image> re-opens the Image Optimization RCEs: ${offenders.join(', ')}`).toEqual([]);
  });

  it('configures no images block, so no remotePatterns exist to abuse', () => {
    // GHSA-9g9p-9gw9-jx7f needs a permissive images.remotePatterns to be
    // exploitable. Absent an images block entirely, there is nothing to widen.
    expect(NEXT_CONFIG).not.toMatch(/^\s*images\s*:/m);
    expect(NEXT_CONFIG).not.toContain('remotePatterns');
  });

  it('documents why the middleware matcher mentions _next/image', () => {
    // The one legitimate appearance of the string: middleware *excludes* the
    // optimizer path from running. If that line ever disappears the matcher is
    // doing more work, not less, so pin it rather than let it silently change.
    const middleware = readFileSync(join(WEB_SRC, 'middleware.ts'), 'utf8');
    expect(middleware).toContain('_next/image');
    expect(middleware).toMatch(/matcher/);
  });
});

describe('Server Actions stay unused', () => {
  // GHSA-m99w-x7hq-7vfj and GHSA-p3m5-59mp-jv5r are high-severity denial of
  // service in the App Router *specifically through Server Actions*, and
  // GHSA-4c39-4ccg-62r3 is an unbounded Server Action payload on the edge
  // runtime. This app posts to API route handlers instead, which are a
  // different code path.
  it("has no 'use server' directive anywhere", () => {
    const offenders = filesContaining(/^\s*['"]use server['"]/m);
    expect(offenders, `Server Actions re-open GHSA-m99w-x7hq-7vfj and GHSA-p3m5-59mp-jv5r: ${offenders.join(', ')}`).toEqual([]);
  });
});

describe('the other Next 14 advisories stay out of reach', () => {
  it('configures no rewrites', () => {
    // GHSA-ggv3-7p47-pfv8 (HTTP request smuggling in rewrites) and
    // GHSA-p9j2-gv94-2wf4 (SSRF via an attacker-controlled rewrite destination)
    // both require a rewrites block.
    expect(NEXT_CONFIG).not.toMatch(/^\s*rewrites\s*[:(]/m);
  });

  it('is App Router only, with no Pages Router i18n', () => {
    // GHSA-36qx-fr4f-26g5 is a high-severity middleware bypass in *Pages
    // Router* apps using i18n. There is no pages directory to bypass through.
    let pagesDir = false;
    try {
      statSync(join(WEB_SRC, 'pages'));
      pagesDir = true;
    } catch {
      pagesDir = false;
    }
    expect(pagesDir, 'a src/pages directory re-opens GHSA-36qx-fr4f-26g5 if i18n is added').toBe(false);
    expect(NEXT_CONFIG).not.toMatch(/^\s*i18n\s*:/m);
  });

  it('uses no CSP nonces, so the nonce XSS advisory has nothing to attack', () => {
    // GHSA-ffhc-5mcf-pf4q is XSS in App Router apps *using CSP nonces*. No CSP
    // is configured at all — which is its own gap, recorded in SECURITY.md as a
    // "should do". The point of this assertion is the coupling: adding a
    // nonce-based CSP before upgrading Next would open this advisory, so the
    // two changes have to be sequenced deliberately rather than independently.
    const offenders = filesContaining(/Content-Security-Policy/);
    expect(offenders, `a nonce CSP on Next 14 re-opens GHSA-ffhc-5mcf-pf4q: ${offenders.join(', ')}`).toEqual([]);
  });

  it('loads no beforeInteractive scripts', () => {
    // GHSA-gx5p-jg67-6x7h is XSS in beforeInteractive scripts given untrusted
    // input. next/script is not used at all.
    const offenders = filesContaining(/beforeInteractive|from\s+['"]next\/script['"]/);
    expect(offenders, `beforeInteractive scripts re-open GHSA-gx5p-jg67-6x7h: ${offenders.join(', ')}`).toEqual([]);
  });
});

describe('the assessment itself is written down', () => {
  const SECURITY = readFileSync(join(REPO_ROOT, 'docs', 'SECURITY.md'), 'utf8');

  it('names the three critical RCE advisories rather than hiding them', () => {
    // A reader of SECURITY.md must be able to see that critical RCEs exist
    // against this version, even though they are unreachable. Omitting them
    // would make the "we are not upgrading" decision look better than it is.
    for (const id of ['GHSA-p293-qw3h-jr36', 'GHSA-2xp9-vwfh-vxw4', 'GHSA-2464-fhr4-w9xw']) {
      expect(SECURITY, `SECURITY.md no longer names ${id}`).toContain(id);
    }
  });

  it('states the residual risk that IS reachable, not only what is ruled out', () => {
    // Ruling out the RCEs is not the same as being safe. The denial-of-service
    // and cache-confusion advisories do apply to an App Router app on 14.2.x,
    // and the document has to say so or the reachability table reads as
    // reassurance it has not earned.
    expect(SECURITY).toMatch(/no reachable remote code execution/i);
    expect(SECURITY).toMatch(/denial[- ]of[- ]service/i);
  });

  it('points at this guard so the coupling survives', () => {
    expect(SECURITY).toContain('next-exposure.test.ts');
  });
});
