/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // @oghost/shared ships raw TypeScript ("main": "./src/index.ts") rather than a
  // compiled dist. It builds today because npm workspaces symlink it, and webpack
  // resolves that symlink to a real path outside node_modules, which the compiler
  // then picks up. That is an accident of how the dependency happens to be
  // installed: a platform that copies instead of symlinking, or hoists
  // differently, would resolve it inside node_modules and skip compilation.
  // Naming it here makes the requirement explicit instead of incidental.
  transpilePackages: ['@oghost/shared'],
  experimental: {
    serverComponentsExternalPackages: [],
  },
};

export default nextConfig;
