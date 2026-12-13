import type { PlaceCategory, SavedPlace } from '../../features/places/types';

export type SupabaseConfig = {
  url: string;
  anonKey: string;
};

export type AuthSession = {
  accessToken: string;
  userId: string;
  email: string;
};

export type SyncSummary = {
  pushed: number;
  pulled: number;
  deleted: number;
  mergedPlaces: SavedPlace[];
  syncedAt: string;
};

export function getDefaultSupabaseConfig(): SupabaseConfig {
  return {
    url: (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, ''),
    anonKey: (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim(),
  };
}

export function isSupabaseConfigured(config: SupabaseConfig): boolean {
  return Boolean(config.url.startsWith('https://') && config.anonKey.length > 16);
}

export async function signInWithEmail(
  config: SupabaseConfig,
  email: string,
  password: string,
): Promise<AuthSession> {
  if (!isSupabaseConfigured(config)) {
    throw new Error('Add your Supabase Project URL and Anon Key first.');
  }

  const res = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: config.anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = (await res.json()) as {
    access_token?: string;
    user?: { id?: string; email?: string };
    error_description?: string;
    msg?: string;
  };

  if (!res.ok || !data.access_token || !data.user?.id) {
    throw new Error(data.error_description || data.msg || 'Sign-in failed. Check your credentials.');
  }

  return {
    accessToken: data.access_token,
    userId: data.user.id,
    email: data.user.email ?? email.trim(),
  };
}

export async function signUpWithEmail(
  config: SupabaseConfig,
  email: string,
  password: string,
): Promise<AuthSession | { confirmationRequired: true }> {
  if (!isSupabaseConfigured(config)) {
    throw new Error('Add your Supabase Project URL and Anon Key first.');
  }

  const res = await fetch(`${config.url}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      apikey: config.anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = (await res.json()) as {
    access_token?: string;
    user?: { id?: string; email?: string };
    error_description?: string;
    msg?: string;
  };

  if (!res.ok) {
    throw new Error(data.error_description || data.msg || 'Account creation failed.');
  }

  if (!data.access_token || !data.user?.id) {
    return { confirmationRequired: true };
  }

  return {
    accessToken: data.access_token,
    userId: data.user.id,
    email: data.user.email ?? email.trim(),
  };
}

type RemotePlaceRow = {
  id: string;
  user_id: string;
  name: string;
  category: string;
  person: string | null;
  address: string;
  notes: string | null;
  latitude: number;
  longitude: number;
  accuracy_meters: number | null;
  is_favorite: boolean;
  visit_count: number;
  last_visited_at: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * Last-Write-Wins merge between local and remote places, respecting locally deleted tombstones
 * so deleted places never zombie-resurrect from the cloud.
 */
export function mergePlacesLastWriteWins(
  local: SavedPlace[],
  remote: SavedPlace[],
  deletedIds: string[] = [],
): { merged: SavedPlace[]; toPush: SavedPlace[]; pulledCount: number } {
  const tombstoneSet = new Set(deletedIds);
  const localMap = new Map(local.filter((p) => !tombstoneSet.has(p.id)).map((p) => [p.id, p]));
  const remoteMap = new Map(remote.filter((p) => !tombstoneSet.has(p.id)).map((p) => [p.id, p]));
  const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);

  const merged: SavedPlace[] = [];
  const toPush: SavedPlace[] = [];
  let pulledCount = 0;

  for (const id of allIds) {
    const l = localMap.get(id);
    const r = remoteMap.get(id);

    if (l && !r) {
      merged.push(l);
      toPush.push(l);
    } else if (!l && r) {
      merged.push(r);
      pulledCount++;
    } else if (l && r) {
      if (r.updatedAt > l.updatedAt) {
        merged.push({ ...r, photoUri: l.photoUri });
        pulledCount++;
      } else {
        merged.push(l);
        if (l.updatedAt > r.updatedAt) {
          toPush.push(l);
        }
      }
    }
  }

  merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { merged, toPush, pulledCount };
}

export async function syncPlacesWithCloud(
  config: SupabaseConfig,
  session: AuthSession,
  localPlaces: SavedPlace[],
  pendingDeletedPlaceIds: string[] = [],
): Promise<SyncSummary> {
  if (!isSupabaseConfigured(config)) {
    throw new Error('Supabase is not configured.');
  }

  const headers = {
    apikey: config.anonKey,
    Authorization: `Bearer ${session.accessToken}`,
    'Content-Type': 'application/json',
  };

  // 1. Propagate local deletions first so deleted items never resurrect
  let deleted = 0;
  if (pendingDeletedPlaceIds.length > 0) {
    const inClause = pendingDeletedPlaceIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    const delRes = await fetch(
      `${config.url}/rest/v1/saved_places?user_id=eq.${encodeURIComponent(session.userId)}&id=in.(${encodeURIComponent(inClause)})`,
      { method: 'DELETE', headers },
    );
    if (delRes.ok) {
      deleted = pendingDeletedPlaceIds.length;
    }
  }

  // 2. Pull remote rows owned by this user
  const pullRes = await fetch(
    `${config.url}/rest/v1/saved_places?user_id=eq.${encodeURIComponent(session.userId)}&select=*`,
    { headers },
  );

  if (!pullRes.ok) {
    throw new Error(
      `Cloud sync pull failed (HTTP ${pullRes.status}). Make sure supabase/schema.sql is applied.`,
    );
  }

  const remoteRows = (await pullRes.json()) as RemotePlaceRow[];
  const remotePlaces: SavedPlace[] = remoteRows.map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category as PlaceCategory,
    person: row.person ?? undefined,
    address: row.address,
    notes: row.notes ?? undefined,
    latitude: row.latitude,
    longitude: row.longitude,
    accuracyMeters: row.accuracy_meters ?? undefined,
    isFavorite: row.is_favorite,
    visitCount: row.visit_count ?? 0,
    lastVisitedAt: row.last_visited_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncedAt: new Date().toISOString(),
  }));

  // 3. Last-Write-Wins merge respecting tombstones
  const { merged, toPush, pulledCount } = mergePlacesLastWriteWins(
    localPlaces,
    remotePlaces,
    pendingDeletedPlaceIds,
  );
  const syncedAt = new Date().toISOString();

  // 4. Push delta rows to Supabase
  if (toPush.length > 0) {
    const payload: RemotePlaceRow[] = toPush.map((p) => ({
      id: p.id,
      user_id: session.userId,
      name: p.name,
      category: p.category,
      person: p.person ?? null,
      address: p.address,
      notes: p.notes ?? null,
      latitude: p.latitude,
      longitude: p.longitude,
      accuracy_meters: p.accuracyMeters ?? null,
      is_favorite: p.isFavorite,
      visit_count: p.visitCount ?? 0,
      last_visited_at: p.lastVisitedAt ?? null,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
    }));

    const pushRes = await fetch(`${config.url}/rest/v1/saved_places`, {
      method: 'POST',
      headers: {
        ...headers,
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(payload),
    });

    if (!pushRes.ok) {
      throw new Error(`Cloud sync push failed (HTTP ${pushRes.status}).`);
    }
  }

  return {
    pushed: toPush.length,
    pulled: pulledCount,
    deleted,
    mergedPlaces: merged.map((p) => ({ ...p, syncedAt })),
    syncedAt,
  };
}
