// Script do <head>, roda antes da pintura. Fica fora do theme.tsx de propósito: o layout é server component,
// e uma constante importada de um módulo 'use client' chega como referência de cliente, não como o texto.
export const THEME_KEY = 'kith.theme'

/** Tema salvo (ou do sistema): evita piscar branco no escuro. */
const THEME = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');var d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'}catch(e){}})()`

/** Dentro do app de Mac (desktop/main.cjs marca o user agent): abre espaço pros botões da janela. */
const DESKTOP = `navigator.userAgent.indexOf('KithDesktop/')>-1&&(document.documentElement.dataset.desktop='')`

export const BOOT_SCRIPT = `${THEME};${DESKTOP}`
