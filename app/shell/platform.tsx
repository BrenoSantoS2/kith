'use client'
// Em que computador o Kith está rodando. O servidor roda na própria máquina da pessoa, então o process.platform dele
// é o do usuário: o layout passa pra cá, e os textos dizem "Mac" ou "computador" (Windows) sem divergir entre o
// que o servidor desenha e o que o navegador hidrata.
import { createContext, useContext, type ReactNode } from 'react'

export type Os = 'mac' | 'windows'
const PlatformContext = createContext<Os>('mac')

export function PlatformProvider({ os, children }: { os: Os; children: ReactNode }) {
  return <PlatformContext.Provider value={os}>{children}</PlatformContext.Provider>
}

export const useOs = () => useContext(PlatformContext)
/** "Mac" no Mac, "computador" no Windows: "fica só no seu Mac" / "fica só no seu computador". */
export const useDevice = () => (useContext(PlatformContext) === 'windows' ? 'computador' : 'Mac')
