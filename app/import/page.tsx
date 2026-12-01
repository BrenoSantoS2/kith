import { getDb } from '@/db'
import ImportCard, { type Source } from './import-card'

export const dynamic = 'force-dynamic'

const SOURCES: Source[] = [
  { key: 'whatsapp', logo: 'whatsapp.svg', label: 'WhatsApp', hint: 'Vazio = ChatStorage do WhatsApp Desktop. Ou caminho de um .zip/_chat.txt exportado.', placeholder: '(padrão do WhatsApp Desktop)', brand: '#25D366' },
  { key: 'linkedin', logo: 'linkedin.svg', label: 'LinkedIn', hint: 'Pasta extraída do export (Connections.csv, messages.csv).', placeholder: '~/Downloads/Basic_LinkedInDataExport', brand: '#0A66C2' },
  { key: 'instagram', logo: 'instagram.svg', label: 'Instagram', hint: 'Pasta extraída do export em JSON.', placeholder: '~/Downloads/instagram-xxx', brand: '#E1306C' },
  { key: 'google', logo: 'google.svg', label: 'Google', hint: 'Pasta extraída do Takeout: Contatos, Agenda e Gmail. Do Gmail só lê remetente, destinatários e data.', placeholder: '~/Downloads/Takeout', brand: '#4285F4' },
  { key: 'vcard', logo: 'apple.svg', label: 'Contatos do iPhone', hint: 'Arquivo .vcf (Contatos do Mac → Exportar vCard, com fotos ligadas nos Ajustes) ou pasta com .vcf.', placeholder: '~/Downloads/contatos.vcf', brand: '#8E8E93' },
]

export default function ImportPage() {
  const db = getDb()
  return (
    <div className="space-y-6">
      <div>
        <div className="label mb-2">kith / importar</div>
        <h1 className="text-title">Importar</h1>
        <p className="mt-1 max-w-2xl">Os arquivos originais nunca são modificados. Tudo fica no seu computador; reimportar é seguro, nada duplica.</p>
      </div>
      <div className="grid auto-rows-fr gap-4 md:grid-cols-2">
      {SOURCES.map((s) => {
        const last = db.prepare(`SELECT * FROM source_import WHERE source = ? ORDER BY id DESC LIMIT 1`).get(s.key) as any
        const n = db.prepare(`SELECT count(*) FROM contact WHERE source = ?`).pluck().get(s.key) as number
        return <ImportCard key={s.key} source={s} count={n} last={last ? { at: last.imported_at, status: last.status, stats: JSON.parse(last.stats_json ?? '{}'), errors: JSON.parse(last.errors_json ?? '[]'), path: last.file_path } : null} />
      })}
      </div>
    </div>
  )
}
