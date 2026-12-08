
// Dados do mapa profissional: setores -> empresas -> pessoas, mais os decisores que você conhece.

export type ProPerson = {
  id: number; name: string; tier: string; photoId: number | null; position: string | null; company: string | null
  companyKey: string | null; seniority: string | null; score: number
}
export type ProCompany = {
  key: string; name: string; sector: string; subsector: string | null; people: number; known: number; close: number
  decisionMakers: number; bestTier: string; score: number; logoFile: string | null; domain: string | null; top: { id: number; name: string; photoId: number | null; tier: string }[]
}
/** key: chave de SECTORS ou 'm:<slug>' para setor escrito à mão */
export type ProSector = { key: string; label: string; people: number; known: number; companies: ProCompany[]; totalCompanies: number }
export type ProModel = {
  sectors: ProSector[]
  decisionMakers: ProPerson[]
  people: Record<number, ProPerson>
  totals: { companies: number; decisionMakers: number; classified: number }
}
