'use client';

export const TRAINING_MODE_KEY = 'pcs_training_mode_active';
export const TRAINING_ROLE_KEY = 'pcs_training_role';
export const TRAINING_BRANCH_KEY = 'pcs_training_branch_id';
export const TRAINING_SANDBOX_DATA_KEY = 'pcs_training_sandbox_data_v1';

export const DEEGAYU_TENANT_ID = '0fef1423-5d89-4147-8af8-17c7e641c88a';

export const OPERATING_BRANCH_MAP: Record<string, string> = {
  '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54': 'Alawwa',
  'fa68e4a0-a515-44c8-a082-5b5590366658': 'Dambadeniya',
  '197693d6-4247-48df-b614-6fcde9e34f7d': 'Giriulla',
};

const ALL_OPERATING_BRANCH_IDS = Object.keys(OPERATING_BRANCH_MAP);

export const TRAINING_ADMIN_USER_ID = '00000000-0000-4000-8000-000000000001';
export const TRAINING_CASHIER_USER_ID = '00000000-0000-4000-8000-000000000002';

export interface TrainingSandboxStore {
  tables: Record<string, Record<string, any>[]>;
  updates: Record<string, Record<string, Record<string, any>>>;
  deletedIds: Record<string, string[]>;
  stockOverrides: Record<string, number>;
  invoiceCounter: number;
}

function createEmptyStore(): TrainingSandboxStore {
  return {
    tables: {},
    updates: {},
    deletedIds: {},
    stockOverrides: {},
    invoiceCounter: 1001,
  };
}

export function isTrainingModeActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(TRAINING_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function getTrainingRole(): 'OWNER' | 'CASHIER' | null {
  if (typeof window === 'undefined') return null;
  try {
    const r = localStorage.getItem(TRAINING_ROLE_KEY);
    return r === 'OWNER' || r === 'CASHIER' ? r : null;
  } catch {
    return null;
  }
}

export function resetTrainingSandboxData(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TRAINING_SANDBOX_DATA_KEY);
  } catch {}
}

export function startTrainingSession(
  role: 'OWNER' | 'CASHIER',
  branchId: string = 'fa68e4a0-a515-44c8-a082-5b5590366658'
): void {
  if (typeof window === 'undefined') return;

  const validBranchId = OPERATING_BRANCH_MAP[branchId]
    ? branchId
    : 'fa68e4a0-a515-44c8-a082-5b5590366658';
  const branchName = OPERATING_BRANCH_MAP[validBranchId] || 'Dambadeniya';

  const isOwner = role === 'OWNER';
  const userId = isOwner ? TRAINING_ADMIN_USER_ID : TRAINING_CASHIER_USER_ID;
  const fullName = isOwner ? 'Training Admin (Owner)' : 'Training Cashier';
  const email = isOwner ? 'admin.demo@deegayu.lk' : 'cashier.demo@deegayu.lk';
  const userRole = isOwner ? 'OWNER' : 'STAFF';
  const assignedBranchIds = isOwner ? ALL_OPERATING_BRANCH_IDS : [validBranchId];
  const grnBranchIds = isOwner ? ALL_OPERATING_BRANCH_IDS : [validBranchId];

  localStorage.setItem(TRAINING_MODE_KEY, 'true');
  localStorage.setItem(TRAINING_ROLE_KEY, role);
  localStorage.setItem(TRAINING_BRANCH_KEY, validBranchId);

  if (!localStorage.getItem(TRAINING_SANDBOX_DATA_KEY)) {
    localStorage.setItem(TRAINING_SANDBOX_DATA_KEY, JSON.stringify(createEmptyStore()));
  }

  const sessionObj = {
    id: userId,
    name: fullName,
    email,
    role: userRole,
    tenantId: DEEGAYU_TENANT_ID,
    tenantSlug: 'deegayu',
    branchId: validBranchId,
    activeBranchId: validBranchId,
    activeBranchName: branchName,
    isBranchLocked: !isOwner,
    assignedBranchIds,
    grnBranchIds,
    authenticated: true,
    isTrainingMode: true,
  };

  const tenantObj = {
    id: DEEGAYU_TENANT_ID,
    name: 'Deegayu Weda Madhura',
    slug: 'deegayu',
    currency: 'LKR',
    role: userRole,
  };

  const token = `training_session_${Date.now()}`;
  localStorage.setItem('pixelcraft_pos_session', JSON.stringify(sessionObj));
  localStorage.setItem('pixelcraft_access_token', token);
  localStorage.setItem('pixelcraft_refresh_token', `training_refresh_${Date.now()}`);
  localStorage.setItem(
    'pixelcraft_user',
    JSON.stringify({
      id: userId,
      email,
      fullName,
      role: userRole,
      assignedBranchIds,
      grnBranchIds,
      isActive: true,
      isTrainingMode: true,
    })
  );
  localStorage.setItem('pixelcraft_tenant', JSON.stringify(tenantObj));
  localStorage.setItem('pixelcraft_tenant_id', DEEGAYU_TENANT_ID);
  localStorage.setItem('pixelcraft_selected_branch', validBranchId);
  localStorage.setItem('pixelcraft_active_branch_id', validBranchId);
  localStorage.setItem('pixelcraft_active_branch_name', branchName);
  localStorage.setItem(
    'pixelcraft_permissions',
    JSON.stringify(isOwner ? ['*'] : ['pos:*', 'cashier:*', 'grn:*'])
  );
  localStorage.setItem(
    'pixelcraft_active_cashier',
    JSON.stringify({
      id: userId,
      fullName,
      email,
      role: userRole,
      assignedBranchIds,
      grnBranchIds,
    })
  );
  localStorage.removeItem('pixelcraft_approved_cross_branch_id');

  if (typeof document !== 'undefined') {
    document.cookie = `pixelcraft_pos_session=${encodeURIComponent(
      JSON.stringify(sessionObj)
    )}; path=/; max-age=86400; SameSite=Lax`;
    document.cookie = `pixelcraft_access_token=${token}; path=/; max-age=86400; SameSite=Lax`;
  }
}

export function exitTrainingSession(): void {
  if (typeof window === 'undefined') return;

  const keysToRemove = [
    TRAINING_MODE_KEY,
    TRAINING_ROLE_KEY,
    TRAINING_BRANCH_KEY,
    TRAINING_SANDBOX_DATA_KEY,
    'pixelcraft_pos_session',
    'pixelcraft_access_token',
    'pixelcraft_refresh_token',
    'pixelcraft_user',
    'pixelcraft_tenant',
    'pixelcraft_tenant_id',
    'pixelcraft_selected_branch',
    'pixelcraft_active_branch_id',
    'pixelcraft_active_branch_name',
    'pixelcraft_permissions',
    'pixelcraft_active_cashier',
    'pixelcraft_approved_cross_branch_id',
  ];

  keysToRemove.forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {}
  });

  if (typeof document !== 'undefined') {
    document.cookie = 'pixelcraft_pos_session=; path=/; max-age=0; SameSite=Lax';
    document.cookie = 'pixelcraft_access_token=; path=/; max-age=0; SameSite=Lax';
  }
}

function loadStore(): TrainingSandboxStore {
  if (typeof window === 'undefined') return createEmptyStore();
  try {
    const raw = localStorage.getItem(TRAINING_SANDBOX_DATA_KEY);
    if (!raw) return createEmptyStore();
    const parsed = JSON.parse(raw);
    return {
      tables: parsed.tables || {},
      updates: parsed.updates || {},
      deletedIds: parsed.deletedIds || {},
      stockOverrides: parsed.stockOverrides || {},
      invoiceCounter: Number(parsed.invoiceCounter || 1001),
    };
  } catch {
    return createEmptyStore();
  }
}

function saveStore(store: TrainingSandboxStore): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TRAINING_SANDBOX_DATA_KEY, JSON.stringify(store));
  } catch {}
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getHeader(
  headers: HeadersInit | undefined,
  name: string
): string {
  if (!headers) return '';
  const lower = name.toLowerCase();
  if (headers instanceof Headers) {
    return headers.get(name) || '';
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === lower);
    return found ? found[1] : '';
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && typeof v === 'string') {
      return v;
    }
  }
  return '';
}

function parseQueryFilters(url: URL): Array<{ col: string; op: string; val: string }> {
  const filters: Array<{ col: string; op: string; val: string }> = [];
  const reserved = new Set(['select', 'order', 'limit', 'offset', 'on_conflict']);
  url.searchParams.forEach((rawVal, key) => {
    if (reserved.has(key)) return;
    const dotIdx = rawVal.indexOf('.');
    if (dotIdx > 0) {
      filters.push({
        col: key,
        op: rawVal.slice(0, dotIdx),
        val: rawVal.slice(dotIdx + 1),
      });
    }
  });
  return filters;
}

function matchesFilters(
  row: Record<string, any>,
  filters: Array<{ col: string; op: string; val: string }>
): boolean {
  for (const f of filters) {
    const rowVal = row[f.col];
    if (f.op === 'eq') {
      if (String(rowVal ?? '') !== f.val) return false;
    } else if (f.op === 'neq') {
      if (String(rowVal ?? '') === f.val) return false;
    } else if (f.op === 'is') {
      if (f.val === 'null' && rowVal !== null && rowVal !== undefined) return false;
      if (f.val === 'not.null' && (rowVal === null || rowVal === undefined)) return false;
    } else if (f.op === 'in') {
      const inner = f.val.replace(/^\(/, '').replace(/\)$/, '');
      const allowed = inner.split(',').map((s) => s.replace(/^"|"$/g, '').trim());
      if (!allowed.includes(String(rowVal ?? ''))) return false;
    } else if (f.op === 'gte') {
      if (String(rowVal ?? '') < f.val) return false;
    } else if (f.op === 'lte') {
      if (String(rowVal ?? '') > f.val) return false;
    } else if (f.op === 'gt') {
      if (String(rowVal ?? '') <= f.val) return false;
    } else if (f.op === 'lt') {
      if (String(rowVal ?? '') >= f.val) return false;
    } else if (f.op === 'ilike') {
      const pattern = f.val.replace(/%/g, '').toLowerCase();
      if (!String(rowVal ?? '').toLowerCase().includes(pattern)) return false;
    }
  }
  return true;
}

function jsonResponse(body: any, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildPostgrestResponse(
  rows: any[],
  acceptHeader: string,
  preferHeader: string,
  status = 200
): Response {
  const wantsSingle = acceptHeader.includes('application/vnd.pgrst.object+json');
  const wantsRepresentation = preferHeader.includes('return=representation');

  if (wantsSingle) {
    if (rows.length === 0) {
      return jsonResponse(
        {
          code: 'PGRST116',
          details: 'The result contains 0 rows',
          hint: null,
          message: 'JSON object requested, multiple (or no) rows returned',
        },
        406
      );
    }
    return jsonResponse(rows[0], status);
  }

  if (status === 201 && !wantsRepresentation) {
    return new Response(null, { status: 201 });
  }

  return jsonResponse(rows, status);
}

/**
 * Custom fetch wrapper for the database client.
 * - Live mode: zero overhead passthrough to native fetch().
 * - Training mode: blocks ALL mutating requests (POST/PATCH/PUT/DELETE/RPC) and
 *   simulates them locally in localStorage so live Deegayu Weda Madhura data is 100% untouched.
 */
export async function trainingSandboxFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  if (!isTrainingModeActive()) {
    return fetch(input, init);
  }

  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;

  const method = (
    init?.method ||
    (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')
  ).toUpperCase();

  const headers =
    init?.headers ||
    (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined);
  const acceptHeader = getHeader(headers, 'accept');
  const preferHeader = getHeader(headers, 'prefer');

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return fetch(input, init);
  }

  // 1. Intercept all RPC calls in Training Mode (zero live RPC execution)
  if (parsedUrl.pathname.includes('/rest/v1/rpc/')) {
    const rpcName = parsedUrl.pathname.split('/rest/v1/rpc/')[1]?.split('/')[0] || '';
    if (rpcName === 'auto_close_overdue_shifts') {
      return jsonResponse({ closed_count: 0, closed_shift_ids: [] }, 200);
    }
    return jsonResponse({ success: true, training_sandbox: true }, 200);
  }

  // 2. Intercept Auth endpoints in Training Mode so live auth is never mutated
  if (parsedUrl.pathname.includes('/auth/v1/')) {
    const role = getTrainingRole();
    const isOwner = role === 'OWNER';
    const userPayload = {
      id: isOwner ? TRAINING_ADMIN_USER_ID : TRAINING_CASHIER_USER_ID,
      email: isOwner ? 'admin.demo@deegayu.lk' : 'cashier.demo@deegayu.lk',
      user_metadata: {
        full_name: isOwner ? 'Training Admin (Owner)' : 'Training Cashier',
        role: isOwner ? 'OWNER' : 'STAFF',
      },
    };
    if (parsedUrl.pathname.endsWith('/user')) {
      return jsonResponse(userPayload, 200);
    }
    return jsonResponse({ user: userPayload, session: null }, 200);
  }

  // Only intercept PostgREST table requests
  if (!parsedUrl.pathname.includes('/rest/v1/')) {
    return fetch(input, init);
  }

  const tableName = parsedUrl.pathname.split('/rest/v1/')[1]?.split('/')[0] || '';
  const filters = parseQueryFilters(parsedUrl);
  const store = loadStore();

  // 3. Handle Read-Only GET / HEAD: Read live baseline & merge local sandbox mutations
  if (method === 'GET' || method === 'HEAD') {
    const isIsolatedOpenShiftQuery =
      tableName === 'cashier_shifts' &&
      filters.some((f) => f.col === 'status' && f.op === 'eq' && f.val === 'open');
    const isIsolatedBranchAccessQuery = tableName === 'branch_access_requests';

    if (isIsolatedOpenShiftQuery || isIsolatedBranchAccessQuery) {
      const sandboxOnly = (store.tables[tableName] || []).filter((r) =>
        matchesFilters(r, filters)
      );
      return buildPostgrestResponse(sandboxOnly, acceptHeader, 'return=representation', 200);
    }

    const liveRes = await fetch(input, init);
    if (method === 'HEAD' || !liveRes.ok) {
      return liveRes;
    }

    let liveData: any;
    try {
      liveData = await liveRes.clone().json();
    } catch {
      return liveRes;
    }

    const deletedSet = new Set(store.deletedIds[tableName] || []);
    const tableUpdates = store.updates[tableName] || {};
    const sandboxInserts = (store.tables[tableName] || []).filter((r) =>
      matchesFilters(r, filters)
    );

    const applyLocalTransforms = (row: any) => {
      if (!row || typeof row !== 'object') return row;
      let merged = { ...row };
      if (merged.id && tableUpdates[merged.id]) {
        merged = { ...merged, ...tableUpdates[merged.id] };
      }
      if (tableName === 'stock_levels') {
        const key1 = `${merged.warehouse_id || ''}::${merged.product_id || ''}`;
        const key2 = `${merged.branch_id || ''}::${merged.product_id || ''}`;
        if (store.stockOverrides[key1] !== undefined) {
          merged.quantity_on_hand = store.stockOverrides[key1];
        } else if (store.stockOverrides[key2] !== undefined) {
          merged.quantity_on_hand = store.stockOverrides[key2];
        }
      }
      return merged;
    };

    if (Array.isArray(liveData)) {
      const filteredLive = liveData
        .filter((r) => !r?.id || !deletedSet.has(String(r.id)))
        .map(applyLocalTransforms);

      // Merge sandbox inserts avoiding duplicate IDs
      const existingIds = new Set(filteredLive.map((r: any) => r?.id).filter(Boolean));
      const newSandboxRows = sandboxInserts
        .filter((r) => !existingIds.has(r.id))
        .map(applyLocalTransforms);

      const combined = [...newSandboxRows, ...filteredLive];
      return jsonResponse(combined, 200);
    }

    // Single object response
    if (liveData && typeof liveData === 'object') {
      if (liveData.id && deletedSet.has(String(liveData.id))) {
        return jsonResponse(null, 200);
      }
      return jsonResponse(applyLocalTransforms(liveData), 200);
    }

    return liveRes;
  }

  // 4. BLOCK ALL MUTATING REQUESTS (POST, PATCH, PUT, DELETE) — 100% LOCAL SANDBOX
  let bodyData: any = null;
  if (init?.body && typeof init.body === 'string') {
    try {
      bodyData = JSON.parse(init.body);
    } catch {
      bodyData = null;
    }
  }

  const nowIso = new Date().toISOString();

  if (method === 'POST') {
    const incomingRows = Array.isArray(bodyData) ? bodyData : bodyData ? [bodyData] : [];
    const tableRows = store.tables[tableName] || [];
    const createdRows: any[] = [];

    for (const raw of incomingRows) {
      const row = { ...raw };
      if (!row.id) row.id = generateUuid();
      if (!row.created_at) row.created_at = nowIso;
      if (!row.updated_at) row.updated_at = nowIso;

      if (tableName === 'sales' && (!row.invoice_number || !String(row.invoice_number).startsWith('TRN-'))) {
        row.invoice_number = `TRN-2026-${String(store.invoiceCounter).padStart(4, '0')}`;
        store.invoiceCounter += 1;
      }

      const existingIdx = tableRows.findIndex((r) => r.id === row.id);
      if (existingIdx >= 0) {
        tableRows[existingIdx] = { ...tableRows[existingIdx], ...row };
        createdRows.push(tableRows[existingIdx]);
      } else {
        tableRows.unshift(row);
        createdRows.push(row);
      }
    }

    store.tables[tableName] = tableRows;
    saveStore(store);

    return buildPostgrestResponse(createdRows, acceptHeader, preferHeader, 201);
  }

  if (method === 'PATCH' || method === 'PUT') {
    const patch = bodyData && typeof bodyData === 'object' ? { ...bodyData, updated_at: nowIso } : {};
    const tableRows = store.tables[tableName] || [];
    const updatedRows: any[] = [];

    // Update matching rows in sandbox inserts
    for (let i = 0; i < tableRows.length; i++) {
      if (matchesFilters(tableRows[i]!, filters)) {
        tableRows[i] = { ...tableRows[i], ...patch };
        updatedRows.push(tableRows[i]);
      }
    }
    store.tables[tableName] = tableRows;

    // Record ID-based updates for live rows
    const idFilter = filters.find((f) => f.col === 'id' && f.op === 'eq');
    if (idFilter) {
      if (!store.updates[tableName]) store.updates[tableName] = {};
      store.updates[tableName]![idFilter.val] = {
        ...(store.updates[tableName]![idFilter.val] || {}),
        ...patch,
      };
      if (updatedRows.length === 0) {
        updatedRows.push({ id: idFilter.val, ...patch });
      }
    }

    // Track stock_levels overrides keyed by warehouse/branch + product_id
    if (tableName === 'stock_levels' && patch.quantity_on_hand !== undefined) {
      const whId = filters.find((f) => f.col === 'warehouse_id' && f.op === 'eq')?.val || '';
      const brId = filters.find((f) => f.col === 'branch_id' && f.op === 'eq')?.val || '';
      const prodId = filters.find((f) => f.col === 'product_id' && f.op === 'eq')?.val || '';
      if (prodId && whId) {
        store.stockOverrides[`${whId}::${prodId}`] = Number(patch.quantity_on_hand);
      }
      if (prodId && brId) {
        store.stockOverrides[`${brId}::${prodId}`] = Number(patch.quantity_on_hand);
      }
    }

    saveStore(store);
    return buildPostgrestResponse(
      updatedRows.length > 0 ? updatedRows : [patch],
      acceptHeader,
      preferHeader,
      200
    );
  }

  if (method === 'DELETE') {
    const tableRows = store.tables[tableName] || [];
    const remaining: any[] = [];
    const deleted: any[] = [];
    for (const r of tableRows) {
      if (matchesFilters(r, filters)) {
        deleted.push(r);
      } else {
        remaining.push(r);
      }
    }
    store.tables[tableName] = remaining;

    const idFilter = filters.find((f) => f.col === 'id' && f.op === 'eq');
    if (idFilter) {
      if (!store.deletedIds[tableName]) store.deletedIds[tableName] = [];
      if (!store.deletedIds[tableName]!.includes(idFilter.val)) {
        store.deletedIds[tableName]!.push(idFilter.val);
      }
    }

    saveStore(store);
    return buildPostgrestResponse(deleted, acceptHeader, preferHeader, 200);
  }

  return jsonResponse([], 200);
}
