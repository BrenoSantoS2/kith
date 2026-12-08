// Contrato de /api/network. Tipos locais: o backend paralelo não é importado daqui.

export type PersonInput = {
  name?: string
  linkedinUrl?: string | null
  company?: string | null
  role?: string | null
  experience?: string | null
  networkSize?: string | null
  capitalAccess?: string | null
  closeness?: string | null
  sectors?: string[]
  circles?: string[]
  relationshipTypes?: string[]
  notes?: string | null
  nextContactAt?: string | null
}

export type Person = {
  id: number
  name: string
  linkedinUrl: string | null
  company: string | null
  role: string | null
  experience: string | null
  networkSize: string | null
  capitalAccess: string | null
  closeness: string | null
  sectors: string[]
  circles: string[]
  relationshipTypes: string[]
  notes: string | null
  nextContactAt: string | null
  lastContactAt: string | null
}

export type Interaction = {
  id: number
  date: string
  note: string
}
