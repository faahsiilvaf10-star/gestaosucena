import { createServerFn } from '@tanstack/react-start'
import { createHmac, randomUUID } from 'node:crypto'

/**
 * Login único do Café Mania (aba /cafe-mania):
 * 1. O cliente envia o access_token da sessão Supabase do GestãoSucena.
 * 2. Este handler (só roda no servidor) valida o token no Supabase e assina um
 *    token curto (2 min, uso único) com CAFE_SSO_SECRET.
 * 3. A página abre esse token no iframe; o servidor do jogo valida a assinatura,
 *    cria/localiza o jogador pelo `sub` e abre a sessão dele.
 *
 * Variáveis de ambiente (servidor, NÃO usar prefixo VITE_):
 *   CAFE_SSO_SECRET  segredo compartilhado com o servidor do jogo (obrigatório)
 *   CAFE_GAME_URL    URL pública do jogo (dev: http://127.0.0.1:3001)
 */
export const getCafeSsoUrl = createServerFn({ method: 'POST' })
  .validator((data: { accessToken: string }) => data)
  .handler(async ({ data }) => {
    const secret = process.env.CAFE_SSO_SECRET
    if (!secret) {
      throw new Error('CAFE_SSO_SECRET não configurado no servidor. Defina a variável de ambiente.')
    }

    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
    if (!supabaseUrl || !anonKey || !data.accessToken) {
      throw new Error('Sessão do GestãoSucena não encontrada. Faça login novamente.')
    }

    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${data.accessToken}`,
        apikey: anonKey,
      },
    })
    if (!res.ok) {
      throw new Error('Sessão inválida. Faça login novamente.')
    }
    const user: any = await res.json()

    const payload = {
      sub: user.id,
      email: user.email || null,
      name:
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        (user.email ? user.email.split('@')[0] : null) ||
        'Jogador',
      exp: Date.now() + 120000,
      jti: randomUUID(),
    }
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const sig = createHmac('sha256', secret).update(body).digest('hex')
    const gameUrl = (process.env.CAFE_GAME_URL || 'http://127.0.0.1:3001').replace(/\/$/, '')

    return { url: `${gameUrl}/api/coffe/sso?token=${body}.${sig}` }
  })
