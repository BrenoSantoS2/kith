import { getDb } from '@/db'
import { granolaStatus } from '@/lib/granola/mcp'
import type { Source } from './import-card'
import ImportHub, { type HubItem } from './import-hub'

export const dynamic = 'force-dynamic'

const SOURCES: Source[] = [
  { key: 'whatsapp', logo: 'whatsapp.svg', label: 'WhatsApp', hint: 'Vazio = ChatStorage do WhatsApp Desktop. Ou caminho de um .zip/_chat.txt exportado.', placeholder: '(padrão do WhatsApp Desktop)', brand: '#25D366' },
  { key: 'linkedin', logo: 'linkedin.svg', label: 'LinkedIn', hint: 'Pasta extraída do export (Connections.csv, messages.csv).', placeholder: '~/Downloads/Basic_LinkedInDataExport', brand: '#0A66C2' },
  { key: 'instagram', logo: 'instagram.svg', label: 'Instagram', hint: 'Pasta extraída do export em JSON.', placeholder: '~/Downloads/instagram-xxx', brand: '#E1306C' },
  { key: 'google', logo: 'google.svg', label: 'Google', hint: 'Pasta extraída do Takeout: Contatos, Agenda e Gmail. Do Gmail só lê remetente, destinatários e data.', placeholder: '~/Downloads/Takeout', brand: '#4285F4' },
  { key: 'granola', logo: 'granola.png', label: 'Granola', hint: 'Reuniões gravadas no Granola: quem estava em cada uma. Conecta com a sua conta.', placeholder: '', brand: '#B5C24A' },
  { key: 'vcard', logo: 'apple.svg', label: 'Contatos do iPhone', hint: 'Arquivo .vcf (Contatos do Mac → Exportar vCard, com fotos ligadas nos Ajustes) ou pasta com .vcf.', placeholder: '~/Downloads/contatos.vcf', brand: '#8E8E93' },
]

export default function ImportPage() {
  const db = getDb()
  const items: HubItem[] = SOURCES.map((s) => {
    const last = db.prepare(`SELECT * FROM source_import WHERE source = ? ORDER BY id DESC LIMIT 1`).get(s.key) as any
    const count = db.prepare(`SELECT count(*) FROM contact WHERE source = ?`).pluck().get(s.key) as number
    return {
      source: s, count, last: last ? { at: last.imported_at, status: last.status, stats: JSON.parse(last.stats_json ?? '{}'), errors: JSON.parse(last.errors_json ?? '[]'), path: last.file_path } : null,
      ...(s.key === 'granola' ? { conn: granolaStatus(db) } : {}),
    }
  })
  const fresh = items.every((i) => !i.last)
  return (
    <div className="space-y-6">
      <div>
        <div className="label mb-2">kith / importar</div>
        <h1 className="text-title">Importar</h1>
        <p className="mt-1 max-w-2xl">Os arquivos originais nunca são modificados. Tudo fica no seu computador; reimportar é seguro, nada duplica.</p>
      </div>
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
      <ImportHub items={items} />
    </div>
  )
}
