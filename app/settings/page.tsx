import { getDb } from '@/db'
import { fetchPlan } from '@/lib/plan'
import { anthropicKey, getSetting, kithLicense, maskKey } from '@/lib/settings'
import { listMemory } from '@/lib/chat/memory'
import KeyForm from './key-form'
import MemoryForm from './memory-form'
import PlanForm from './plan-form'

export const dynamic = 'force-dynamic'

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ativado?: string }> }) {
  const db = getDb()
  const fromEnv = !getSetting(db, 'anthropic_api_key') && !!process.env.ANTHROPIC_API_KEY
  const license = kithLicense(db)
  const check = license ? await fetchPlan(license) : null
  const { ativado } = await searchParams
  return (
    <div className="max-w-[720px]">
      <h1 className="text-title font-semibold text-ink">Configurações</h1>

      <section className="mt-8 rounded-[var(--radius-lg)] border border-border bg-stone-50 p-6 shadow-panel">
        <h2 className="text-item font-semibold text-ink">Plano</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-metal-600">
          {!license
            ? <>Entre com a sua conta Google pra ligar a IA do Kith. A conta grátis já vem com 20 perguntas rápidas e 1 investigação a fundo por mês (<a href="https://kithapp.co/#planos" target="_blank" rel="noreferrer" className="underline">ver planos</a>).</>
            : check?.ok && !check.plan.active
              ? 'O chat usa a IA do Kith, sem chave nenhuma. No grátis vêm 20 perguntas rápidas e 1 investigação a fundo por mês; no Pro, as rápidas são à vontade e vêm 20 investigações.'
              : 'O chat usa a IA do Kith, sem chave nenhuma, com as perguntas do mês incluídas no plano.'}
        </p>
        <PlanForm hasLicense={!!license} plan={check?.ok ? check.plan : null} error={check && !check.ok ? check.error : null} justActivated={ativado === '1'} />
      </section>

      <section className="mt-6 rounded-[var(--radius-lg)] border border-border bg-stone-50 p-6 shadow-panel">
        <h2 className="text-item font-semibold text-ink">Sua chave da Anthropic (opcional)</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-metal-600">
          Pra quem já usa a API da Anthropic: com uma chave aqui, o chat usa ela no lugar da IA do Kith, sem a cota do plano, e você paga o uso direto pra Anthropic.
          Crie uma em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="underline">console.anthropic.com</a>.
          A chave fica só no seu banco local.
        </p>
        <KeyForm current={maskKey(anthropicKey(db))} fromEnv={fromEnv} />
        <div className="mt-6 rounded-[var(--radius-md)] bg-stone-100 p-4 text-[14px] leading-relaxed text-metal-700">
          <b className="text-ink">O que sai da máquina quando você usa o chat:</b> sua pergunta e o que as ferramentas acharam na rede
          (nome, cargo, empresa, proximidade, contagens e datas de conversa, nomes de grupos em comum), os trechos de mensagens do WhatsApp e do Instagram
          que o chat buscou pra responder (o texto fica guardado só no seu banco local) e os arquivos que você anexar. Telefones e emails da rede, nunca.
          Buscas na web levam só nome, empresa e cargo. Na IA do Kith, isso passa pelo servidor do Kith a caminho da IA, que só conta a pergunta e não
          guarda o conteúdo. Com a sua chave, vai direto pra Anthropic.
        </div>
      </section>

      <section className="mt-6 rounded-[var(--radius-lg)] border border-border bg-stone-50 p-6 shadow-panel">
        <h2 className="text-item font-semibold text-ink">O que o chat sabe sobre você</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-metal-600">
          Além do seu perfil do LinkedIn e da rede, o chat guarda fatos que aprende nas conversas (o que a sua empresa faz, parentescos,
          objetivos). Tudo vai em toda conversa. Apague o que estiver errado.
        </p>
        <MemoryForm initial={listMemory(db)} />
      </section>
    </div>
  )
}
