// Configuração do Capacitor para o Mister Brasil.
// Arquivo .js (em vez de .ts) para o Capacitor CLI não exigir TypeScript instalado.
const config = {
  appId: 'com.everton.misterbrasil',
  appName: 'Mister Brasil',
  webDir: 'www',
  backgroundColor: '#0f1114',
  server: {
    androidScheme: 'https',
  },
};

module.exports = config;
