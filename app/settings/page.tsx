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
          {license
            ? 'Com o plano ativo, o chat usa a IA do Kith: sem chave nenhuma, com as perguntas do mês incluídas.'
            : <>Assine o Pro pra usar a IA do Kith sem chave nenhuma (<a href="https://kithapp.co/#planos" target="_blank" rel="noreferrer" className="underline">ver planos</a>). Já assinou? Clique em &ldquo;abrir no kith&rdquo; na página de confirmação ou cole o código aqui.</>}
        </p>
        <PlanForm hasLicense={!!license} plan={check?.ok ? check.plan : null} error={check && !check.ok ? check.error : null} justActivated={ativado === '1'} />
      </section>

      <section className="mt-6 rounded-[var(--radius-lg)] border border-border bg-stone-50 p-6 shadow-panel">
        <h2 className="text-item font-semibold text-ink">{license ? 'Sua chave da Anthropic (opcional)' : 'Chat com a sua chave (Claude)'}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-metal-600">
          {license ? 'Enquanto o plano estiver ativo, o chat usa a IA do Kith e não esta chave. ' : 'Sem plano, o chat usa o Claude com a sua própria chave. '}
          Crie uma em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="underline">console.anthropic.com</a>.
          A chave fica só no seu banco local.
        </p>
        <KeyForm current={maskKey(anthropicKey(db))} fromEnv={fromEnv} />
        <div className="mt-6 rounded-[var(--radius-md)] bg-stone-100 p-4 text-[14px] leading-relaxed text-metal-700">
          <b className="text-ink">O que sai da máquina quando você usa o chat:</b> sua pergunta e o que as ferramentas acharam na rede
          (nome, cargo, empresa, proximidade, contagens e datas de conversa, nomes de grupos em comum) e os trechos de mensagens do WhatsApp e do Instagram
          que o chat buscou pra responder (o texto fica guardado só no seu banco local). Nunca telefones ou emails. Buscas na web levam só nome,
          empresa e cargo. Com o plano, isso passa pelo servidor do Kith a caminho da IA, que só conta a pergunta e não guarda o conteúdo.
          Sem plano e sem chave, nada sai.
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
