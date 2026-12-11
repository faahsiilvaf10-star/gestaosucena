import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { getCafeSsoUrl } from '../lib/cafe-sso'

export const Route = createFileRoute('/cafe-mania')({
  component: CafeManiaComponent,
})

function CafeManiaComponent() {
  const navigate = useNavigate()
  const [src, setSrc] = useState('')
  const [erro, setErro] = useState('')

  // X no canto superior direito: fecha o jogo e volta ao dashboard
  // (sair da rota também restaura a sidebar pelo efeito do AppLayout).
  const fechar = (
    <button
      type="button"
      aria-label="Fechar Café Mania"
      title="Fechar Café Mania"
      onClick={() => navigate({ to: '/dashboard' as any })}
      style={{
        position: 'absolute',
        top: 12,
        right: 12,
        zIndex: 50,
        width: 40,
        height: 40,
        borderRadius: '50%',
        border: '2px solid rgba(255,255,255,0.9)',
        background: 'rgba(200,30,45,0.92)',
        color: '#fff',
        fontSize: 20,
        fontWeight: 700,
        lineHeight: 1,
        cursor: 'pointer',
        boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      ✕
    </button>
  )

  useEffect(() => {
    let ativo = true
    ;(async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const accessToken = data.session?.access_token
        if (!accessToken) {
          if (ativo) setErro('Faça login no GestãoSucena para jogar Café Mania.')
          return
        }
        const r = await getCafeSsoUrl({ data: { accessToken } })
        if (ativo) setSrc(r.url)
      } catch (e: any) {
        if (ativo) setErro(e?.message || 'Não foi possível entrar no jogo.')
      }
    })()
    return () => {
      ativo = false
    }
  }, [])

  if (erro) {
    return (
      <div style={{ position: 'relative', padding: 24 }}>
        {fechar}
        <h2 style={{ marginBottom: 8 }}>Café Mania</h2>
        <p>{erro}</p>
      </div>
    )
  }

  if (!src) {
    return (
      <div style={{ position: 'relative', padding: 24 }}>
        {fechar}
        Abrindo Café Mania…
      </div>
    )
  }

  return (
    <div style={{ position: 'relative', height: 'calc(100dvh - 104px)', minHeight: 520 }}>
      {/* Sem ✕ aqui: com o jogo aberto quem mostra o botão é o próprio jogo
          (cafe-close.js dentro do iframe); este wrapper só cobre loading/erro. */}
      <iframe
        src={src}
        title="Café Mania"
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
        allow="autoplay; fullscreen"
      />
    </div>
  )
}
