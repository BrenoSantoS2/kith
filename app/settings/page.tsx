import { getDb } from '@/db'
import { anthropicKey, getSetting, maskKey } from '@/lib/settings'
import { listMemory } from '@/lib/chat/memory'
import KeyForm from './key-form'
import MemoryForm from './memory-form'

export const dynamic = 'force-dynamic'

export default function SettingsPage() {
  const db = getDb()
  const fromEnv = !getSetting(db, 'anthropic_api_key') && !!process.env.ANTHROPIC_API_KEY
  return (
    <div className="max-w-[720px]">
      <h1 className="text-title font-semibold text-ink">Configurações</h1>

      <section className="mt-8 rounded-[var(--radius-lg)] border border-border bg-stone-50 p-6 shadow-panel">
        <h2 className="text-item font-semibold text-ink">Chat (Claude)</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-metal-600">
          O chat usa o Claude pra ler a sua rede e responder. Cole uma chave da API da Anthropic
          (crie em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="underline">console.anthropic.com</a>).
          A chave fica só no seu banco local.
        </p>
        <KeyForm current={maskKey(anthropicKey(db))} fromEnv={fromEnv} />
        <div className="mt-6 rounded-[var(--radius-md)] bg-stone-100 p-4 text-[14px] leading-relaxed text-metal-700">
          <b className="text-ink">O que sai da máquina quando você usa o chat:</b> sua pergunta e o que as ferramentas acharam na rede
          (nome, cargo, empresa, proximidade, contagens e datas de conversa, nomes de grupos em comum) e os trechos de mensagens do WhatsApp e do Instagram
          que o chat buscou pra responder (o texto fica guardado só no seu banco local). Nunca telefones ou emails. Buscas na web levam só nome,
          empresa e cargo. Sem chave, nada sai.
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
