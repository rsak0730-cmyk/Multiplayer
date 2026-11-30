import Link from 'next/link';
import {
  Blocks,
  MonitorSmartphone,
  Smartphone,
  ShieldCheck,
  Gauge,
  Globe2,
  ArrowRight,
  Download,
  TerminalSquare,
  DatabaseBackup,
  RefreshCw,
  Cpu,
  ChevronRight,
} from 'lucide-react';

const FEATURES = [
  { icon: MonitorSmartphone, title: 'Your PC runs the world', body: 'A small Windows agent runs Bedrock Dedicated Server on your own machine. Your hardware and world stay yours.' },
  { icon: Smartphone, title: 'Manage it from anywhere', body: 'Start and stop the server, edit settings, inspect logs and manage backups from a phone or browser.' },
  { icon: ShieldCheck, title: 'Private by account', body: 'Your devices and servers belong to your account. Database row-level security enforces that boundary.' },
  { icon: Globe2, title: 'Choose your connection', body: 'Use a direct address, Playit UDP tunnel or a manual endpoint. Reachability is reported only after a protocol check.' },
  { icon: RefreshCw, title: 'Keep versions in hand', body: 'Discover current official Bedrock server builds, keep update history and roll back when needed.' },
  { icon: DatabaseBackup, title: 'Protect your world', body: 'Take manual or scheduled backups with a safe server stop, then restore from the panel.' },
  { icon: TerminalSquare, title: 'A real server console', body: 'Read Bedrock output and send supported game commands. There is no remote shell.' },
  { icon: Gauge, title: 'Know before you start', body: 'Check memory, CPU and storage before launch, with clear warnings for modest hardware.' },
];

const STEPS = [
  ['Create an account', 'Sign in with email and password.'],
  ['Pair your Windows PC', 'Generate a short-lived code and enter it in the agent.'],
  ['Create a Bedrock server', 'Choose your node, world name, game mode and player limit.'],
  ['Invite your friends', 'Start the server and share its verified address and port.'],
];

export default function LandingPage() {
  return (
    <div className="landing-shell">
      <header className="landing-header flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3" aria-label="OG HOST home">
          <span className="brand-mark"><Blocks className="h-5 w-5" /></span>
          <span className="leading-tight">
            <span className="block text-sm font-bold tracking-wide text-white">OG HOST</span>
            <span className="block text-xs text-white/45">Bedrock server control</span>
          </span>
        </Link>
        <nav aria-label="Account" className="flex items-center gap-2">
          <Link href="/login" className="btn-ghost !min-h-10 !px-3.5 !py-2 text-xs sm:text-sm">Sign in</Link>
          <Link href="/signup" className="btn-primary !min-h-10 !px-3.5 !py-2 text-xs sm:text-sm">Get started</Link>
        </nav>
      </header>

      <main>
        <div className="landing-content">
          <section className="landing-hero" aria-labelledby="hero-title">
            <div>
              <p className="landing-kicker">Self-hosted Minecraft Bedrock</p>
              <h1 id="hero-title" className="landing-title">Your world.<br />Your computer.<br />Your rules.</h1>
              <p className="landing-copy">
                Run a Bedrock server on a Windows PC you own. Use OG HOST to manage it from your phone—without renting a game host or giving up control of your world.
              </p>
              <div className="landing-actions">
                <Link href="/signup" className="btn-primary">
                  Create your account <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/login" className="btn-ghost">I already have an account</Link>
                <a
                  href="https://github.com/rsak0730-cmyk/Multiplayer/releases/latest/download/og-host-windows-agent-win-x64.zip"
                  className="btn-ghost"
                  download
                >
                  <Download className="h-4 w-4" /> Download Windows app
                </a>
              </div>
              <p className="mt-4 max-w-lg text-xs leading-relaxed text-white/45">
                Windows 10/11 · x64 · latest stable agent ZIP. Download starts directly; unzip it on the PC you want to host from. You need a Windows PC to host, while the control panel works in a modern browser on phone, tablet or desktop.
              </p>
            </div>

            <div className="console-preview" aria-label="Example Bedrock server console output">
              <div className="console-top">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/[.06] text-[#c6f36a]"><Cpu className="h-[18px] w-[18px]" /></span>
                  <div>
                    <p className="text-sm font-semibold text-white">Bedrock Dedicated Server</p>
                    <p className="text-xs text-white/45">Example console view</p>
                  </div>
                </div>
                <span className="chip border-white/10 bg-white/[.03] text-white/65">Console</span>
              </div>
              <div className="py-2">
                <div className="console-line"><time>00:00:08</time><span>Loading server properties…</span></div>
                <div className="console-line"><time>00:00:09</time><span className="good">Server started.</span></div>
                <div className="console-line"><time>00:00:09</time><span>IPv4 supported, port: 19132</span></div>
                <div className="console-line"><time>00:00:10</time><span className="notice">Waiting for players</span></div>
              </div>
              <div className="flex items-center justify-between border-t border-white/[.08] px-4 py-3 text-xs text-white/50">
                <span>Illustrative output · not a live server</span><span className="flex items-center gap-1.5">Read-only preview <ChevronRight className="h-3.5 w-3.5" /></span>
              </div>
            </div>
          </section>

          <section className="feature-section" aria-labelledby="features-title">
            <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <h2 id="features-title" className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Everything for your server, in one place.</h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">A control panel for the machine and world you already own.</p>
              </div>
              <Link href="/signup" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#c6f36a] hover:text-[#d4fb83]">
                Get started <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="feature-grid">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <article key={title} className="feature-item">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <h3 className="mt-4 text-base font-semibold text-white">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/55">{body}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="steps-band" aria-labelledby="steps-title">
            <p className="text-sm font-semibold text-[#c6f36a]">Getting started</p>
            <h2 id="steps-title" className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">From your PC to a shared world.</h2>
            <ol className="mt-8 grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([title, body], index) => (
                <li key={title} className="border-t border-white/10 pt-4">
                  <span className="font-mono text-xs text-[#c6f36a]">0{index + 1}</span>
                  <h3 className="mt-3 text-sm font-semibold text-white">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-white/55">{body}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </main>

      <footer className="border-t border-white/10 px-5 py-7">
        <p className="mx-auto max-w-6xl text-xs leading-relaxed text-white/40">
          OG HOST is an independent project and is not affiliated with Mojang Studios or Microsoft. Minecraft Bedrock Dedicated Server is downloaded from official sources by your own node.
        </p>
      </footer>
    </div>
  );
}
