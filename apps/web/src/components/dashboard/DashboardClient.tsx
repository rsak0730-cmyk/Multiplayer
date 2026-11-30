'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Plus, RefreshCw, Blocks, Info, CircleAlert } from 'lucide-react';
import { StatGrid, VersionWarning } from '@/components/dashboard/StatGrid';
import { NodeHealthCard } from '@/components/dashboard/NodeHealthCard';
import { ActivityFeed } from '@/components/dashboard/ActivityFeed';
import { ServerActivityList } from '@/components/dashboard/ServerActivityList';
import { Badge } from '@/components/ui/Badge';
import { VoxelLandscape } from '@/components/ui/VoxelLandscape';

export function DashboardClient({
  email,
  totals,
  nodes,
  servers,
  events,
  latestVersion,
  versionDiscoveryFailed,
}: {
  email: string;
  totals: {
    servers: number;
    nodes: number;
    nodes_online: number;
    servers_running: number;
    online_players: number;
    online_players_verified_networking: number;
  };
  nodes: Array<Record<string, never>>;
  servers: Array<Record<string, never>>;
  events: Array<Record<string, never>>;
  latestVersion: { version: string; channel: string; discoveredAt: string } | null;
  versionDiscoveryFailed: boolean;
}) {
  // Keep overview data fresh without allowing slow requests to pile up and make
  // the page feel laggy. Refresh is also available on demand, with visible feedback.
  const [live, setLive] = useState<{
    totals: typeof totals;
    nodes: typeof nodes;
    servers: typeof servers;
    events: typeof events;
    latest_bds_version: typeof latestVersion;
    version_discovery_failed: boolean;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const inFlight = useRef(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    setRefreshError(false);
    try {
      const res = await fetch('/api/dashboard', {
        cache: 'no-store',
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) throw new Error('Dashboard refresh failed');
      const json = await res.json();
      if (alive.current) {
        setLive(json);
        setLastUpdated(new Date());
      }
    } catch {
      if (alive.current) setRefreshError(true);
    } finally {
      inFlight.current = false;
      if (alive.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 30_000);
    return () => {
      alive.current = false;
      clearInterval(id);
    };
  }, [refresh]);

  const t = live?.totals ?? totals;
  const n = (live?.nodes ?? nodes) as Array<Record<string, string | number | null>>;
  const s = (live?.servers ?? servers) as Array<Record<string, string | number | boolean | null>>;
  const e = (live?.events ?? events) as Array<Record<string, string | null>>;
  const latest = live ? live.latest_bds_version : latestVersion;
  const discoveryFailed = live ? live.version_discovery_failed : versionDiscoveryFailed;

  const nodesById: Record<string, { name: string; computed_status: string }> = {};
  for (const node of n) {
    nodesById[String(node.id)] = {
      name: String(node.name ?? 'Node'),
      computed_status: String(node.computed_status ?? 'unknown'),
    };
  }

  const hasNodes = n.length > 0;

  return (
    <div className="fade-in flex flex-col gap-5">
      <header className="dashboard-hero">
        <VoxelLandscape className="dashboard-hero-scene" />
        <div className="dashboard-hero-content flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#c6f36a]/75">Your worlds · your hardware</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">Welcome back</h1>
            <p className="mt-1 text-xs text-white/55">{email}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          {latest ? (
            <Badge tone="cyan">
              <RefreshCw className="h-3 w-3" /> Latest BDS {latest.version}
            </Badge>
          ) : (
            <Badge tone="amber">
              <Info className="h-3 w-3" /> Version unavailable
            </Badge>
          )}
          <button type="button" onClick={() => void refresh()} disabled={refreshing} className="btn-ghost !min-h-10 !px-3.5 !py-2 text-xs sm:text-sm" aria-label="Refresh overview">
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
            <Link href="/servers/new" className="btn-primary !min-h-10 !px-3.5 !py-2 text-xs sm:text-sm">
              <Plus className="h-4 w-4" /> New server
            </Link>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs" aria-live="polite">
        <p className="text-white/45">
          {refreshing
            ? 'Updating your overview…'
            : lastUpdated
              ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
              : 'Showing your latest saved overview'}
        </p>
        {refreshError ? (
          <p className="flex items-center gap-1.5 text-amber-200/90">
            <CircleAlert className="h-3.5 w-3.5" /> Could not refresh. Showing the last available data; try again.
          </p>
        ) : null}
      </div>

      {!hasNodes ? (
        <div className="glass flex flex-col items-start gap-3 border-violet-400/25 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-violet-400/30 bg-violet-500/12 text-violet-200">
              <Blocks className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white/90">Connect your Windows computer</p>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-white/45">
                OG HOST cannot host anything until a node is paired. Generate a pairing code, run the
                agent on your Windows laptop, and it will register itself here automatically.
              </p>
            </div>
          </div>
          <Link href="/devices" className="btn-cyan w-full shrink-0 sm:w-auto">
            Pair a device
          </Link>
        </div>
      ) : null}

      <VersionWarning failed={discoveryFailed} />

      <StatGrid totals={t} />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="flex flex-col gap-5 lg:col-span-2">
          <NodeHealthCard nodes={n as never} />
          <ServerActivityList
            servers={s as never}
            nodesById={nodesById}
            latestVersion={latest}
          />
        </div>
        <ActivityFeed events={e as never} />
      </div>

      <p className="text-center text-[11px] leading-relaxed text-white/30">
        Every number above comes from your own nodes. Offline devices show their last reported
        values, and nothing is marked reachable until a real Bedrock protocol check succeeds.
      </p>
    </div>
  );
}
