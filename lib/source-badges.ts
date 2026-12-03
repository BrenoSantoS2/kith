// Logo + nome de cada fonte de um contato (Google se divide em Gmail/Agenda/Contatos pela origem).
export type SourceBadge = { key: string; label: string; logo: string }

const BY_SOURCE: Record<string, SourceBadge> = {
  whatsapp: { key: 'whatsapp', label: 'WhatsApp', logo: 'whatsapp.svg' },
  linkedin: { key: 'linkedin', label: 'LinkedIn', logo: 'linkedin.svg' },
  instagram: { key: 'instagram', label: 'Instagram', logo: 'instagram.svg' },
  vcard: { key: 'vcard', label: 'Contatos do iPhone', logo: 'apple.svg' },
  granola: { key: 'granola', label: 'Granola', logo: 'granola.png' },
  imessage: { key: 'imessage', label: 'iMessage', logo: 'messages.png' },
  calls: { key: 'calls', label: 'Ligações', logo: 'phone.png' },
  telegram: { key: 'telegram', label: 'Telegram', logo: 'telegram.svg' },
  messenger: { key: 'messenger', label: 'Messenger', logo: 'messenger.svg' },
  macmail: { key: 'macmail', label: 'Mail do Mac', logo: 'mail.png' },
  fireflies: { key: 'fireflies', label: 'Fireflies', logo: 'fireflies.png' },
  fathom: { key: 'fathom', label: 'Fathom', logo: 'fathom.png' },
  outlook: { key: 'outlook', label: 'Outlook', logo: 'outlook.png' },
  maccal: { key: 'maccal', label: 'Agenda do Mac', logo: 'calendar.png' },
  agenda: { key: 'agenda', label: 'Agenda do celular', logo: 'contacts.svg' },
}
const GOOGLE: Record<string, SourceBadge> = {
  gmail: { key: 'gmail', label: 'Gmail', logo: 'gmail.svg' },
  calendar: { key: 'calendar', label: 'Google Agenda', logo: 'google-calendar.svg' },
  contacts: { key: 'google', label: 'Contatos do Google', logo: 'google.svg' },
}

export function badgeFor(source: string, origin?: unknown): SourceBadge {
  if (source === 'vcard' && origin === 'instagram_sync') return BY_SOURCE.agenda
  if (source === 'google') return GOOGLE[String(origin)] ?? { key: 'google', label: 'Google', logo: 'google.svg' }
  return BY_SOURCE[source] ?? { key: source, label: source, logo: '' }
}
