import Papa from 'papaparse'
import { getDb } from '@/db'
import { listContacts, parseParams } from '@/lib/queries'

export const dynamic = 'force-dynamic'

export function GET(req: Request) {
  const { rows } = listContacts(getDb(), { ...parseParams(new URL(req.url).searchParams), limit: -1, offset: 0 })
  const csv = Papa.unparse(rows.map((r) => ({
    nome: r.display_name, camada: r.tier, setor: r.sector, funcao: r.func, nivel: r.seniority, circulos: r.circles ? (JSON.parse(r.circles) as string[]).join(' | ') : '', fonte: r.source, telefones: r.phones, emails: r.emails, instagram: r.handle,
    empresa: r.company, cargo: r.position, mensagens: r.msg_total, enviadas: r.msg_out,
    ultima_interacao: r.last_interaction, grupos_em_comum: r.group_count,
  })))
  return new Response('﻿' + csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="kith.csv"' },
  })
}
