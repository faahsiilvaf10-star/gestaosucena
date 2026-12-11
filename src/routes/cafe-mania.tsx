import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { getCafeSsoUrl } from '../lib/cafe-sso'

export const Route = createFileRoute('/cafe-mania')({
  component: CafeManiaComponent,
})

function CafeManiaComponent() {
  const navigate = useNavigate()
  const [src, setSrc] = useState('')
  const [erro, setErro] = useState('')
  const [iniciado, setIniciado] = useState(false)
  const [carregando, setCarregando] = useState(false)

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

  // Tela inicial: o login único só roda no clique em "Iniciar jogo",
  // usando a sessão já aberta do GestãoSucena (sem login próprio do jogo).
  const iniciar = async () => {
    setCarregando(true)
    setErro('')
    try {
      const { data } = await supabase.auth.getSession()
      const accessToken = data.session?.access_token
      if (!accessToken) {
        setErro('Faça login no GestãoSucena para jogar Café Mania.')
        return
      }
      const r = await getCafeSsoUrl({ data: { accessToken } })
      setSrc(r.url)
      setIniciado(true)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível entrar no jogo.')
    } finally {
      setCarregando(false)
    }
  }

  if (!iniciado) {
    return (
      <div
        style={{
          position: 'relative',
          height: 'calc(100dvh - 104px)',
          minHeight: 520,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 22,
          padding: 24,
          textAlign: 'center',
          background: 'radial-gradient(90% 70% at 50% 0%, #123a42 0%, #17171B 72%)',
        }}
      >
        {fechar}
        <img
          src="/cafe-mania-logo.png"
          alt="Café Mania"
          style={{ width: 'min(420px, 82%)', height: 'auto', display: 'block' }}
        />
        <p style={{ color: '#C9C9D2', fontSize: 15, maxWidth: 460, margin: 0 }}>
          Você entra com a sua conta do GestãoSucena — sem senha nova.
        </p>
        <p style={{ color: '#8F8F9B', fontSize: 13, maxWidth: 460, margin: 0 }}>
          No primeiro acesso o jogo pede só o nome do seu Café. Seus vizinhos são as
          pessoas já cadastradas no sistema.
        </p>
        {erro && (
          <p style={{ color: '#fca5a5', fontSize: 14, maxWidth: 460, margin: 0 }}>{erro}</p>
        )}
        <button
          type="button"
          onClick={iniciar}
          disabled={carregando}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: '14px 34px',
            borderRadius: 999,
            border: '2px solid rgba(255,255,255,0.85)',
            background: 'linear-gradient(180deg,#ffb703,#fb8500)',
            color: '#fff',
            fontSize: 16,
            fontWeight: 900,
            letterSpacing: '.02em',
            cursor: carregando ? 'wait' : 'pointer',
            opacity: carregando ? 0.75 : 1,
            boxShadow: '0 10px 26px rgba(251,133,0,0.35)',
            textShadow: '0 1px 2px rgba(0,0,0,.35)',
          }}
        >
          {carregando ? 'Entrando…' : '▶ Iniciar jogo'}
        </button>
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
