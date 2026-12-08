import { redirect } from 'next/navigation'

/** Começa pelo mapa; vazio, ele mesmo leva a Minha rede. */
export default function Home() {
  redirect('/map')
}
