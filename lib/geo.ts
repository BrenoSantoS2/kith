import { parsePhoneNumberFromString } from 'libphonenumber-js'

// Onde a pessoa está, pelo telefone: DDD no Brasil, código de área nos EUA/Canadá, país no resto.
// Tudo local (tabela abaixo), sem API de geocoding. É aproximado: o DDD diz de onde é o número.

export type Place = { key: string; city: string; region: string | null; country: string; lat: number; lng: number; precise: boolean }

// DDD -> [cidade principal, UF, lat, lng]
const DDD: Record<string, [string, string, number, number]> = {
  '11': ['São Paulo', 'SP', -23.55, -46.63], '12': ['São José dos Campos', 'SP', -23.18, -45.88], '13': ['Santos', 'SP', -23.96, -46.33],
  '14': ['Bauru', 'SP', -22.31, -49.06], '15': ['Sorocaba', 'SP', -23.5, -47.45], '16': ['Ribeirão Preto', 'SP', -21.18, -47.81],
  '17': ['São José do Rio Preto', 'SP', -20.81, -49.38], '18': ['Presidente Prudente', 'SP', -22.12, -51.39], '19': ['Campinas', 'SP', -22.91, -47.06],
  '21': ['Rio de Janeiro', 'RJ', -22.91, -43.17], '22': ['Campos dos Goytacazes', 'RJ', -21.75, -41.32], '24': ['Petrópolis', 'RJ', -22.51, -43.18],
  '27': ['Vitória', 'ES', -20.32, -40.34], '28': ['Cachoeiro de Itapemirim', 'ES', -20.85, -41.11],
  '31': ['Belo Horizonte', 'MG', -19.92, -43.94], '32': ['Juiz de Fora', 'MG', -21.76, -43.35], '33': ['Governador Valadares', 'MG', -18.85, -41.95],
  '34': ['Uberlândia', 'MG', -18.92, -48.28], '35': ['Poços de Caldas', 'MG', -21.79, -46.56], '37': ['Divinópolis', 'MG', -20.14, -44.89],
  '38': ['Montes Claros', 'MG', -16.73, -43.86],
  '41': ['Curitiba', 'PR', -25.43, -49.27], '42': ['Ponta Grossa', 'PR', -25.09, -50.16], '43': ['Londrina', 'PR', -23.31, -51.16],
  '44': ['Maringá', 'PR', -23.42, -51.94], '45': ['Cascavel', 'PR', -24.96, -53.46], '46': ['Pato Branco', 'PR', -26.23, -52.67],
  '47': ['Joinville', 'SC', -26.3, -48.85], '48': ['Florianópolis', 'SC', -27.6, -48.55], '49': ['Chapecó', 'SC', -27.1, -52.62],
  '51': ['Porto Alegre', 'RS', -30.03, -51.23], '53': ['Pelotas', 'RS', -31.77, -52.34], '54': ['Caxias do Sul', 'RS', -29.17, -51.18],
  '55': ['Santa Maria', 'RS', -29.69, -53.81],
  '61': ['Brasília', 'DF', -15.79, -47.88], '62': ['Goiânia', 'GO', -16.69, -49.26], '63': ['Palmas', 'TO', -10.18, -48.33],
  '64': ['Rio Verde', 'GO', -17.79, -50.92], '65': ['Cuiabá', 'MT', -15.6, -56.1], '66': ['Rondonópolis', 'MT', -16.47, -54.64],
  '67': ['Campo Grande', 'MS', -20.47, -54.62], '68': ['Rio Branco', 'AC', -9.97, -67.81], '69': ['Porto Velho', 'RO', -8.76, -63.9],
  '71': ['Salvador', 'BA', -12.97, -38.5], '73': ['Ilhéus', 'BA', -14.79, -39.05], '74': ['Juazeiro', 'BA', -9.41, -40.5],
  '75': ['Feira de Santana', 'BA', -12.27, -38.97], '77': ['Vitória da Conquista', 'BA', -14.86, -40.84], '79': ['Aracaju', 'SE', -10.91, -37.07],
  '81': ['Recife', 'PE', -8.05, -34.88], '82': ['Maceió', 'AL', -9.67, -35.74], '83': ['João Pessoa', 'PB', -7.12, -34.86],
  '84': ['Natal', 'RN', -5.79, -35.21], '85': ['Fortaleza', 'CE', -3.73, -38.53], '86': ['Teresina', 'PI', -5.09, -42.8],
  '87': ['Petrolina', 'PE', -9.39, -40.5], '88': ['Juazeiro do Norte', 'CE', -7.21, -39.32], '89': ['Picos', 'PI', -7.08, -41.47],
  '91': ['Belém', 'PA', -1.46, -48.5], '92': ['Manaus', 'AM', -3.12, -60.02], '93': ['Santarém', 'PA', -2.44, -54.71],
  '94': ['Marabá', 'PA', -5.37, -49.12], '95': ['Boa Vista', 'RR', 2.82, -60.67], '96': ['Macapá', 'AP', 0.03, -51.07],
  '97': ['Tefé', 'AM', -3.35, -64.71], '98': ['São Luís', 'MA', -2.53, -44.3], '99': ['Imperatriz', 'MA', -5.52, -47.47],
}

// EUA/Canadá: códigos de área das metrópoles (o resto cai no país)
const NANP: [string[], string, string, number, number][] = [
  [['212', '646', '917', '347', '718', '332', '929', '516', '914'], 'Nova York', 'NY', 40.71, -74.0],
  [['415', '628'], 'São Francisco', 'CA', 37.77, -122.42], [['650'], 'Palo Alto', 'CA', 37.44, -122.14], [['408', '669'], 'San Jose', 'CA', 37.34, -121.89],
  [['510', '341'], 'Oakland', 'CA', 37.8, -122.27], [['213', '310', '323', '424', '818', '626', '747'], 'Los Angeles', 'CA', 34.05, -118.24],
  [['619', '858'], 'San Diego', 'CA', 32.72, -117.16], [['305', '786', '954', '561'], 'Miami', 'FL', 25.76, -80.19], [['407', '321'], 'Orlando', 'FL', 28.54, -81.38],
  [['617', '857', '781', '339'], 'Boston', 'MA', 42.36, -71.06], [['312', '773', '872'], 'Chicago', 'IL', 41.88, -87.63],
  [['202'], 'Washington', 'DC', 38.9, -77.04], [['206', '425'], 'Seattle', 'WA', 47.61, -122.33], [['512', '737'], 'Austin', 'TX', 30.27, -97.74],
  [['713', '832', '281'], 'Houston', 'TX', 29.76, -95.37], [['214', '469', '972'], 'Dallas', 'TX', 32.78, -96.8], [['404', '470', '678'], 'Atlanta', 'GA', 33.75, -84.39],
  [['303', '720'], 'Denver', 'CO', 39.74, -104.99], [['702'], 'Las Vegas', 'NV', 36.17, -115.14], [['215', '267'], 'Filadélfia', 'PA', 39.95, -75.17],
  [['203', '475'], 'New Haven', 'CT', 41.31, -72.92], [['201', '551', '973'], 'Nova Jersey', 'NJ', 40.73, -74.17],
  [['416', '647', '437'], 'Toronto', 'ON', 43.65, -79.38], [['514', '438'], 'Montreal', 'QC', 45.5, -73.57], [['604', '778'], 'Vancouver', 'BC', 49.28, -123.12],
]
const NANP_BY = new Map(NANP.flatMap(([codes, city, region, lat, lng]) => codes.map((c) => [c, { city, region, lat, lng }] as const)))

// país -> [nome, lat, lng] (maior cidade, pra cair em terra)
const COUNTRY: Record<string, [string, number, number]> = {
  BR: ['Brasil', -15.79, -47.88], US: ['EUA', 39.5, -98.35], CA: ['Canadá', 45.42, -75.7], MX: ['México', 19.43, -99.13],
  AR: ['Argentina', -34.6, -58.38], CL: ['Chile', -33.45, -70.67], CO: ['Colômbia', 4.71, -74.07], PE: ['Peru', -12.05, -77.04],
  UY: ['Uruguai', -34.9, -56.16], PY: ['Paraguai', -25.26, -57.58], BO: ['Bolívia', -16.5, -68.15], EC: ['Equador', -0.18, -78.47],
  VE: ['Venezuela', 10.48, -66.9], PA: ['Panamá', 8.98, -79.52], CR: ['Costa Rica', 9.93, -84.08], DO: ['Rep. Dominicana', 18.49, -69.93],
  PT: ['Portugal', 38.72, -9.14], ES: ['Espanha', 40.42, -3.7], FR: ['França', 48.86, 2.35], GB: ['Reino Unido', 51.51, -0.13],
  IE: ['Irlanda', 53.35, -6.26], DE: ['Alemanha', 52.52, 13.4], IT: ['Itália', 41.9, 12.5], NL: ['Holanda', 52.37, 4.9],
  BE: ['Bélgica', 50.85, 4.35], LU: ['Luxemburgo', 49.61, 6.13], CH: ['Suíça', 47.38, 8.54], AT: ['Áustria', 48.21, 16.37],
  SE: ['Suécia', 59.33, 18.07], NO: ['Noruega', 59.91, 10.75], DK: ['Dinamarca', 55.68, 12.57], FI: ['Finlândia', 60.17, 24.94],
  PL: ['Polônia', 52.23, 21.01], CZ: ['Tchéquia', 50.08, 14.44], GR: ['Grécia', 37.98, 23.73], HU: ['Hungria', 47.5, 19.04],
  RO: ['Romênia', 44.43, 26.1], UA: ['Ucrânia', 50.45, 30.52], RU: ['Rússia', 55.76, 37.62], TR: ['Turquia', 41.01, 28.98],
  IL: ['Israel', 32.09, 34.78], AE: ['Emirados Árabes', 25.2, 55.27], SA: ['Arábia Saudita', 24.71, 46.68], QA: ['Catar', 25.29, 51.53],
  EG: ['Egito', 30.04, 31.24], MA: ['Marrocos', 33.57, -7.59], ZA: ['África do Sul', -26.2, 28.05], NG: ['Nigéria', 6.52, 3.38],
  KE: ['Quênia', -1.29, 36.82], AO: ['Angola', -8.84, 13.23], MZ: ['Moçambique', -25.97, 32.57],
  IN: ['Índia', 19.08, 72.88], CN: ['China', 31.23, 121.47], HK: ['Hong Kong', 22.32, 114.17], TW: ['Taiwan', 25.03, 121.57],
  JP: ['Japão', 35.68, 139.69], KR: ['Coreia do Sul', 37.57, 126.98], SG: ['Singapura', 1.35, 103.82], TH: ['Tailândia', 13.76, 100.5],
  ID: ['Indonésia', -6.21, 106.85], PH: ['Filipinas', 14.6, 120.98], VN: ['Vietnã', 10.82, 106.63], MY: ['Malásia', 3.14, 101.69],
  AU: ['Austrália', -33.87, 151.21], NZ: ['Nova Zelândia', -36.85, 174.76],
}

export function placeForPhone(e164: string | null | undefined): Place | null {
  if (!e164) return null
  const p = parsePhoneNumberFromString(e164.startsWith('+') ? e164 : `+${e164}`)
  if (!p?.country) return null
  const nat = p.nationalNumber
  if (p.country === 'BR') {
    const d = DDD[nat.slice(0, 2)]
    if (d) return { key: `BR:${nat.slice(0, 2)}`, city: d[0], region: d[1], country: 'Brasil', lat: d[2], lng: d[3], precise: true }
  }
  if (p.country === 'US' || p.country === 'CA') {
    const a = NANP_BY.get(nat.slice(0, 3))
    if (a) return { key: `${p.country}:${a.city}`, city: a.city, region: a.region, country: COUNTRY[p.country][0], lat: a.lat, lng: a.lng, precise: true }
  }
  const c = COUNTRY[p.country]
  if (!c) return null
  return { key: p.country, city: c[0], region: null, country: c[0], lat: c[1], lng: c[2], precise: false }
}
