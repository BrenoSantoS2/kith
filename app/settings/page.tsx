import { ChevronDown, ShieldCheck } from 'lucide-react'
import { getDb } from '@/db'
import { fetchPlan } from '@/lib/plan'
import { anthropicKey, getSetting, kithLicense, maskKey } from '@/lib/settings'
import { listMemory } from '@/lib/chat/memory'
import KeyForm from './key-form'
import MemoryForm from './memory-form'
import PlanForm from './plan-form'
import './settings.css'

export const dynamic = 'force-dynamic'

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ativado?: string }> }) {
  const db = getDb()
  const fromEnv = !getSetting(db, 'anthropic_api_key') && !!process.env.ANTHROPIC_API_KEY
  const license = kithLicense(db)
  const check = license ? await fetchPlan(license) : null
  const { ativado } = await searchParams
  const device = process.platform === 'win32' ? 'computador' : 'Mac' // o servidor roda no computador da pessoa
  return (
    <div className="ks">
      <h1 className="text-title font-semibold text-ink">Configurações</h1>

      <section className="ks-sec">
        <div className="ks-sec__head"><h2>Conta e plano</h2></div>
        <PlanForm hasLicense={!!license} plan={check?.ok ? check.plan : null} error={check && !check.ok ? check.error : null} justActivated={ativado === '1'} />
      </section>

      <section className="ks-sec">
        <div className="ks-sec__head"><h2>Chave da Anthropic</h2><span className="ks-tag">opcional</span></div>
        <p className="ks-sec__lead">
          Pra quem já usa a API da Anthropic. Com uma chave aqui, o chat usa ela no lugar da IA do Kith, sem a cota do plano, e você paga o uso direto
          pra Anthropic. Crie uma em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>. A chave fica só no seu {device}.
        </p>
        <KeyForm current={maskKey(anthropicKey(db))} fromEnv={fromEnv} />
        <details className="ks-privacy">
          <summary><ShieldCheck size={16} aria-hidden />O que sai do seu {device}<ChevronDown size={16} className="ml-auto" aria-hidden /></summary>
          <p>
            Sua pergunta e o que as ferramentas acharam na rede (nome, cargo, empresa, proximidade, contagens e datas de conversa, nomes de grupos em comum),
            os trechos de mensagens (WhatsApp, Instagram, iMessage, Telegram e Messenger) que o chat buscou pra responder (o texto fica guardado só no seu
            banco local), os resumos de reunião que ele leu no Granola, no Fireflies ou no Fathom (o acesso a essas contas e as chaves de API ficam só no seu
            banco local, e o app fala direto com cada serviço) e os arquivos que você anexar. Telefones e emails da rede, nunca. Buscas na web levam só nome, empresa e cargo. Na IA do Kith, isso passa pelo servidor do Kith a
            caminho da IA, que só conta a pergunta e não guarda o conteúdo. Com a sua chave, vai direto pra Anthropic.
          </p>
          <p>
            Com a conta ligada, o app também manda pro servidor do Kith um resumo de uso: quais fontes você conectou, quantos contatos vieram de cada
            uma, quando foi a última importação, quantas pessoas próximas e conhecidas a rede tem, quantas conversas com a IA existem e a versão do app.
            Só nomes de fonte e números, nunca contatos ou conversas.
          </p>
        </details>
      </section>

      <section className="ks-sec">
        <div className="ks-sec__head"><h2>O que o chat sabe sobre você</h2></div>
        <p className="ks-sec__lead">
          Além do seu perfil do LinkedIn e da rede, o chat guarda fatos que aprende nas conversas (o que a sua empresa faz, parentescos,
          objetivos). Tudo vai em toda conversa. Apague o que estiver errado.
        </p>
        <MemoryForm initial={listMemory(db)} />
      </section>
    </div>
  )
}
