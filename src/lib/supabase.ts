import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    'Credenciais do Supabase não encontradas. Por favor, adicione VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no seu arquivo .env'
  )
}

/**
 * Dedupe + cache curto para GETs do Supabase.
 *
 * O dashboard monta dezenas de widgets/managers e cada um busca as mesmas
 * coisas ao mesmo tempo: medição real mostrou 78-109 requisições por reload
 * (auth/v1/user 11x, eq_equipments 7x, rh_efetivo 5x...). GETs idênticos
 * simultâneos compartilham UMA ida à rede; resposta 200 fica em cache por
 * 4 s (15 s para /auth/v1/user). Mutações (POST/PATCH/DELETE) não são tocadas.
 * A chave inclui Authorization/Range, então trocar de usuário não vaza cache.
 */
interface CachedGetResponse {
  at: number
  status: number
  headers: [string, string][]
  text: string
}

const getResponseCache = new Map<string, CachedGetResponse>()
const getResponseInflight = new Map<string, Promise<CachedGetResponse>>()

function readHeader(headers: any, name: string): string {
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => String(k).toLowerCase() === name)
    return found ? String(found[1]) : ''
  }
  return String(headers[name] || headers[name.replace(/^./, (c: string) => c.toUpperCase())] || '')
}

function toCachedResponse(entry: CachedGetResponse): Response {
  // O texto já foi descompactado pelo fetch original: remover encoding/length
  // do pacote gzip, senão o consumidor tenta descompactar texto puro.
  const headers = entry.headers.filter(([k]) => {
    const lower = k.toLowerCase()
    return lower !== 'content-encoding' && lower !== 'content-length'
  })
  return new Response(entry.text, { status: entry.status, headers })
}

const dedupeFetch: typeof fetch = async (input: any, init?: any) => {
  const url: string =
    typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url || ''
  const method = String(init?.method || input?.method || 'GET').toUpperCase()

  const isSupabaseRead = url.includes('/rest/v1/') || url.includes('/auth/v1/user')
  if (method !== 'GET' || !isSupabaseRead || !url) {
    return fetch(input, init)
  }

  const headers = init?.headers || input?.headers
  const key = [
    url,
    readHeader(headers, 'authorization'),
    readHeader(headers, 'range'),
    readHeader(headers, 'prefer'),
  ].join('|')

  const ttlMs = url.includes('/auth/v1/user') ? 15_000 : 4_000

  const hit = getResponseCache.get(key)
  if (hit && Date.now() - hit.at < ttlMs) {
    return toCachedResponse(hit)
  }

  const pending = getResponseInflight.get(key)
  if (pending) {
    const shared = await pending
    return toCachedResponse(shared)
  }

  const job = (async (): Promise<CachedGetResponse> => {
    const res = await fetch(input, init)
    const text = await res.clone().text()
    const entry: CachedGetResponse = {
      at: Date.now(),
      status: res.status,
      headers: [...res.headers.entries()] as [string, string][],
      text,
    }
    if (res.status === 200) {
      if (getResponseCache.size > 300) getResponseCache.clear()
      getResponseCache.set(key, entry)
    }
    return entry
  })()

  getResponseInflight.set(key, job)
  try {
    const entry = await job
    return toCachedResponse(entry)
  } finally {
    getResponseInflight.delete(key)
  }
}

export const rawSupabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: dedupeFetch },
})

const tablesWithEnv = [
  'al_epi_requisitions',
  'al_products',
  'al_purchase_orders',
  'doc_arquivos',
  'eq_equipments',
  'eq_movements',
  'rh_efetivo',
  'rh_presencas',
  'seguranca_dds',
  'system_activities'
];

export const supabase = new Proxy(rawSupabase, {
  get(target: any, prop: string) {
    if (prop === 'from') {
      return (table: string) => {
        const query = target.from(table);
        
        if (tablesWithEnv.includes(table)) {
          const getEnv = () => typeof window !== 'undefined' ? localStorage.getItem('sucena_environment') || 'barcarena' : 'barcarena';
          
          const originalSelect = query.select.bind(query);
          query.select = (...args: any[]) => {
            return originalSelect(...args).eq('environment', getEnv());
          };
          
          const originalInsert = query.insert.bind(query);
          query.insert = (data: any, ...args: any[]) => {
            const env = getEnv();
            const dataWithEnv = Array.isArray(data) 
              ? data.map(d => ({ ...d, environment: env })) 
              : { ...data, environment: env };
            return originalInsert(dataWithEnv, ...args);
          };

          const originalUpsert = query.upsert.bind(query);
          query.upsert = (data: any, ...args: any[]) => {
            const env = getEnv();
            const dataWithEnv = Array.isArray(data) 
              ? data.map(d => ({ ...d, environment: env })) 
              : { ...data, environment: env };
            return originalUpsert(dataWithEnv, ...args);
          };

          const originalUpdate = query.update.bind(query);
          query.update = (data: any, ...args: any[]) => {
            return originalUpdate(data, ...args).eq('environment', getEnv());
          };

          const originalDelete = query.delete.bind(query);
          query.delete = (...args: any[]) => {
            return originalDelete(...args).eq('environment', getEnv());
          };
        }
        
        return query;
      };
    }
    
    // Bind functions to the original target to preserve 'this' context
    const value = target[prop];
    return typeof value === 'function' ? value.bind(target) : value;
  }
});
