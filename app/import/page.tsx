import { getDb } from '@/db'
import { granolaStatus } from '@/lib/granola/mcp'
import { isKeySource, keyStatus } from '@/lib/meetings/sync'
import { outlookReady, outlookStatus } from '@/lib/outlook/client'
import type { Source } from './import-card'
import ImportHub, { type HubItem } from './import-hub'

export const dynamic = 'force-dynamic'

// mac: só existe no Mac (lê os apps do próprio Mac); no Windows fica de fora
const SOURCES: (Source & { mac?: boolean })[] = [
  { key: 'whatsapp', logo: 'whatsapp.svg', label: 'WhatsApp', hint: 'Vazio = ChatStorage do WhatsApp Desktop. Ou caminho de um .zip/_chat.txt exportado.', placeholder: '(padrão do WhatsApp Desktop)', brand: '#25D366' },
  { key: 'linkedin', logo: 'linkedin.svg', label: 'LinkedIn', hint: 'Pasta extraída do export (Connections.csv, messages.csv).', placeholder: '~/Downloads/Basic_LinkedInDataExport', brand: '#0A66C2' },
  { key: 'instagram', logo: 'instagram.svg', label: 'Instagram', hint: 'Pasta extraída do export em JSON.', placeholder: '~/Downloads/instagram-xxx', brand: '#E1306C' },
  { key: 'google', logo: 'google.svg', label: 'Google', hint: 'Pasta extraída do Takeout: Contatos, Agenda e Gmail. Do Gmail só lê remetente, destinatários e data.', placeholder: '~/Downloads/Takeout', brand: '#4285F4' },
  { key: 'outlook', logo: 'outlook.svg', label: 'Outlook', hint: 'Email e agenda da conta da Microsoft (Outlook.com ou Microsoft 365).', placeholder: '', brand: '#0078D4' },
  { key: 'fireflies', logo: 'fireflies.svg', label: 'Fireflies', hint: 'Reuniões gravadas no Fireflies: quem estava em cada uma. Conecta com a chave de API.', placeholder: '', brand: '#7B4DFF' },
  { key: 'fathom', logo: 'fathom.svg', label: 'Fathom', hint: 'Reuniões gravadas no Fathom: quem estava em cada uma. Conecta com a chave de API.', placeholder: '', brand: '#9187FF' },
  { key: 'imessage', logo: 'imessage.svg', label: 'iMessage e SMS', hint: 'Vazio = o chat.db do app Mensagens deste Mac.', placeholder: '(padrão do app Mensagens)', brand: '#34C759', mac: true },
  { key: 'telegram', logo: 'telegram.svg', label: 'Telegram', hint: 'Pasta do export do Telegram Desktop (JSON) ou o result.json.', placeholder: '~/Downloads/Telegram Desktop/DataExport', brand: '#26A5E4' },
  { key: 'messenger', logo: 'messenger.svg', label: 'Messenger', hint: 'Pasta extraída do "Baixar suas informações" do Facebook (JSON).', placeholder: '~/Downloads/facebook-xxx', brand: '#0866FF' },
  { key: 'macmail', logo: 'mail.svg', label: 'Mail do Mac', hint: 'Vazio = o índice do app Mail deste Mac.', placeholder: '(padrão do app Mail)', brand: '#1A8CFF', mac: true },
  { key: 'maccal', logo: 'calendar.svg', label: 'Agenda do Mac', hint: 'Vazio = o banco do app Calendário deste Mac.', placeholder: '(padrão do app Calendário)', brand: '#FF3B30', mac: true },
  { key: 'calls', logo: 'phone.svg', label: 'Ligações', hint: 'Vazio = o histórico de ligações que o iPhone manda pro Mac.', placeholder: '(padrão do Mac)', brand: '#30B94D', mac: true },
  { key: 'granola', logo: 'granola.png', label: 'Granola', hint: 'Reuniões gravadas no Granola: quem estava em cada uma. Conecta com a sua conta.', placeholder: '', brand: '#B5C24A' },
  { key: 'vcard', logo: 'apple.svg', label: 'Contatos do iPhone', hint: 'Arquivo .vcf (Contatos do Mac → Exportar vCard, com fotos ligadas nos Ajustes) ou pasta com .vcf.', placeholder: '~/Downloads/contatos.vcf', brand: '#8E8E93' },
]

export default function ImportPage() {
  const db = getDb()
  // as do Mac só no Mac; o Outlook só quando o Kith já tem o registro na Microsoft
  const items: HubItem[] = SOURCES.filter((s) => (!s.mac || process.platform === 'darwin') && (s.key !== 'outlook' || outlookReady())).map(({ mac: _mac, ...s }) => {
    const last = db.prepare(`SELECT * FROM source_import WHERE source = ? ORDER BY id DESC LIMIT 1`).get(s.key) as any
    const count = db.prepare(`SELECT count(*) FROM contact WHERE source = ?`).pluck().get(s.key) as number
    return {
      source: s, count, last: last ? { at: last.imported_at, status: last.status, stats: JSON.parse(last.stats_json ?? '{}'), errors: JSON.parse(last.errors_json ?? '[]'), path: last.file_path } : null,
      ...(s.key === 'granola' ? { conn: granolaStatus(db) } : s.key === 'outlook' ? { conn: outlookStatus(db) } : isKeySource(s.key) ? { conn: keyStatus(db, s.key) } : {}),
    }
  })
  const fresh = items.every((i) => !i.last)
  // quantas pessoas aparecem em mais de uma fonte: é o cruzamento que confirma quem é quem
  const cross = db.prepare(`SELECT count(*) FROM contact_stats WHERE (person_id IS NULL OR person_id = contact_id) AND is_self = 0 AND json_array_length(sources) >= 2`).pluck().get() as number
  return (
    <div className="space-y-6">
      <header className="ki-top">
        <div className="label mb-2">kith / importar</div>
        <h1 className="text-title">Importar</h1>
        <p className="ki-top__lead">
          Cada fonte mostra um pedaço de quem você conhece. O Kith cruza todas: a mesma pessoa no WhatsApp, no LinkedIn e na
          agenda vira uma só, e quanto mais fontes, mais certo fica quem é próximo de verdade e quem pode te apresentar.
        </p>
        <p className="ki-top__fine">Tudo fica no seu computador. Os arquivos originais nunca mudam, e reimportar é seguro: nada duplica.</p>
      </header>
      {fresh && (
        <div className="max-w-2xl rounded-lg border border-border-strong bg-stone-50 px-5 py-4 shadow-panel">
          <div className="font-semibold text-ink">Comece por aqui</div>
          <p className="mt-1">
            {process.platform === 'win32'
              // no Windows o WhatsApp entra pelas conversas exportadas no celular (o banco do WhatsApp lá é criptografado)
              ? <>Comece pelo <b>WhatsApp</b>: no celular, exporte as conversas com quem você mais fala e solte aqui. É o que mais mostra quem você conhece de verdade.</>
              : <>Clique no <b>WhatsApp</b>: ele funciona na hora e é o que mais mostra quem você conhece de verdade.</>}
            O LinkedIn, o Instagram e o Google mandam seus dados por email e demoram de algumas horas a alguns dias, então já peça hoje (cada um tem o passo a passo).
          </p>
        </div>
      )}
      <ImportHub items={items} cross={cross} />
    </div>
  )
}
