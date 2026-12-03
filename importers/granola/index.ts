import { importMeetingSnapshot, type MeetingSnapshot } from '../shared/meetings'

// Granola (notas de reunião): o app busca as reuniões pelo MCP do Granola (lib/granola/sync.ts) e importa o retrato
// como as outras ferramentas de reunião (importers/shared/meetings.ts).
export type GranolaSnapshot = MeetingSnapshot
export const importGranola = importMeetingSnapshot
