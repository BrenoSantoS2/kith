import { Download } from 'lucide-react'
import { authMode } from '@/lib/auth'
import './settings.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Configurações · Kith' }

export default function SettingsPage() {
  const protectedBySenha = authMode().kind === 'password'
  return (
    <div className="ks">
      <h1 className="text-title font-semibold text-ink">Configurações</h1>

      <section className="ks-sec">
        <div className="ks-sec__head"><h2>Seus dados</h2></div>
        <p className="ks-sec__lead">
          As fichas e as anotações ficam no seu banco Postgres. Nada vai para o Kith nem para o LinkedIn. Só quando você usa o chat do mapa, as fichas e anotações vão para o OpenCode Go (DeepSeek V4.1 Flash) para responder a pergunta.
          Baixe uma cópia de tudo de vez em quando.
        </p>
        <a href="/api/network/export" className="btn btn-primary inline-flex gap-2"><Download size={14} /> Baixar backup (JSON)</a>
      </section>

      <section className="ks-sec">
        <div className="ks-sec__head"><h2>Acesso</h2></div>
        <p className="ks-sec__lead">
          {protectedBySenha
            ? 'Entrar pede a senha definida em KITH_PASSWORD. Para trocar, mude a variável na Vercel e publique de novo: todas as sessões abertas caem.'
            : 'Sem senha configurada: o app abre direto. Isso só vale rodando no seu computador; publicado, ele exige KITH_PASSWORD.'}
        </p>
      </section>
    </div>
  )
}
