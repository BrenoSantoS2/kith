import { describe, expect, it } from 'vitest'
import { classify, classifyPosition, sectorOf } from './classify'

describe('setor', () => {
  it('empresas conhecidas', () => {
    expect(sectorOf('BTG Pactual', null)).toEqual({ sector: 'financas', subsector: 'banco' })
    expect(sectorOf('Moelis & Company', null)).toEqual({ sector: 'financas', subsector: 'banco' })
    expect(sectorOf('Kaszek', null)).toEqual({ sector: 'financas', subsector: 'vc' })
    expect(sectorOf('Pinheiro Neto Advogados', null).sector).toBe('juridico')
    expect(sectorOf('McKinsey & Company', null).sector).toBe('consultoria')
  })
  it('entidade estudantil antes da universidade', () => {
    expect(sectorOf('Insper Jr.', null)).toEqual({ sector: 'educacao', subsector: 'entidade' })
    expect(sectorOf('Insper', null)).toEqual({ sector: 'educacao', subsector: 'universidade' })
    expect(sectorOf('LEI - Liga de Empreendedorismo Inteli', null)).toEqual({ sector: 'educacao', subsector: 'entidade' })
  })
  it('palavra inteira: "ai" não casa com "mais"', () => {
    expect(sectorOf('Mais Saúde', null).sector).toBe('saude')
    expect(sectorOf('Inner AI', null).sector).toBe('tech')
  })
  it('sem empresa, o cargo decide; founder de empresa desconhecida = startup', () => {
    expect(sectorOf(null, 'Investment Banking Analyst').sector).toBe('financas')
    expect(sectorOf('Springs Co', 'COO & Co-Founder')).toEqual({ sector: 'tech', subsector: 'startup' })
    expect(sectorOf('Xyzzy', 'Intern').sector).toBe('outros')
  })
})

describe('função e senioridade', () => {
  it.each([
    ['Investment Banking Summer Intern', 'investimentos', 'estagio'],
    ['Incoming Investment Banking Analyst', 'investimentos', 'estagio'],
    ['Co-founder and CEO', 'fundador', 'clevel'],
    ['Partner & AI Engineer', 'engenharia', 'clevel'],
    ['Head de TI', 'engenharia', 'gestao'],
    ['Diretor executivo', 'outros', 'diretoria'],
    ['Analista de PR e Branding', 'marketing', 'junior'],
    ['Advogada', 'juridico', 'pleno'],
    ['Business Development Manager', 'vendas', 'gestao'],
    ['Analista II - Mesa Ativos e Derivativos', 'investimentos', 'junior'],
  ])('%s', (pos, func, sen) => expect(classifyPosition(pos)).toEqual({ func, seniority: sen }))
  it('sem cargo', () => expect(classifyPosition(null)).toEqual({ func: 'outros', seniority: null }))
  it('classify junta tudo', () => expect(classify('Goldman Sachs', 'Vice President')).toMatchObject({ sector: 'financas', func: 'outros', seniority: 'diretoria' }))
})
