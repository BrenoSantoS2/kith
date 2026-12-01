import { redirect } from 'next/navigation'

/** A lista de pessoas virou a visão Lista do mapa. */
export default function Home() {
  redirect('/map')
}
