// Classificação profissional local: setor (da empresa), função e senioridade (do cargo).
// Sem IA: dicionário de empresas conhecidas + palavras-chave. Onde errar, o usuário corrige
// o setor da empresa (company_label) e isso vale pra sempre.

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

export const FUNCTIONS = {
  fundador: 'Founder & executivo',
  investimentos: 'Investimentos & M&A',
  engenharia: 'Engenharia & dados',
  produto: 'Produto & design',
  vendas: 'Vendas & BD',
  marketing: 'Marketing & growth',
  financas: 'Finanças & operações',
  juridico: 'Jurídico',
  consultoria: 'Consultoria & estratégia',
  pesquisa: 'Pesquisa & academia',
  pessoas: 'Pessoas & RH',
  outros: 'Outros',
} as const
export type Func = keyof typeof FUNCTIONS

export const SENIORITY = {
  estagio: 'Estudante & estágio',
  junior: 'Analista & júnior',
  pleno: 'Pleno & sênior',
  gestao: 'Gestão',
  diretoria: 'Diretoria & VP',
  clevel: 'C-level, sócio & founder',
} as const
export type Seniority = keyof typeof SENIORITY
/** Quem decide: diretoria pra cima. */
export const DECISION_LEVELS: Seniority[] = ['diretoria', 'clevel']

export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}
/** Casa a palavra/expressão inteira (não "ai" dentro de "mais"). */
function has(text: string, terms: readonly string[]): boolean {
  return terms.some((t) => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text))
}

// Empresas conhecidas (conhecimento geral, não dado seu). Chave casa como expressão no nome.
const KNOWN: [Sector, string | null, string[]][] = [
  ['financas', 'banco', ['btg pactual', 'btg', 'xp inc', 'xp investimentos', 'itau', 'itau unibanco', 'itau bba', 'bradesco', 'bba', 'safra', 'santander', 'banco do brasil', 'caixa economica', 'goldman sachs', 'morgan stanley', 'jp morgan', 'jpmorgan', 'j.p. morgan', 'bank of america', 'bofa', 'citi', 'citigroup', 'citibank', 'ubs', 'credit suisse', 'barclays', 'deutsche bank', 'hsbc', 'bnp paribas', 'lazard', 'evercore', 'seneca evercore', 'moelis', 'moelis & company', 'rothschild', 'perella weinberg', 'centerview', 'pjt partners', 'jefferies', 'houlihan lokey', 'genial investimentos', 'banco modal', 'daycoval', 'banco pine', 'banco inter', 'abc brasil', 'banco abc', 'bv', 'votorantim', 'rb investimentos', 'arma partners', 'igc partners', 'fortezza partners', 'bradesco bbi', 'cm&a', 'center for m&a studies']],
  ['financas', 'gestora', ['vinci', 'vinci compass', 'patria', 'kinea', 'spx', 'verde asset', 'ibiuna', 'kapitalo', 'legacy capital', 'dynamo', 'gavea', 'squadra', 'atmos', 'absolute', 'bahia asset', 'jgp', 'galapagos capital', 'poligono capital', 'prisma capital', 'advent', 'carlyle', 'blackstone', 'kkr', 'apollo', 'warburg pincus', 'gp investments', '3g capital', 'i squared capital', 'cartor capital', 'manati capital', 'shift capital', 'aqua capital', 'aliquest', 'vert capital', 'core capital', 'blackrock', 'canal securitizadora', 'alfa research']],
  ['financas', 'vc', ['kaszek', 'monashees', 'canary', 'valor capital', 'softbank', 'atlantico', 'astella', 'maya capital', 'norte ventures', 'norte vc', 'redpoint', 'a16z', 'andreessen horowitz', 'sequoia', 'accel', 'y combinator', '500 global', 'latitud', 'iporanga', 'mindset ventures', 'bossanova', 'domo invest', 'dealmaker', 'hbs alumni angels', 'angels']],
  ['financas', 'fintech', ['nubank', 'nu', 'creditas', 'ebanx', 'cloudwalk', 'stone', 'pagseguro', 'pagbank', 'c6 bank', 'picpay', 'mercado pago', 'neon', 'brex', 'ramp', 'stripe', 'wise', 'revolut', 'iniciador', 'cielo', 'elo', 'conta simples', 'bankme', 'crebit', 'barte', 'abacatepay', 'acordo certo', 'avenue']],
  ['financas', 'wealth', ['lifetime investimentos', 'index assessoria', 'warren', 'blue3', 'svn', 'family office']],
  ['consultoria', null, ['mckinsey', 'mckinsey & company', 'bcg', 'bcg x', 'boston consulting group', 'bain', 'bain & company', 'accenture', 'deloitte', 'pwc', 'kpmg', 'ey', 'ernst & young', 'oliver wyman', 'falconi', 'roland berger', 'kearney', 'alvarez & marsal', 'capgemini', 'strategy&', 'visagio', 'datagro', 'baker tilly', 'br advice']],
  ['tech', 'bigtech', ['google', 'alphabet', 'meta', 'facebook', 'amazon', 'aws', 'microsoft', 'apple', 'netflix', 'uber', 'nvidia', 'openai', 'anthropic', 'ibm', 'oracle', 'salesforce', 'sap', 'ifood', 'mercado livre', 'mercadolibre', 'totvs', 'vtex', 'rappi', 'quintoandar', 'loft', 'hotmart', 'spotify', 'airbnb', 'tesla', 'tiktok', 'bytedance', 'amd', 'intel', 'deel', 'cursor', 'didi', 'caylent', 'circle', 'happenstance', 'samsung', 'linkedin', 'x', 'twitter']],
  ['tech', 'startup', ['stealth startup', 'stealth', 'hubla', 'teachy', 'nora', 'paperbite', 'kayro', 'core ai', 'stella ai', 'lolla']],
  ['juridico', null, ['pinheiro neto', 'machado meyer', 'mattos filho', 'lefosse', 'tozzini', 'demarest', 'bma', 'barbosa mussnich', 'stocche forbes', 'cescon', 'veirano', 'trench rossi', 'fleichman', 'brigagao', 'de vivo', 'priscila correa da fonseca']],
  ['industria', null, ['ambev', 'natura', 'magazine luiza', 'magalu', 'minerva foods', 'jbs', 'brf', 'vale', 'gerdau', 'cosan', 'suzano', 'embraer', 'weg', 'unilever', 'nestle', 'procter', 'p&g', 'coca-cola', 'mars', 'diageo', 'heineken', "l'oreal", 'loreal', 'super mercado zona sul', 'pax', 'ab inbev', 'red bull', 'bauducco', 'ferrari', 'gpa', 'raia drogasil', 'comexport', 'armac', 'abrasel', 'cia tradicional de comercio']],
  ['imobiliario', null, ['jhsf', 'cyrela', 'mrv', 'even', 'eztec', 'tecnisa', 'brookfield', 'goodman', 'athie wohnrath']],
  ['energia', null, ['you.on energia', 'raizen', 'petrobras', 'enel', 'cpfl', 'eneva', 'comgas', 'engie', 'shell', 'equinor']],
  ['marketing', null, ['globo', 'conde nast', 'espn', 'world surf league', 'agencia trupe', 'mktmix', 'cross networking', 'exame', "harper's bazaar", 'eletromidia', 'bandsports', 'futurebrand', 'creator ads', 'daily trojan']],
  ['educacao', 'universidade', ['insper', 'inteli', 'fgv', 'usp', 'unicamp', 'puc', 'mackenzie', 'espm', 'ibmec', 'harvard', 'stanford', 'mit', 'columbia', 'nyu', 'avenues', 'northeastern', 'belas artes', 'faap', 'einstein', 'estacio', 'cu boulder', 'utfpr']],
  ['educacao', 'entidade', ['brazil conference', 'brazil forum', 'brazil at silicon valley', 'diretorio academico', 'fea.dev', 'agroinsper', 'agropuc']],
  ['publico', null, ['endeavor', 'ypo', 'european commission', 'red cross', 'cruz vermelha', 'amigos de sao francisco', 'abrace']],
]

const COMPANY_RULES: [Sector, string | null, string[]][] = [
  ['juridico', null, ['advogados', 'advocacia', 'law', 'law firm', 'legal', 'attorneys', 'lawyers', 'sociedade de advogados', '& associados', '& associates', 'associados']],
  ['educacao', 'entidade', ['liga', 'junior', 'jr', 'empresa junior', 'student association', 'students', 'estudantes', 'aiesec', 'enactus', 'centro academico', 'atletica', 'brasa', 'club', 'clube', 'society', 'nucleo', 'ligas']],
  ['educacao', 'universidade', ['universidade', 'university', 'college', 'school', 'escola', 'faculdade', 'instituto de ensino', 'business school', 'colegio', 'academy']],
  ['financas', 'vc', ['ventures', 'venture capital', 'vc']],
  ['financas', 'gestora', ['capital', 'asset', 'asset management', 'gestora', 'gestao de recursos', 'investimentos', 'investments', 'equity', 'family office', 'wealth', 'holding', 'holdings', 'fund', 'funds', 'fundos']],
  ['financas', 'banco', ['bank', 'banco', 'securities', 'corretora', 'dtvm', 'partners', 'advisors', 'advisory', 'm&a', 'securitizadora']],
  ['consultoria', null, ['consulting', 'consultoria', 'consultores', 'consultants', 'contabilidade', 'contabil', 'auditoria']],
  ['marketing', null, ['agencia', 'agency', 'media', 'midia', 'comunicacao', 'marketing', 'publicidade', 'produtora', 'studio', 'studios', 'sports', 'esporte', 'esportes', 'entertainment', 'eventos']],
  ['saude', null, ['saude', 'health', 'healthcare', 'hospital', 'clinica', 'pharma', 'farma', 'medical', 'medicina', 'bio', 'biotech']],
  ['imobiliario', null, ['imoveis', 'real estate', 'incorporadora', 'construtora', 'realty', 'properties', 'urbanismo', 'arquitetura', 'arquitetos', 'architects', 'interiores']],
  ['energia', null, ['energia', 'energy', 'solar', 'oil', 'gas', 'petroleo', 'renovaveis', 'infra', 'infraestrutura', 'saneamento', 'mineracao', 'mining', 'minerals', 'engenharia', 'construcoes', 'engineering']],
  ['publico', null, ['governo', 'prefeitura', 'ministerio', 'secretaria', 'camara', 'senado', 'fundacao', 'ong', 'ngo', 'nations', 'instituto']],
  ['industria', null, ['foods', 'alimentos', 'varejo', 'retail', 'industria', 'industrial', 'agro', 'agronegocio', 'motors', 'automotive', 'logistica', 'logistics', 'beverages', 'bebidas', 'fashion', 'moda', 'group', 'grupo', 'sa', 's.a.', 'turismo', 'protein', 'cookies', 'foods', 'implementos', 'comercio']],
  ['tech', null, ['tech', 'technologies', 'technology', 'tecnologia', 'software', 'labs', 'ai', 'digital', 'data', 'cloud', 'app', 'apps', 'platform', 'plataforma', 'io', 'startup', 'saas']],
]

// cargo -> setor, quando a empresa não diz nada
const POSITION_SECTOR: [Sector, string | null, string[]][] = [
  ['financas', 'banco', ['investment banking', 'm&a', 'ecm', 'dcm', 'corporate banking', 'equity research', 'sales & trading', 'trader', 'trading']],
  ['financas', 'gestora', ['private equity', 'asset management', 'portfolio manager', 'credit', 'credito', 'special situations', 'illiquid', 'real estate investments']],
  ['financas', 'vc', ['venture capital', 'vc', 'investor', 'investidor', 'investidora', 'angel investor']],
  ['financas', 'banco', ['analista de investimentos', 'middle office', 'back office', 'investimentos']],
  ['juridico', null, ['advogado', 'advogada', 'juridico', 'lawyer', 'attorney', 'paralegal', 'direito']],
  ['tech', null, ['software engineer', 'developer', 'desenvolvedor', 'engenheiro de software', 'machine learning', 'data scientist', 'ai engineer']],
  ['consultoria', null, ['consultant', 'consultor', 'consultora', 'consulting']],
  ['saude', null, ['doctor', 'medico', 'medica', 'physician', 'enfermeiro', 'enfermeira', 'dentista']],
  ['tech', 'startup', ['founder', 'co-founder', 'cofounder', 'cofundador', 'cofundadora', 'fundador', 'fundadora', 'ceo', 'empreendedor', 'empreendedora']],
  ['tech', null, ['engineering manager', 'ux', 'ai designer', 'penetration tester', 'product manager', 'devops']],
  ['educacao', 'universidade', ['student', 'estudante', 'aluno', 'aluna', 'graduando', 'graduanda', 'scholar', 'austauschsemester', 'exchange', 'research fellow']],
  ['educacao', 'entidade', ['young member', 'organising committee', 'organizing committee', 'committee member']],
  ['marketing', null, ['marketing', 'social media', 'midias sociais', 'conteudo', 'content']],
]

export type Classification = { sector: Sector; subsector: string | null; func: Func; seniority: Seniority | null }

// Empresa júnior, liga, entidade: checa antes das universidades ("Insper Jr." não é o Insper)
const STUDENT_ORG = ['liga', 'jr', 'junior', 'empresa junior', 'student association', 'aiesec', 'enactus', 'centro academico', 'atletica', 'brasa', 'diretorio academico', 'asset']

export function sectorOf(company: string | null, position: string | null): { sector: Sector; subsector: string | null } {
  const c = company ? fold(company) : ''
  if (c) {
    const edu = KNOWN.find(([sector, sub, names]) => sector === 'educacao' && sub === 'universidade' && has(c, names))
    if (has(c, STUDENT_ORG) && (edu || has(c, ['liga', 'jr', 'junior', 'empresa junior', 'aiesec', 'enactus', 'centro academico', 'atletica', 'brasa', 'diretorio academico']))) return { sector: 'educacao', subsector: 'entidade' }
    for (const [sector, sub, names] of KNOWN) if (has(c, names)) return { sector, subsector: sub }
    for (const [sector, sub, words] of COMPANY_RULES) if (has(c, words)) return { sector, subsector: sub }
  }
  const p = position ? fold(position) : ''
  if (p) for (const [sector, sub, words] of POSITION_SECTOR) if (has(p, words)) return { sector, subsector: sub }
  return { sector: 'outros', subsector: null }
}

const FUNC_RULES: [Func, string[]][] = [
  ['fundador', ['founder', 'co-founder', 'cofounder', 'cofundador', 'cofundadora', 'co-fundador', 'fundador', 'fundadora', 'ceo', 'co-ceo', 'owner', 'socio fundador', 'empreendedor', 'empreendedora', 'chief executive']],
  ['investimentos', ['investment', 'investimentos', 'investment banking', 'm&a', 'private equity', 'venture', 'equity research', 'portfolio', 'asset', 'ecm', 'dcm', 'trader', 'trading', 'credit', 'credito', 'special situations', 'fund', 'deal', 'originacao', 'illiquid', 'corporate banking', 'wealth', 'renda variavel', 'renda fixa', 'derivativos', 'derivatives', 'mesa', 'capital solutions', 'securitization', 'securitizacao', 'investor relations', 'ri', 'capital markets', 'mercado de capitais', 'dcm', 'leveraged finance', 'structured']],
  ['engenharia', ['engineer', 'engineering', 'engenheiro', 'engenheira', 'engenharia', 'developer', 'desenvolvedor', 'desenvolvedora', 'software', 'data', 'dados', 'ml', 'machine learning', 'ai', 'cto', 'devops', 'backend', 'frontend', 'fullstack', 'full stack', 'ti', 'it']],
  ['produto', ['product', 'produto', 'design', 'designer', 'ux', 'ui', 'cpo']],
  ['vendas', ['sales', 'vendas', 'comercial', 'business development', 'bd', 'partnerships', 'parcerias', 'account', 'key account', 'revenue', 'cro', 'representante']],
  ['marketing', ['marketing', 'growth', 'brand', 'marca', 'social media', 'midias sociais', 'conteudo', 'content', 'comunicacao', 'cmo', 'performance', 'pr']],
  ['juridico', ['advogado', 'advogada', 'lawyer', 'legal', 'juridico', 'juridica', 'attorney', 'paralegal', 'direito', 'compliance']],
  ['consultoria', ['consultant', 'consultor', 'consultora', 'strategy', 'estrategia', 'strategist']],
  ['financas', ['finance', 'financas', 'financeiro', 'financial', 'controller', 'controladoria', 'fp&a', 'accounting', 'contabil', 'tesouraria', 'treasury', 'cfo', 'operations', 'operacoes', 'coo', 'administrativo', 'administracao']],
  ['pesquisa', ['research', 'researcher', 'pesquisa', 'pesquisador', 'pesquisadora', 'professor', 'professora', 'scientist', 'scientific', 'phd', 'doutorando', 'mestrando', 'scholar', 'teaching']],
  ['pessoas', ['hr', 'rh', 'people', 'pessoas', 'recruit', 'recrutamento', 'talent', 'talentos', 'chro']],
]

const SENIORITY_RULES: [Seniority, string[]][] = [
  ['clevel', ['founder', 'co-founder', 'cofounder', 'cofundador', 'cofundadora', 'fundador', 'fundadora', 'ceo', 'co-ceo', 'cto', 'cfo', 'coo', 'cmo', 'cpo', 'cro', 'chro', 'chief', 'partner', 'socio', 'socia', 'managing partner', 'general partner', 'owner', 'proprietario', 'presidente', 'president', 'board member', 'conselheiro', 'conselheira']],
  ['diretoria', ['director', 'diretor', 'diretora', 'diretoria', 'vp', 'vice president', 'vice-president', 'vice presidente', 'svp', 'evp', 'managing director', 'md', 'superintendente', 'principal']],
  ['gestao', ['manager', 'gerente', 'head', 'lead', 'leader', 'lider', 'coordinator', 'coordenador', 'coordenadora', 'supervisor', 'supervisora', 'gestor', 'gestora']],
  ['estagio', ['intern', 'internship', 'estagio', 'estagiario', 'estagiaria', 'trainee', 'summer', 'student', 'estudante', 'aluno', 'aluna', 'scholar', 'werkstudent', 'membro', 'member', 'embaixador', 'ambassador', 'voluntario', 'voluntaria', 'incoming', 'apprentice', 'jovem aprendiz', 'austauschsemester']],
  ['pleno', ['senior', 'sr', 'specialist', 'especialista', 'pleno', 'associate', 'associado', 'associada', 'vice', 'engineer', 'engenheiro', 'engenheira', 'advogado', 'advogada']],
  ['junior', ['analyst', 'analista', 'junior', 'jr', 'assistant', 'assistente', 'auxiliar']],
]

export function classifyPosition(position: string | null): { func: Func; seniority: Seniority | null } {
  if (!position) return { func: 'outros', seniority: null }
  const p = fold(position)
  const func = FUNC_RULES.find(([, words]) => has(p, words))?.[0] ?? 'outros'
  // "Incoming Investment Banking Analyst" é estagiário; "Partner & AI Engineer" é sócio: ordem importa
  const vice = has(p, ['vice president', 'vice-president', 'vice presidente', 'vice-presidente', 'vp', 'svp', 'evp'])
  const seniority = vice && !has(p, ['founder', 'co-founder', 'fundador', 'ceo', 'partner', 'socio'])
    ? 'diretoria'
    : SENIORITY_RULES.find(([, words]) => has(p, words))?.[0] ?? 'pleno'
  return { func, seniority }
}

export function classify(company: string | null, position: string | null): Classification {
  return { ...sectorOf(company, position), ...classifyPosition(position) }
}
