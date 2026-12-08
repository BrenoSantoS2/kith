// Vocabulário do mapa: camadas de proximidade e setores. Sem banco, só constantes.

export type Tier = 'proximo' | 'conhecido' | 'periferia'

export const SECTORS = {
  financas: 'Mercado financeiro',
  tech: 'Tecnologia & startups',
  consultoria: 'Consultoria',
  juridico: 'Jurídico',
  educacao: 'Educação & estudantes',
  industria: 'Indústria, varejo & consumo',
  marketing: 'Mídia, marketing & esportes',
  imobiliario: 'Imobiliário',
  energia: 'Energia & infraestrutura',
  saude: 'Saúde',
  publico: 'Setor público & 3º setor',
  outros: 'Outros',
} as const
export type Sector = keyof typeof SECTORS

export const SUBSECTORS: Record<string, string> = {
  banco: 'Bancos & IB', gestora: 'Gestoras & PE', vc: 'Venture capital', fintech: 'Fintechs', wealth: 'Assessoria & wealth',
  bigtech: 'Big tech', startup: 'Startups', universidade: 'Universidades & escolas', entidade: 'Ligas & entidades estudantis',
}

/** Quem decide: diretoria pra cima. */
export const DECISION_LEVELS = ['diretoria', 'clevel'] as const
