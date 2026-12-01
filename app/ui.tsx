export function SourceBadge({ source }: { source: string }) {
  return <span className="chip !px-2.5 !py-0.5">{source}</span>
}

export function fmtDate(iso: string | null | undefined) {
  return iso ? new Date(iso).toLocaleDateString('pt-BR') : '—'
}

export function Crumbs({ items }: { items: string[] }) {
  return <div className="label mb-2">{items.map((s, i) => <span key={i}>{i > 0 && <span className="mx-2 text-border-strong">/</span>}{s}</span>)}</div>
}
