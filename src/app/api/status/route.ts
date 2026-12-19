import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

import { createSupabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStoreHeaders = {
  'Cache-Control': 'private, no-store, max-age=0',
  Vary: 'Authorization',
};

type LatestServerRow = {
  id: string;
  name: string;
  ip_address: string;
  location: string;
  description: string | null;
  monitoring_enabled: boolean;
  latest_status: 'UP' | 'DOWN' | null;
  latency_ms: number | null;
  packet_loss_pct: number | null;
  error_message: string | null;
  probe_source: string | null;
  latest_checked_at: string | null;
};

function isAuthorized(request: Request): boolean {
  const expectedToken = process.env.SERVERPULSE_API_TOKEN;
  const authorization = request.headers.get('authorization');

  if (!expectedToken || !authorization) return false;

  const [scheme, suppliedToken] = authorization.split(' ', 2);
  if (scheme?.toLowerCase() !== 'bearer' || !suppliedToken) return false;

  const expected = Buffer.from(expectedToken, 'utf8');
  const supplied = Buffer.from(suppliedToken, 'utf8');

  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export async function GET(request: Request) {
  if (!process.env.SERVERPULSE_API_TOKEN) {
    return NextResponse.json(
      { ok: false, error: 'API authentication is not configured' },
      { status: 503, headers: noStoreHeaders },
    );
  }

  if (!isAuthorized(request)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401, headers: noStoreHeaders },
    );
  }

  try {
    const supabase = createSupabaseAdmin();
    const { data, error } = await supabase
      .from('server_status_latest')
      .select(
        'id,name,ip_address,location,description,monitoring_enabled,latest_status,latency_ms,packet_loss_pct,error_message,probe_source,latest_checked_at',
      )
      .order('name', { ascending: true });

    if (error) {
      console.error('[GET /api/status] Supabase query failed:', error.message);
      return NextResponse.json(
        { ok: false, error: 'Unable to load server status' },
        { status: 503, headers: noStoreHeaders },
      );
    }

    const rows = (data ?? []) as LatestServerRow[];
    const servers = rows.map((row) => ({
      id: row.id,
      name: row.name,
      ip_address: row.ip_address,
      location: row.location,
      description: row.description,
      monitoring_enabled: row.monitoring_enabled,
      status: !row.monitoring_enabled
        ? 'DISABLED'
        : row.latest_status === 'UP'
          ? 'ONLINE'
          : row.latest_status === 'DOWN'
            ? 'OFFLINE'
            : 'UNKNOWN',
      latency_ms: row.latency_ms,
      packet_loss_pct: row.packet_loss_pct,
      error_message: row.error_message,
      probe_source: row.probe_source,
      last_checked_at: row.latest_checked_at,
    }));

    const enabledServers = servers.filter((server) => server.monitoring_enabled);
    const onlineCount = enabledServers.filter((server) => server.status === 'ONLINE').length;
    const offlineCount = enabledServers.filter((server) => server.status === 'OFFLINE').length;
    const unknownCount = enabledServers.filter((server) => server.status === 'UNKNOWN').length;

    let overallStatus: 'OPERATIONAL' | 'DEGRADED' | 'MAJOR_OUTAGE' | 'NO_SERVERS';
    if (enabledServers.length === 0) {
      overallStatus = 'NO_SERVERS';
    } else if (onlineCount === enabledServers.length) {
      overallStatus = 'OPERATIONAL';
    } else if (offlineCount === enabledServers.length) {
      overallStatus = 'MAJOR_OUTAGE';
    } else {
      overallStatus = 'DEGRADED';
    }

    return NextResponse.json(
      {
        ok: true,
        generated_at: new Date().toISOString(),
        summary: {
          overall_status: overallStatus,
          total_servers: rows.length,
          monitored_servers: enabledServers.length,
          online: onlineCount,
          offline: offlineCount,
          unknown: unknownCount,
        },
        servers,
      },
      { status: 200, headers: noStoreHeaders },
    );
  } catch (error) {
    console.error(
      '[GET /api/status] Unexpected error:',
      error instanceof Error ? error.message : 'Unknown error',
    );

    return NextResponse.json(
      { ok: false, error: 'Internal server error' },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
