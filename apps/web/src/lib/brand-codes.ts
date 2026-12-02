import { supabase } from './supabase';

export interface BrandSearchCode {
  id: string;
  code: string;
  company_prefix: string;
  notes?: string | null;
  is_active: boolean;
  created_at?: string;
}

const STORAGE_KEY = 'pixelcraft_brand_search_codes';

const DEFAULT_BRAND_CODES: BrandSearchCode[] = [
  { id: 'default-11', code: '11', company_prefix: 'Wanamandawe', notes: 'Wanamandawe Ayurweda Drugs Manufactory', is_active: true },
  { id: 'default-22', code: '22', company_prefix: 'Siddayurweda', notes: 'Gampaha Siddayurweda Rasayana Oshada Samagama', is_active: true },
  { id: 'default-33', code: '33', company_prefix: 'Siddaoshada', notes: 'Siddaoshada {Pvt} Ltd', is_active: true },
  { id: 'default-44', code: '44', company_prefix: 'MED CHEM', notes: 'MED CHEM Surgical & Medical', is_active: true },
  { id: 'default-55', code: '55', company_prefix: 'Dayana', notes: 'Dayana Ayurvedic Products', is_active: true },
  { id: 'default-66', code: '66', company_prefix: 'Kameshwari', notes: 'Kameshwari Ayurvedic Products', is_active: true },
];

let memoryCache: BrandSearchCode[] | null = null;

export function getCachedBrandSearchCodes(): BrandSearchCode[] {
  if (memoryCache && memoryCache.length > 0) {
    return memoryCache;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          memoryCache = parsed;
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return DEFAULT_BRAND_CODES;
}

function saveCache(codes: BrandSearchCode[]) {
  memoryCache = codes;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(codes));
    } catch {
      // ignore storage errors
    }
  }
}

export async function loadBrandSearchCodes(forceRefresh = false): Promise<BrandSearchCode[]> {
  if (!forceRefresh && memoryCache && memoryCache.length > 0) {
    return memoryCache;
  }
  try {
    const { data, error } = await supabase
      .from('brand_search_codes')
      .select('id, code, company_prefix, notes, is_active, created_at')
      .eq('is_active', true)
      .order('code', { ascending: true });

    if (!error && Array.isArray(data) && data.length > 0) {
      saveCache(data as BrandSearchCode[]);
      return data as BrandSearchCode[];
    }
  } catch (err) {
    console.warn('[brand-codes] loadBrandSearchCodes fallback:', err);
  }
  return getCachedBrandSearchCodes();
}

export function expandBrandShortcodeQuery(
  query: string,
  codes?: BrandSearchCode[]
): { expandedQuery: string; matchedCode?: BrandSearchCode } {
  const trimmed = (query || '').trim();
  if (!trimmed) return { expandedQuery: '' };

  const activeCodes = (codes && codes.length > 0 ? codes : getCachedBrandSearchCodes()).filter(
    (c) => c.is_active !== false
  );

  const tokens = trimmed.split(/\s+/);
  let matchedCode: BrandSearchCode | undefined;

  const expandedTokens = tokens.map((token, idx) => {
    // Expand first token (or any token) if it matches a configured shortcode
    if (idx === 0 || !matchedCode) {
      const found = activeCodes.find(
        (c) => c.code.trim().toLowerCase() === token.toLowerCase()
      );
      if (found) {
        matchedCode = found;
        return found.company_prefix;
      }
    }
    return token;
  });

  return {
    expandedQuery: expandedTokens.join(' '),
    matchedCode,
  };
}

export async function createBrandSearchCode(payload: {
  code: string;
  company_prefix: string;
  notes?: string;
}): Promise<{ success: boolean; data?: BrandSearchCode; error?: string }> {
  try {
    const cleanCode = payload.code.trim();
    const cleanPrefix = payload.company_prefix.trim();
    if (!cleanCode || !cleanPrefix) {
      return { success: false, error: 'Shortcode and Company Prefix are required.' };
    }

    const { data, error } = await supabase
      .from('brand_search_codes')
      .insert({
        code: cleanCode,
        company_prefix: cleanPrefix,
        notes: payload.notes?.trim() || null,
        is_active: true,
      })
      .select('id, code, company_prefix, notes, is_active, created_at')
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    await loadBrandSearchCodes(true);
    return { success: true, data: data as BrandSearchCode };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to create shortcode.' };
  }
}

export async function updateBrandSearchCode(
  id: string,
  payload: { code: string; company_prefix: string; notes?: string }
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('brand_search_codes')
      .update({
        code: payload.code.trim(),
        company_prefix: payload.company_prefix.trim(),
        notes: payload.notes?.trim() || null,
      })
      .eq('id', id);

    if (error) {
      return { success: false, error: error.message };
    }
    await loadBrandSearchCodes(true);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to update shortcode.' };
  }
}

export async function deleteBrandSearchCode(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase.from('brand_search_codes').delete().eq('id', id);
    if (error) {
      return { success: false, error: error.message };
    }
    await loadBrandSearchCodes(true);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to delete shortcode.' };
  }
}
