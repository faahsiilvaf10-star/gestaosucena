import { supabase } from './supabase'

/**
 * Leitura compartilhada de `global_settings` com cache curto + dedupe.
 *
 * O dashboard monta pares Banner+Widget que buscam a MESMA chave ao mesmo
 * tempo — e algumas chaves são blobs JSONB de 4-5 MB (desvios, cintas).
 * Duas buscas paralelas do mesmo blob custam ~17 s na instância NANO
 * (detoast disputando CPU); uma só custa ~1,5 s. Sem dedupe, cada escrita em
 * `global_settings` ainda disparava os dois de novo pelo realtime.
 *
 * - Chamadas simultâneas à mesma chave compartilham UMA requisição.
 * - Resultado fica em cache por `ttlMs` (padrão 15 s): refetches de realtime
 *   dentro da janela não tocam a rede.
 * - Quem escreve na chave deve chamar `invalidateGlobalSetting(key)`.
 */

interface CacheEntry {
  at: number
  value: any
}

const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<any>>()

/**
 * Chaves com blob JSONB de vários MB: buscar duas em paralelo estoura a CPU
 * da instância NANO no detoast (~11 s cada). Elas entram numa fila serial —
 * um blob por vez; o restante das telas (consultas pequenas) não é afetado.
 */
const BIG_KEY_PATTERN = /^(desvios_seguranca_|sucena_cintas_data_|sucena_cintas_historico_|canteiro_inspecoes_)/

let bigQueue: Promise<unknown> = Promise.resolve()

function enqueueBig<T>(fn: () => Promise<T>): Promise<T> {
  const run = bigQueue.then(fn, fn)
  bigQueue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

export async function fetchGlobalSetting(
  key: string,
  opts?: { ttlMs?: number; force?: boolean }
): Promise<any | null> {
  const ttlMs = opts?.ttlMs ?? 15_000

  if (!opts?.force) {
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.value

    const pending = inflight.get(key)
    if (pending) return pending
  }

  const doFetch = async () => {
    const { data } = await supabase
      .from('global_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle()
    const value = data?.value ?? null
    cache.set(key, { at: Date.now(), value })
    return value
  }

  const job = BIG_KEY_PATTERN.test(key) ? enqueueBig(doFetch) : doFetch()

  inflight.set(key, job)
  try {
    return await job
  } finally {
    inflight.delete(key)
  }
}

export function invalidateGlobalSetting(key?: string): void {
  if (key) {
    cache.delete(key)
    inflight.delete(key)
  } else {
    cache.clear()
    inflight.clear()
  }
}

export function parseGlobalSettingValue(value: any): any {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return value
    }
  }
  return value
}
