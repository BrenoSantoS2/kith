import { getDb } from '@/db'
import { linkedMatches, pendingMatches } from '@/lib/matches'
import MatchReview from './match-review'

export const dynamic = 'force-dynamic'

export default async function MatchesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
  const db = getDb()
  return <MatchReview tab={tab === 'unidos' ? 'unidos' : 'revisar'} pending={pendingMatches(db)} linked={linkedMatches(db)} />
}
