// Ponte mínima entre a página e o app de Mac. Expõe só uma função: o caminho real de um arquivo
// arrastado pra janela (tela de Importar), pra o Kith ler o export no lugar, sem copiar.
const { contextBridge, webUtils } = require('electron')

contextBridge.exposeInMainWorld('kithDesktop', {
  pathForFile: (file) => webUtils.getPathForFile(file),
})
