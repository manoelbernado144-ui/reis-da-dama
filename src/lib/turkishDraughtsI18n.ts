export type TurkishLocale = 'pt' | 'en' | 'tr' | 'es';
export type TurkishCurrency = 'BRL' | 'USD' | 'TRY';

export interface LocaleConfig {
  locale: TurkishLocale;
  currency: TurkishCurrency;
  countryCode: string;
  flag: string;
  shortLabel: string;
  label: string;
  minStake: number;
  quickStakes: readonly number[];
}

export const TURKISH_LOCALE_CONFIGS: Record<TurkishLocale, LocaleConfig> = {
  pt: {
    locale: 'pt',
    currency: 'BRL',
    countryCode: 'BR',
    flag: '🇧🇷',
    shortLabel: 'PT · R$',
    label: 'Português (BRL)',
    minStake: 3.0,
    quickStakes: [3, 5, 10, 25, 50, 100],
  },
  en: {
    locale: 'en',
    currency: 'USD',
    countryCode: 'US',
    flag: '🇺🇸',
    shortLabel: 'EN · $',
    label: 'English (USD)',
    minStake: 5.0,
    quickStakes: [5, 10, 20, 50, 100],
  },
  tr: {
    locale: 'tr',
    currency: 'TRY',
    countryCode: 'TR',
    flag: '🇹🇷',
    shortLabel: 'TR · ₺',
    label: 'Türkçe (TRY)',
    minStake: 175.0,
    quickStakes: [175, 250, 500, 1000, 2500],
  },
  es: {
    locale: 'es',
    currency: 'USD',
    countryCode: 'ES',
    flag: '🇪🇸',
    shortLabel: 'ES · $',
    label: 'Español (USD)',
    minStake: 5.0,
    quickStakes: [5, 10, 20, 50, 100],
  },
};

export function countryCodeToFlag(code?: string | null): string {
  const up = String(code || 'BR').trim().toUpperCase();
  const map: Record<string, string> = {
    BR: '🇧🇷',
    US: '🇺🇸',
    TR: '🇹🇷',
    ES: '🇪🇸',
    PT: '🇵🇹',
    AR: '🇦🇷',
    MX: '🇲🇽',
    GB: '🇬🇧',
    DE: '🇩🇪',
    FR: '🇫🇷',
    IT: '🇮🇹',
    INTL: '🌍',
  };
  return map[up] || '🌍';
}

export function formatTurkishMoney(amount: number, currency: TurkishCurrency): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (currency === 'BRL') {
    return `R$ ${safe.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (currency === 'TRY') {
    return `₺ ${safe.toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `$ ${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface TurkishUiCopy {
  title: string;
  subtitle: string;
  backToHub: string;
  walletBalance: string;
  recharge: string;
  rulesButton: string;
  soundOn: string;
  soundOff: string;
  createMatchTitle: string;
  createMatchDesc: string;
  entryStakeLabel: string;
  minEntryNotice: string;
  winnerPrizeLabel: string;
  createRoomCta: string;
  creatingRoom: string;
  practiceAiCta: string;
  openRoomsTitle: string;
  refresh: string;
  noOpenRooms: string;
  joinMatchCta: string;
  waitingOpponent: string;
  waitingOpponentDesc: string;
  cancelAndRefund: string;
  yourTurn: string;
  opponentTurn: string;
  aiThinking: string;
  mandatoryCapture: string;
  chainContinue: string;
  majorityRuleTag: string;
  whiteSide: string;
  blackSide: string;
  piecesLeft: string;
  kingsCount: string;
  capturedLabel: string;
  resign: string;
  playAgain: string;
  backToLobby: string;
  victoryTitle: string;
  defeatTitle: string;
  payoutCredited: string;
  reasonAllCaptured: string;
  reasonBlocked: string;
  reasonKingVsMan: string;
  reasonTimeout: string;
  reasonResign: string;
  insufficientBalance: string;
  minStakeError: string;
  rulesModalTitle: string;
  rulesList: string[];
  close: string;
}

export const TURKISH_COPY: Record<TurkishLocale, TurkishUiCopy> = {
  pt: {
    title: 'Damas Turcas · Türk Daması',
    subtitle: 'Tabuleiro monocromático 8×8 · Regras oficiais com Lei da Maioria',
    backToHub: 'Voltar',
    walletBalance: 'Saldo',
    recharge: 'Recarregar',
    rulesButton: 'Regras',
    soundOn: 'Som ligado',
    soundOff: 'Som mudo',
    createMatchTitle: 'Criar Mesa Online',
    createMatchDesc: 'Entrada mínima obrigatória de R$ 3,00 (BRL) ou $ 5.00 (USD). Vencedor leva 90% do pote.',
    entryStakeLabel: 'Valor da Entrada',
    minEntryNotice: 'Mínimo: R$ 3,00 (BRL) · $ 5.00 (USD) · ₺ 175,00 (TRY)',
    winnerPrizeLabel: 'Prêmio do vencedor (90%)',
    createRoomCta: 'Criar Sala & Aguardar',
    creatingRoom: 'Criando sala...',
    practiceAiCta: 'Jogar vs IA (Treino Livre)',
    openRoomsTitle: 'Mesas Abertas em Tempo Real',
    refresh: 'Atualizar',
    noOpenRooms: 'Nenhuma mesa aberta agora. Crie uma mesa ou treine contra a IA oficial de Türk Daması.',
    joinMatchCta: 'Entrar na Mesa',
    waitingOpponent: 'Aguardando adversário entrar na mesa...',
    waitingOpponentDesc: 'Assim que outro jogador aceitar a aposta, a partida começa automaticamente em tempo real.',
    cancelAndRefund: 'Cancelar Mesa & Estornar',
    yourTurn: 'Sua vez de jogar',
    opponentTurn: 'Vez do adversário',
    aiThinking: 'IA calculando jogada...',
    mandatoryCapture: 'Captura obrigatória (Lei da Maioria)',
    chainContinue: 'Continue a captura em cadeia com a mesma peça',
    majorityRuleTag: 'Maioria',
    whiteSide: 'Marfim (Brancas)',
    blackSide: 'Ébano (Pretas)',
    piecesLeft: 'Peças',
    kingsCount: 'Damas',
    capturedLabel: 'Capturadas',
    resign: 'Desistir',
    playAgain: 'Jogar Novamente',
    backToLobby: 'Voltar ao Lobby',
    victoryTitle: 'Vitória no Tabuleiro!',
    defeatTitle: 'Fim de Partida',
    payoutCredited: 'Prêmio creditado no saldo!',
    reasonAllCaptured: 'Todas as peças do adversário foram capturadas.',
    reasonBlocked: 'Adversário sem nenhum movimento legal disponível.',
    reasonKingVsMan: 'Regra oficial: 1 peça comum contra Dama (Dama vence).',
    reasonTimeout: 'Tempo do turno esgotado.',
    reasonResign: 'Vitória por desistência do adversário.',
    insufficientBalance: 'Saldo insuficiente para cobrir a entrada desta mesa.',
    minStakeError: 'Valor abaixo da entrada mínima obrigatória.',
    rulesModalTitle: 'Regras Oficiais · Türk Daması',
    rulesList: [
      'Tabuleiro 8×8 monocromático: todas as 64 casas são jogáveis.',
      '16 peças por jogador ocupando as fileiras 2 e 3 de cada lado.',
      'Movimento comum: 1 casa na ortogonal (frente, esquerda ou direita). Nunca diagonal nem para trás.',
      'Captura ortogonal com remoção imediata da peça capturada a cada salto.',
      'Lei da Maioria: se houver múltiplos caminhos de captura, é obrigatório escolher o que captura o maior número de peças.',
      'Dama (Coroa dourada): move e captura livremente na horizontal/vertical como Torre, pode virar 90° em capturas múltiplas, mas nunca voltar 180° na mesma linha.',
      'Vitória: capturar todas as peças, bloquear o oponente ou deixar apenas 1 peça comum contra uma Dama.',
    ],
    close: 'Fechar',
  },
  en: {
    title: 'Turkish Draughts · Türk Daması',
    subtitle: 'Monochrome 8×8 board · Official Law of Majority rules',
    backToHub: 'Back',
    walletBalance: 'Balance',
    recharge: 'Deposit',
    rulesButton: 'Rules',
    soundOn: 'Sound on',
    soundOff: 'Muted',
    createMatchTitle: 'Create Online Table',
    createMatchDesc: 'Mandatory minimum entry of $ 5.00 (USD) or R$ 3,00 (BRL). Winner receives 90% of pot.',
    entryStakeLabel: 'Entry Stake',
    minEntryNotice: 'Minimum: $ 5.00 (USD) · R$ 3,00 (BRL) · ₺ 175.00 (TRY)',
    winnerPrizeLabel: 'Winner payout (90%)',
    createRoomCta: 'Create Table & Wait',
    creatingRoom: 'Creating table...',
    practiceAiCta: 'Play vs AI (Free Practice)',
    openRoomsTitle: 'Live Open Tables',
    refresh: 'Refresh',
    noOpenRooms: 'No open tables right now. Create a table or practice against the official Türk Daması AI.',
    joinMatchCta: 'Join Table',
    waitingOpponent: 'Waiting for opponent to join...',
    waitingOpponentDesc: 'The match starts automatically in real time as soon as an opponent accepts your stake.',
    cancelAndRefund: 'Cancel & Refund',
    yourTurn: 'Your turn to move',
    opponentTurn: 'Opponent turn',
    aiThinking: 'AI thinking...',
    mandatoryCapture: 'Forced capture (Law of Majority)',
    chainContinue: 'Continue multi-jump with the same piece',
    majorityRuleTag: 'Max capture',
    whiteSide: 'Ivory (White)',
    blackSide: 'Obsidian (Black)',
    piecesLeft: 'Pieces',
    kingsCount: 'Kings',
    capturedLabel: 'Captured',
    resign: 'Resign',
    playAgain: 'Play Again',
    backToLobby: 'Back to Lobby',
    victoryTitle: 'Victory!',
    defeatTitle: 'Match Over',
    payoutCredited: 'Prize credited to your wallet!',
    reasonAllCaptured: 'All opponent pieces were captured.',
    reasonBlocked: 'Opponent has no legal moves remaining.',
    reasonKingVsMan: 'Official rule: 1 common piece vs King (King wins).',
    reasonTimeout: 'Turn clock expired.',
    reasonResign: 'Opponent resigned.',
    insufficientBalance: 'Insufficient balance for this table entry.',
    minStakeError: 'Stake is below the mandatory minimum entry.',
    rulesModalTitle: 'Official Rules · Türk Daması',
    rulesList: [
      'Monochrome 8×8 board: all 64 squares are active.',
      '16 pieces per player filling rows 2 and 3 on each side.',
      'Man moves 1 square orthogonally (forward, left, or right) — never diagonally or backward.',
      'Orthogonal capture with immediate removal of each jumped piece.',
      'Law of Majority: you must take the capture sequence that removes the maximum number of enemy pieces.',
      'King (Gold Crown): moves and captures orthogonally any distance like a Rook, may turn 90° during chain captures, never reversing 180°.',
      'Victory: capture all pieces, immobilize opponent, or leave 1 single man against a King.',
    ],
    close: 'Close',
  },
  tr: {
    title: 'Türk Daması · Uluslararası Arena',
    subtitle: 'Tek renkli 8×8 tahta · Resmi Çoğunluk Kuralı ile',
    backToHub: 'Geri',
    walletBalance: 'Bakiye',
    recharge: 'Yükle',
    rulesButton: 'Kurallar',
    soundOn: 'Ses açık',
    soundOff: 'Sessiz',
    createMatchTitle: 'Online Masa Aç',
    createMatchDesc: 'Minimum giriş: $ 5.00 (USD), R$ 3,00 (BRL) veya ₺ 175,00 (TRY). Kazanan havuzun %90’ını alır.',
    entryStakeLabel: 'Giriş Tutarı',
    minEntryNotice: 'Minimum: ₺ 175,00 (TRY) · $ 5.00 (USD) · R$ 3,00 (BRL)',
    winnerPrizeLabel: 'Kazanan ödülü (%90)',
    createRoomCta: 'Masa Oluştur ve Bekle',
    creatingRoom: 'Masa açılıyor...',
    practiceAiCta: 'Yapay Zekaya Karşı Oyna',
    openRoomsTitle: 'Canlı Açık Masalar',
    refresh: 'Yenile',
    noOpenRooms: 'Şu an açık masa yok. Yeni bir masa açın veya Türk Daması yapay zekasına karşı pratik yapın.',
    joinMatchCta: 'Masaya Katıl',
    waitingOpponent: 'Rakip bekleniyor...',
    waitingOpponentDesc: 'Bir rakip giriş tutarını kabul ettiğinde maç anında gerçek zamanlı olarak başlar.',
    cancelAndRefund: 'İptal Et ve İade Al',
    yourTurn: 'Sıra sizde',
    opponentTurn: 'Rakibin sırası',
    aiThinking: 'Yapay zeka düşünüyor...',
    mandatoryCapture: 'Zorunlu yeme (Çoğunluk Kuralı)',
    chainContinue: 'Aynı taşla seri yemeye devam edin',
    majorityRuleTag: 'En çok taş',
    whiteSide: 'Fildişi (Beyaz)',
    blackSide: 'Abanoz (Siyah)',
    piecesLeft: 'Taş',
    kingsCount: 'Dama',
    capturedLabel: 'Alınan',
    resign: 'Terk Et',
    playAgain: 'Tekrar Oyna',
    backToLobby: 'Lobiye Dön',
    victoryTitle: 'Zafer!',
    defeatTitle: 'Maç Bitti',
    payoutCredited: 'Ödül bakiyenize aktarıldı!',
    reasonAllCaptured: 'Rakibin tüm taşları alındı.',
    reasonBlocked: 'Rakibin yasal hamlesi kalmadı.',
    reasonKingVsMan: 'Resmi kural: 1 yoz taş Damaya karşı kaybeder.',
    reasonTimeout: 'Hamle süresi doldu.',
    reasonResign: 'Rakip oyundan çekildi.',
    insufficientBalance: 'Bu masaya girmek için bakiyeniz yetersiz.',
    minStakeError: 'Giriş tutarı minimum sınırın altında.',
    rulesModalTitle: 'Resmi Türk Daması Kuralları',
    rulesList: [
      'Tek renkli 8×8 tahta: tüm 64 kare oynanabilir.',
      'Her oyuncunun 2. ve 3. sıraları dolduran 16 taşı vardır.',
      'Yoz taş yalnızca ileri, sola veya sağa 1 kare gider; çapraz veya geri gitmez.',
      'Yenen taş her sıçramada tahtadan anında kaldırılır.',
      'Çoğunluk Kuralı: birden fazla yeme yolu varsa en çok taş alan yol zorunludur.',
      'Dama (Altın Taç): Kale gibi yatay ve dikey serbestçe gider ve yer; 90° dönebilir ancak 180° geri dönemez.',
      'Kazanma: tüm taşları almak, rakibi kilitlemek veya Damaya karşı tek yoz taş bırakmak.',
    ],
    close: 'Kapat',
  },
  es: {
    title: 'Damas Turcas · Türk Daması',
    subtitle: 'Tablero monocromático 8×8 · Reglas oficiales con Ley de Mayoría',
    backToHub: 'Volver',
    walletBalance: 'Saldo',
    recharge: 'Recargar',
    rulesButton: 'Reglas',
    soundOn: 'Sonido',
    soundOff: 'Silencio',
    createMatchTitle: 'Crear Mesa Online',
    createMatchDesc: 'Entrada mínima obligatoria: $ 5.00 (USD) o R$ 3,00 (BRL). El ganador recibe el 90% del bote.',
    entryStakeLabel: 'Valor de Entrada',
    minEntryNotice: 'Mínimo: $ 5.00 (USD) · R$ 3,00 (BRL) · ₺ 175,00 (TRY)',
    winnerPrizeLabel: 'Premio del ganador (90%)',
    createRoomCta: 'Crear Mesa y Esperar',
    creatingRoom: 'Creando mesa...',
    practiceAiCta: 'Jugar vs IA (Práctica)',
    openRoomsTitle: 'Mesas Abiertas en Vivo',
    refresh: 'Actualizar',
    noOpenRooms: 'No hay mesas abiertas ahora. Crea una mesa o practica contra la IA oficial.',
    joinMatchCta: 'Unirse a la Mesa',
    waitingOpponent: 'Esperando oponente...',
    waitingOpponentDesc: 'La partida comenzará automáticamente en tiempo real en cuanto alguien acepte tu apuesta.',
    cancelAndRefund: 'Cancelar y Reembolsar',
    yourTurn: 'Tu turno',
    opponentTurn: 'Turno del rival',
    aiThinking: 'IA pensando...',
    mandatoryCapture: 'Captura obligatoria (Ley de Mayoría)',
    chainContinue: 'Continúa la captura múltiple con la misma ficha',
    majorityRuleTag: 'Mayoría',
    whiteSide: 'Marfil (Blancas)',
    blackSide: 'Ébano (Negras)',
    piecesLeft: 'Fichas',
    kingsCount: 'Damas',
    capturedLabel: 'Capturadas',
    resign: 'Rendirse',
    playAgain: 'Jugar de Nuevo',
    backToLobby: 'Volver al Lobby',
    victoryTitle: '¡Victoria!',
    defeatTitle: 'Fin de la Partida',
    payoutCredited: '¡Premio acreditado en tu saldo!',
    reasonAllCaptured: 'Todas las fichas del rival fueron capturadas.',
    reasonBlocked: 'El rival no tiene movimientos legales.',
    reasonKingVsMan: 'Regla oficial: 1 ficha común contra Dama pierde.',
    reasonTimeout: 'Se agotó el tiempo del turno.',
    reasonResign: 'El rival se rindió.',
    insufficientBalance: 'Saldo insuficiente para esta mesa.',
    minStakeError: 'El monto está debajo del mínimo obligatorio.',
    rulesModalTitle: 'Reglas Oficiales · Türk Daması',
    rulesList: [
      'Tablero monocromático 8×8: las 64 casillas están activas.',
      '16 fichas por jugador llenando las filas 2 y 3 de cada lado.',
      'Movimiento común: 1 casilla ortogonal (adelante, izquierda o derecha). Nunca diagonal ni atrás.',
      'Captura ortogonal con retiro inmediato de cada ficha capturada.',
      'Ley de Mayoría: si existen varias capturas, es obligatorio elegir el camino que capture más fichas.',
      'Dama (Corona dorada): se mueve y captura cualquier distancia ortogonal como Torre, gira 90° en cadenas y nunca vuelve 180°.',
      'Victoria: capturar todas las fichas, bloquear al rival o dejar 1 ficha común frente a una Dama.',
    ],
    close: 'Cerrar',
  },
};
