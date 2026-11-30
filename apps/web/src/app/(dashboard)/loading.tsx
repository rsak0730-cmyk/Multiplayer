import { RefreshCw } from 'lucide-react';

export default function DashboardLoading() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-sm text-white/65">
        <RefreshCw className="h-4 w-4 animate-spin text-[#c6f36a]" />
        Loading your control panel…
      </div>
      <span className="sr-only">Your servers and devices are loading.</span>
      <div className="skeleton h-20 w-full" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="skeleton h-28" />)}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="skeleton h-72 lg:col-span-2" />
        <div className="skeleton h-72" />
      </div>
    </div>
  );
}
