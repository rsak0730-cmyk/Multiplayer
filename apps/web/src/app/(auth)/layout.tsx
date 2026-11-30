import Link from 'next/link';
import { Blocks, ShieldCheck } from 'lucide-react';
import { VoxelLandscape } from '@/components/ui/VoxelLandscape';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b border-white/10 px-5 py-4 sm:px-8">
        <Link href="/" className="flex items-center gap-3">
          <span className="brand-mark"><Blocks className="h-5 w-5" /></span>
          <span className="leading-tight">
            <span className="block text-sm font-bold tracking-wide text-white">OG HOST</span>
            <span className="block text-xs text-white/45">Bedrock server control</span>
          </span>
        </Link>
        <Link href="/" className="text-sm text-white/55 transition-colors hover:text-white">Back to home</Link>
      </header>
      <main className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(420px,.8fr)]">
        <section className="relative isolate hidden overflow-hidden border-r border-white/10 px-10 py-12 lg:flex lg:min-h-[calc(100vh-73px)] lg:flex-col lg:justify-between xl:px-16 xl:py-16" aria-label="About OG HOST">
          <VoxelLandscape className="auth-scene" />
          <div className="auth-pitch max-w-xl">
            <p className="text-sm font-medium text-[#c6f36a]">Your world stays yours.</p>
            <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-[-.04em] text-white xl:text-5xl">A calmer way to run your Bedrock server.</h1>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-white/55">Pair the Windows PC you own, then manage your world from any browser. No rented game machine, no remote shell.</p>
          </div>
          <div className="flex max-w-lg items-start gap-3 border-t border-white/10 pt-5 text-sm leading-relaxed text-white/50">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#c6f36a]" aria-hidden="true" />
            Your devices and server data are isolated to your account.
          </div>
        </section>
        <div className="auth-panel flex items-start justify-center px-5 py-10 sm:items-center sm:px-8 lg:px-12">
          <div className="auth-wrap w-full">{children}</div>
        </div>
      </main>
    </div>
  );
}
