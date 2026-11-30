'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { LogIn, Loader2, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { withAuthTimeout } from '@/lib/auth-request';

function LoginForm() {
  const params = useSearchParams();
  const requestedNext = params.get('next');
  const next = requestedNext?.startsWith('/') && !requestedNext.startsWith('//')
    ? requestedNext
    : '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(
    params.get('error') === 'auth_callback_failed'
      ? 'Sign-in could not be completed. Please sign in with your email and password.'
      : null,
  );

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrorText(null);
    try {
      const response = await withAuthTimeout(
        fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({ email, password }),
        }),
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrorText(typeof result.error === 'string' ? result.error : 'Sign-in failed. Please check your details and try again.');
        return;
      }
      window.location.replace(next);
    } catch (error) {
      setErrorText(
        error instanceof Error
          ? error.message
          : 'Sign-in could not reach the authentication service. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass auth-card fade-in p-6 sm:p-7">
      <h1 className="text-xl font-bold text-white">Welcome back</h1>
      <p className="mt-1 text-xs leading-relaxed text-white/45">
        Sign in to manage your nodes and Minecraft Bedrock servers.
      </p>

      <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            className="input"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              className="input pr-12"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="absolute inset-y-0 right-0 inline-flex min-w-11 items-center justify-center rounded-r-lg text-white/55 transition-colors hover:text-white focus-visible:z-10"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              aria-controls="password"
              onClick={() => setShowPassword((visible) => !visible)}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {errorText ? (
          <div className="flex items-start gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorText}</span>
          </div>
        ) : null}
        <p className="text-center text-xs text-white/40">Password reset is unavailable while email delivery is disabled.</p>

        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <p className="mt-5 text-center text-xs text-white/45">
        No account yet?{' '}
        <Link href="/signup" className="font-medium text-violet-300 hover:text-violet-200">
          Create one free
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="skeleton h-96 w-full" />}>
      <LoginForm />
    </Suspense>
  );
}
