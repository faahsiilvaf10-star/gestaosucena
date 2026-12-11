import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { getCafeSsoUrl } from '../lib/cafe-sso'

export const Route = createFileRoute('/cafe-mania')({
  component: CafeManiaComponent,
})

function CafeManiaComponent() {
  const [src, setSrc] = useState('')
  const [erro, setErro] = useState('')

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
      <div style={{ padding: 24 }}>
        <h2 style={{ marginBottom: 8 }}>Café Mania</h2>
        <p>{erro}</p>
      </div>
    )
  }

  if (!src) {
    return <div style={{ padding: 24 }}>Abrindo Café Mania…</div>
  }

  return (
    <div style={{ height: 'calc(100dvh - 104px)', minHeight: 520 }}>
      <iframe
        src={src}
        title="Café Mania"
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
        allow="autoplay; fullscreen"
      />
    </div>
  )
}
