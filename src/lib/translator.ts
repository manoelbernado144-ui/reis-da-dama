import type { CurrencyCode, LangCode } from '../types';

export interface SupportedLanguageMeta {
  code: LangCode;
  countryCode: string;
  countryName: string;
  defaultCurrency: CurrencyCode;
  flag: string;
  label: string;
  shortLabel: string;
  dir: 'ltr' | 'rtl';
}

export const SUPPORTED_LANGUAGES: SupportedLanguageMeta[] = [
  { code: 'pt', countryCode: 'BR', countryName: 'Brasil', defaultCurrency: 'BRL', flag: '🇧🇷', label: 'Português (Brasil)', shortLabel: 'PT', dir: 'ltr' },
  { code: 'en', countryCode: 'US', countryName: 'USA / International', defaultCurrency: 'USD', flag: '🇺🇸', label: 'English (USA)', shortLabel: 'EN', dir: 'ltr' },
  { code: 'es', countryCode: 'ES', countryName: 'España / LatAm', defaultCurrency: 'EUR', flag: '🇪🇸', label: 'Español', shortLabel: 'ES', dir: 'ltr' },
  { code: 'fr', countryCode: 'FR', countryName: 'France', defaultCurrency: 'EUR', flag: '🇫🇷', label: 'Français', shortLabel: 'FR', dir: 'ltr' },
  { code: 'de', countryCode: 'DE', countryName: 'Deutschland', defaultCurrency: 'EUR', flag: '🇩🇪', label: 'Deutsch', shortLabel: 'DE', dir: 'ltr' },
  { code: 'it', countryCode: 'IT', countryName: 'Italia', defaultCurrency: 'EUR', flag: '🇮🇹', label: 'Italiano', shortLabel: 'IT', dir: 'ltr' },
  { code: 'ru', countryCode: 'RU', countryName: 'Россия', defaultCurrency: 'USD', flag: '🇷🇺', label: 'Русский', shortLabel: 'RU', dir: 'ltr' },
  { code: 'zh', countryCode: 'CN', countryName: '中国', defaultCurrency: 'USD', flag: '🇨🇳', label: '中文', shortLabel: 'ZH', dir: 'ltr' },
  { code: 'ja', countryCode: 'JP', countryName: '日本', defaultCurrency: 'JPY', flag: '🇯🇵', label: '日本語', shortLabel: 'JA', dir: 'ltr' },
  { code: 'ko', countryCode: 'KR', countryName: '대한민국', defaultCurrency: 'USD', flag: '🇰🇷', label: '한국어', shortLabel: 'KO', dir: 'ltr' },
  { code: 'ar', countryCode: 'SA', countryName: 'العربية', defaultCurrency: 'USD', flag: '🇸🇦', label: 'العربية', shortLabel: 'AR', dir: 'rtl' },
  { code: 'hi', countryCode: 'IN', countryName: 'India', defaultCurrency: 'USD', flag: '🇮🇳', label: 'हिन्दी', shortLabel: 'HI', dir: 'ltr' },
  { code: 'tr', countryCode: 'TR', countryName: 'Türkiye', defaultCurrency: 'USD', flag: '🇹🇷', label: 'Türkçe', shortLabel: 'TR', dir: 'ltr' },
  { code: 'nl', countryCode: 'NL', countryName: 'Nederland', defaultCurrency: 'EUR', flag: '🇳🇱', label: 'Nederlands', shortLabel: 'NL', dir: 'ltr' },
  { code: 'pl', countryCode: 'PL', countryName: 'Polska', defaultCurrency: 'EUR', flag: '🇵🇱', label: 'Polski', shortLabel: 'PL', dir: 'ltr' },
  { code: 'uk', countryCode: 'UA', countryName: 'Україна', defaultCurrency: 'USD', flag: '🇺🇦', label: 'Українська', shortLabel: 'UK', dir: 'ltr' },
];

export const VALID_LANG_SET = new Set<LangCode>(SUPPORTED_LANGUAGES.map((l) => l.code));

export function isValidLangCode(value: unknown): value is LangCode {
  return typeof value === 'string' && VALID_LANG_SET.has(value as LangCode);
}

export function getLangMeta(code: LangCode): SupportedLanguageMeta {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0];
}

export function getLangFromCountryCode(countryCode: string | null | undefined): LangCode | null {
  if (!countryCode) return null;
  const upper = countryCode.trim().toUpperCase();
  const exact = SUPPORTED_LANGUAGES.find((l) => l.countryCode === upper);
  if (exact) return exact.code;
  if (['MX', 'AR', 'CO', 'CL', 'PE', 'UY', 'PY', 'BO', 'EC', 'VE', 'CR', 'PA', 'DO', 'GT', 'HN', 'SV', 'NI', 'PR'].includes(upper)) {
    return 'es';
  }
  if (['PT', 'AO', 'MZ', 'CV'].includes(upper)) return 'pt';
  if (['GB', 'UK', 'CA', 'AU', 'NZ', 'IE', 'EU', 'INTL'].includes(upper)) return 'en';
  if (upper === 'CH') return 'de';
  return null;
}

export function getCountryForCurrency(currency: CurrencyCode): string {
  switch (currency) {
    case 'BRL':
      return 'BR';
    case 'USD':
      return 'US';
    case 'EUR':
      return 'EU';
    case 'GBP':
      return 'GB';
    case 'ARS':
      return 'AR';
    case 'MXN':
      return 'MX';
    case 'CAD':
      return 'CA';
    case 'AUD':
      return 'AU';
    case 'CLP':
      return 'CL';
    case 'COP':
      return 'CO';
    case 'PEN':
      return 'PE';
    case 'JPY':
      return 'JP';
    case 'CHF':
      return 'CH';
    default:
      return 'US';
  }
}

export function getLangForCurrency(
  currency: CurrencyCode,
  currentLang?: LangCode,
): LangCode {
  switch (currency) {
    case 'BRL':
      return 'pt';
    case 'USD':
    case 'GBP':
    case 'CAD':
    case 'AUD':
      return 'en';
    case 'ARS':
    case 'MXN':
    case 'CLP':
    case 'COP':
    case 'PEN':
      return 'es';
    case 'JPY':
      return 'ja';
    case 'CHF':
      if (currentLang === 'de' || currentLang === 'fr' || currentLang === 'it') {
        return currentLang;
      }
      return 'de';
    case 'EUR':
      if (
        currentLang === 'es' ||
        currentLang === 'fr' ||
        currentLang === 'de' ||
        currentLang === 'it' ||
        currentLang === 'nl' ||
        currentLang === 'pl'
      ) {
        return currentLang;
      }
      return 'en';
    default:
      return 'en';
  }
}

export function makePlayerAvatar(
  initials: string,
  bg1: string,
  bg2: string,
  accent = '#FACC15',
): string {
  const safe = initials.slice(0, 2).toUpperCase().replace(/[^A-Z0-9]/g, 'P') || 'JG';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="96" height="96" rx="48" fill="url(#g)"/>
    <circle cx="48" cy="34" r="15" fill="rgba(255,255,255,0.22)"/>
    <path d="M22 82c4-15 15-23 26-23s22 8 26 23" fill="rgba(255,255,255,0.2)"/>
    <circle cx="48" cy="48" r="45" fill="none" stroke="${accent}" stroke-opacity="0.65" stroke-width="3"/>
    <text x="48" y="57" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="30" fill="#ffffff" letter-spacing="1">${safe}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const PHRASEBOOK: Record<string, Record<LangCode, string>> = {
  ready_checkers: {
    pt: 'Quem topa uma partida de Dama agora? Estou pronto!',
    en: 'Who is up for a Checkers match right now? I am ready!',
    es: '¿Quién se anima a una partida de Damas ahora? ¡Estoy listo!',
    fr: 'Qui est partant pour une partie de Dames maintenant ? Je suis prêt !',
    de: 'Wer hat jetzt Lust auf eine Partie Dame? Ich bin bereit!',
    it: 'Chi vuole fare una partita a Dama adesso? Sono pronto!',
    ru: 'Кто хочет сыграть партию в Шашки прямо сейчас? Я готов!',
    zh: '谁现在想来一局跳棋？我已经准备好了！',
    ja: '今すぐチェッカーで対戦しませんか？準備できています！',
    ko: '지금 체커 한 판 하실 분 있나요? 준비됐습니다!',
    ar: 'من مستعد لمباراة دامة الآن؟ أنا جاهز!',
    hi: 'अभी चेकर्स का मैच कौन खेलेगा? मैं तैयार हूँ!',
    tr: 'Şimdi bir Dama maçına kim var? Hazırım!',
    nl: 'Wie heeft er nu zin in een potje Dammen? Ik ben er klaar voor!',
    pl: 'Kto ma teraz ochotę na partię Warcabów? Jestem gotowy!',
    uk: 'Хто хоче зіграти партію в Шашки прямо зараз? Я готовий!',
  },
  who_checkers: {
    pt: 'Alguém online para jogar Dama? Pode mandar convite!',
    en: 'Anyone online to play Checkers? Feel free to send an invite!',
    es: '¿Alguien en línea para jugar Damas? ¡Pueden enviar invitación!',
    fr: 'Quelqu’un en ligne pour jouer aux Dames ? Envoyez une invitation !',
    de: 'Ist jemand online für Dame? Schickt mir gerne eine Einladung!',
    it: 'Qualcuno online per giocare a Dama? Mandate pure l’invito!',
    ru: 'Кто-нибудь онлайн поиграть в Шашки? Отправляйте приглашение!',
    zh: '有人在线玩跳棋吗？欢迎发邀请给我！',
    ja: 'チェッカーをプレイできる人いますか？招待を送ってください！',
    ko: '체커 같이 하실 분 계신가요? 초대 보내주세요!',
    ar: 'هل يوجد أحد متصل للعب الدامة؟ أرسل لي دعوة!',
    hi: 'क्या कोई चेकर्स खेलने के लिए ऑनलाइन है? निमंत्रण भेजें!',
    tr: 'Dama oynamak için çevrimiçi olan var mı? Davet gönderebilirsiniz!',
    nl: 'Iemand online om te Dammen? Stuur gerust een uitnodiging!',
    pl: 'Ktoś online na Warcaby? Śmiało wyślij zaproszenie!',
    uk: 'Хтось онлайн пограти в Шашки? Надсилайте запрошення!',
  },
  who_chess: {
    pt: 'Quem quer um desafio de Xadrez de 10 minutos? Bora!',
    en: 'Who wants a 10-minute Chess challenge? Let’s go!',
    es: '¿Quién quiere un reto de Ajedrez de 10 minutos? ¡Vamos!',
    fr: 'Qui veut un défi aux Échecs de 10 minutes ? Allons-y !',
    de: 'Wer möchte eine 10-Minuten-Schachpartie? Los geht’s!',
    it: 'Chi vuole una sfida di Scacchi da 10 minuti? Andiamo!',
    ru: 'Кто хочет вызов в Шахматы на 10 минут? Поехали!',
    zh: '谁想来一场10分钟国际象棋对决？开始吧！',
    ja: '10分のチェス勝負をしませんか？さあ行こう！',
    ko: '10분 체스 대결 하실 분? 갑시다!',
    ar: 'من يريد تحدي شطرنج لمدة 10 دقائق؟ هيا بنا!',
    hi: '10 मिनट की शतरंज चुनौती कौन खेलेगा? चलो शुरू करें!',
    tr: '10 dakikalık Satranç mücadelesi kim ister? Hadi başlayalım!',
    nl: 'Wie wil een potje Schaken van 10 minuten? Kom maar op!',
    pl: 'Kto ma ochotę na 10-minutowy pojedynek w Szachy? Zaczynamy!',
    uk: 'Хто хоче виклик у Шахи на 10 хвилин? Поїхали!',
  },
  who_tictactoe: {
    pt: 'Partida rápida de Jogo da Velha! Quem entra na sala?',
    en: 'Quick Tic-Tac-Toe match! Who is joining the room?',
    es: '¡Partida rápida de Tres en Raya! ¿Quién entra a la sala?',
    fr: 'Partie rapide de Morpion ! Qui rejoint la salle ?',
    de: 'Schnelle Runde Tic-Tac-Toe! Wer kommt in den Raum?',
    it: 'Partita veloce a Tris! Chi entra nella stanza?',
    ru: 'Быстрая партия в Крестики-нолики! Кто заходит в комнату?',
    zh: '快速井字棋对战！谁来加入房间？',
    ja: '三目並べのスピード勝負！誰かルームに入りませんか？',
    ko: '빠른 틱택토 한 판! 누가 방에 들어오실래요?',
    ar: 'مباراة سريعة في إكس أو! من سينضم إلى الغرفة؟',
    hi: 'तेज़ टिक-टैक-टो मैच! कमरे में कौन आ रहा है?',
    tr: 'Hızlı XOX maçı! Odaya kim geliyor?',
    nl: 'Snel potje Boter-kaas-en-eieren! Wie komt er in de kamer?',
    pl: 'Szybka partia Kółko i Krzyżyk! Kto dołącza do pokoju?',
    uk: 'Швидка партія в Хрестики-нулики! Хто заходить у кімнату?',
  },
  chess_challenge: {
    pt: 'Estou aquecido no Xadrez hoje! Me convidem para uma sala.',
    en: 'I am warmed up in Chess today! Invite me to a room.',
    es: '¡Hoy estoy en racha en Ajedrez! Invítenme a una sala.',
    fr: 'Je suis en forme aux Échecs aujourd’hui ! Invitez-moi dans une salle.',
    de: 'Ich bin heute beim Schach in Topform! Ladet mich in einen Raum ein.',
    it: 'Oggi sono carico a Scacchi! Invitatemi in una stanza.',
    ru: 'Я сегодня в отличной форме в Шахматах! Приглашайте в комнату.',
    zh: '我今天下国际象棋手感很好！快来邀请我进房间。',
    ja: '今日はチェスの調子が最高です！ルームに招待してください。',
    ko: '오늘 체스 컨디션 최고예요! 방으로 초대해 주세요.',
    ar: 'أنا في أفضل حالاتي في الشطرنج اليوم! ادعوني إلى غرفة.',
    hi: 'आज शतरंज में मेरा फॉर्म बहुत अच्छा है! मुझे कमरे में बुलाएं।',
    tr: 'Bugün Satrançta çok formdayım! Beni bir odaya davet edin.',
    nl: 'Ik ben vandaag helemaal warm voor Schaken! Nodig me uit voor een kamer.',
    pl: 'Jestem dziś w świetnej formie w Szachach! Zaproście mnie do pokoju.',
    uk: 'Я сьогодні у чудовій формі в Шахах! Запрошуйте в кімнату.',
  },
  ready_any_game: {
    pt: 'Olá pessoal! Jogo Dama, Xadrez ou Jogo da Velha. Só chamar!',
    en: 'Hello everyone! I play Checkers, Chess, or Tic-Tac-Toe. Just invite me!',
    es: '¡Hola a todos! Juego Damas, Ajedrez o Tres en Raya. ¡Solo llamen!',
    fr: 'Salut tout le monde ! Je joue aux Dames, Échecs ou Morpion. Invitez-moi !',
    de: 'Hallo zusammen! Ich spiele Dame, Schach oder Tic-Tac-Toe. Einfach einladen!',
    it: 'Ciao a tutti! Gioco a Dama, Scacchi o Tris. Chiamatemi pure!',
    ru: 'Всем привет! Играю в Шашки, Шахматы или Крестики-нолики. Зовите!',
    zh: '大家好！我玩跳棋、国际象棋和井字棋，随时邀请我！',
    ja: '皆さんこんにちは！チェッカー、チェス、三目並べ全部できます。誘ってください！',
    ko: '안녕하세요 여러분! 체커, 체스, 틱택토 다 좋아해요. 초대해 주세요!',
    ar: 'مرحباً بالجميع! ألعب الدامة والشطرنج وإكس أو. ادعوني فقط!',
    hi: 'नमस्ते सब लोग! मैं चेकर्स, शतरंज या टिक-टैक-टो खेलता हूँ। बस बुलाएं!',
    tr: 'Herkese merhaba! Dama, Satranç veya XOX oynarım. Davet etmeniz yeterli!',
    nl: 'Hallo allemaal! Ik speel Dammen, Schaken of Boter-kaas-en-eieren. Nodig maar uit!',
    pl: 'Cześć wszystkim! Gram w Warcaby, Szachy i Kółko i Krzyżyk. Zapraszajcie!',
    uk: 'Привіт усім! Граю в Шашки, Шахи або Хрестики-нулики. Запрошуйте!',
  },
  hello_online: {
    pt: 'Acabei de entrar online! Quem está disponível para jogar agora?',
    en: 'Just came online! Who is available to play right now?',
    es: '¡Acabo de conectarme! ¿Quién está disponible para jugar ahora?',
    fr: 'Je viens de me connecter ! Qui est disponible pour jouer maintenant ?',
    de: 'Ich bin gerade online gekommen! Wer hat jetzt Zeit zum Spielen?',
    it: 'Sono appena entrato online! Chi è disponibile per giocare ora?',
    ru: 'Только что зашёл в сеть! Кто свободен сыграть прямо сейчас?',
    zh: '我刚刚上线！现在有谁空着可以一起玩？',
    ja: '今オンラインになりました！すぐに対戦できる人はいますか？',
    ko: '방금 접속했어요! 지금 바로 게임하실 분 있나요?',
    ar: 'دخلت للتو أونلاين! من متاح للعب الآن؟',
    hi: 'अभी ऑनलाइन आया हूँ! अभी खेलने के लिए कौन तैयार है?',
    tr: 'Az önce çevrimiçi oldum! Şimdi oynamaya müsait olan var mı?',
    nl: 'Net online gekomen! Wie is er nu beschikbaar om te spelen?',
    pl: 'Właśnie wszedłem online! Kto jest wolny, żeby teraz zagrać?',
    uk: 'Щойно зайшов онлайн! Хто вільний зіграти прямо зараз?',
  },
  lets_play_now: {
    pt: 'Bora jogar! Estou esperando convite para Dama ou Xadrez.',
    en: 'Let’s play! I am waiting for an invite to Checkers or Chess.',
    es: '¡Vamos a jugar! Estoy esperando invitación para Damas o Ajedrez.',
    fr: 'On joue ! J’attends une invitation pour les Dames ou les Échecs.',
    de: 'Lasst uns spielen! Ich warte auf eine Einladung für Dame oder Schach.',
    it: 'Giochiamo! Sto aspettando un invito per Dama o Scacchi.',
    ru: 'Давайте играть! Жду приглашение на Шашки или Шахматы.',
    zh: '来玩吧！我正在等跳棋或国际象棋的邀请。',
    ja: 'プレイしよう！チェッカーかチェスの招待を待っています。',
    ko: '같이 게임해요! 체커나 체스 초대를 기다리고 있어요.',
    ar: 'هيا نلعب! أنا بانتظار دعوة للدامة أو الشطرنج.',
    hi: 'चलो खेलते हैं! मैं चेकर्स या शतरंज के निमंत्रण का इंतजार कर रहा हूँ।',
    tr: 'Hadi oynayalım! Dama veya Satranç daveti bekliyorum.',
    nl: 'Laten we spelen! Ik wacht op een uitnodiging voor Dammen of Schaken.',
    pl: 'Zagrajmy! Czekam na zaproszenie na Warcaby lub Szachy.',
    uk: 'Давайте грати! Чекаю на запрошення у Шашки або Шахи.',
  },
  good_luck_match: {
    pt: 'Boa sorte a todos nas partidas de hoje! Bom jogo!',
    en: 'Good luck to everyone in today’s matches! Have a great game!',
    es: '¡Buena suerte a todos en las partidas de hoy! ¡Buen juego!',
    fr: 'Bonne chance à tous pour les matchs d’aujourd’hui ! Bon jeu !',
    de: 'Viel Glück an alle für die heutigen Partien! Gutes Spiel!',
    it: 'Buona fortuna a tutti per le partite di oggi! Buon gioco!',
    ru: 'Удачи всем в сегодняшних партиях! Хорошей игры!',
    zh: '祝大家今天比赛好运！玩得开心！',
    ja: '今日の試合、皆さん頑張ってください！良いゲームを！',
    ko: '오늘 경기 모두 행운을 빌어요! 즐거운 게임 하세요!',
    ar: 'حظاً موفقاً للجميع في مباريات اليوم! لعبة ممتعة!',
    hi: 'आज के मैचों के लिए सभी को शुभकामनाएँ! अच्छा खेलें!',
    tr: 'Bugünkü maçlarda herkese bol şans! İyi oyunlar!',
    nl: 'Veel succes allemaal bij de wedstrijden van vandaag! Veel plezier!',
    pl: 'Powodzenia wszystkim w dzisiejszych partiach! Dobrej gry!',
    uk: 'Успіхів усім у сьогоднішніх партіях! Гарної гри!',
  },
  nice_game_all: {
    pt: 'Que jogada incrível na última partida! Quero revanche!',
    en: 'What an amazing move in the last match! I want a rematch!',
    es: '¡Qué jugada increíble en la última partida! ¡Quiero revancha!',
    fr: 'Quel coup incroyable dans la dernière partie ! Je veux une revanche !',
    de: 'Was für ein starker Zug in der letzten Partie! Ich will eine Revanche!',
    it: 'Che mossa incredibile nell’ultima partita! Voglio la rivincita!',
    ru: 'Какой потрясающий ход в прошлой партии! Хочу реванш!',
    zh: '上一局那一步太精彩了！我要来一局复仇战！',
    ja: '前の試合のあの一手はすごかった！リベンジしたいです！',
    ko: '방금 경기 정말 멋진 수였어요! 리매치 신청합니다!',
    ar: 'يا لها من حركة رائعة في المباراة الأخيرة! أريد مباراة إعادة!',
    hi: 'पिछले मैच में क्या शानदार चाल थी! मुझे रीमैच चाहिए!',
    tr: 'Son maçta ne harika bir hamleydi! Rövanş istiyorum!',
    nl: 'Wat een geweldige zet in de vorige pot! Ik wil een revanche!',
    pl: 'Co za niesamowity ruch w ostatniej partii! Chcę rewanż!',
    uk: 'Який неймовірний хід у минулій партії! Хочу реванш!',
  },
  send_invite: {
    pt: 'Clique em Convidar para sala aqui na minha mensagem e vamos jogar!',
    en: 'Click Invite to room on my message and let’s play!',
    es: '¡Haz clic en Invitar a sala en mi mensaje y juguemos!',
    fr: 'Cliquez sur Inviter en salle sur mon message et jouons !',
    de: 'Klickt bei meiner Nachricht auf In Raum einladen und los geht’s!',
    it: 'Clicca su Invita in stanza nel mio messaggio e giochiamo!',
    ru: 'Нажмите «Пригласить в комнату» под моим сообщением и сыграем!',
    zh: '点击我消息上的“邀请进房间”，我们立刻开局！',
    ja: '私のメッセージの「ルームに招待」を押して対戦しましょう！',
    ko: '제 메시지의 방 초대 버튼을 눌러서 같이 게임해요!',
    ar: 'اضغط على دعوة إلى الغرفة في رسالتي ولنلعب!',
    hi: 'मेरे संदेश पर कमरे में आमंत्रित करें दबाएं और खेलते हैं!',
    tr: 'Mesajımdaki Odaya davet et butonuna tıkla ve oynayalım!',
    nl: 'Klik op Uitnodigen voor kamer bij mijn bericht en laten we spelen!',
    pl: 'Kliknij Zaproś do pokoju przy mojej wiadomości i gramy!',
    uk: 'Натисніть «Запросити в кімнату» під моїм повідомленням і зіграємо!',
  },
  waiting_room: {
    pt: 'Estou livre agora — aceito convite na hora!',
    en: 'I am free right now — accepting invites immediately!',
    es: 'Estoy libre ahora — ¡acepto invitación al instante!',
    fr: 'Je suis libre maintenant — j’accepte les invitations tout de suite !',
    de: 'Ich bin jetzt frei — nehme Einladungen sofort an!',
    it: 'Sono libero adesso — accetto inviti subito!',
    ru: 'Я сейчас свободен — принимаю приглашения сразу!',
    zh: '我现在有空——立刻接受邀请！',
    ja: '今空いています。招待はすぐ受けます！',
    ko: '지금 시간 돼요 — 초대 바로 수락할게요!',
    ar: 'أنا متفرغ الآن — أقبل الدعوات فوراً!',
    hi: 'मैं अभी खाली हूँ — तुरंत निमंत्रण स्वीकार कर रहा हूँ!',
    tr: 'Şu an müsaitim — davetleri anında kabul ediyorum!',
    nl: 'Ik ben nu vrij — ik accepteer uitnodigingen direct!',
    pl: 'Jestem teraz wolny — akceptuję zaproszenia od razu!',
    uk: 'Я зараз вільний — приймаю запрошення одразу!',
  },
  gg_everyone: {
    pt: 'GG! Muito bom jogar com gente do mundo todo aqui!',
    en: 'GG! So fun playing with people from all over the world here!',
    es: '¡GG! ¡Qué genial jugar con gente de todo el mundo aquí!',
    fr: 'GG ! Tellement cool de jouer avec des gens du monde entier ici !',
    de: 'GG! Macht richtig Spaß, hier mit Spielern aus aller Welt zu spielen!',
    it: 'GG! Bellissimo giocare qui con persone da tutto il mondo!',
    ru: 'GG! Очень круто играть здесь с игроками со всего мира!',
    zh: 'GG！在这里和全世界玩家一起对局太有趣了！',
    ja: 'GG！世界中のプレイヤーとここで対戦できて最高です！',
    ko: 'GG! 여기서 전 세계 사람들과 게임하니까 정말 재밌네요!',
    ar: 'لعبة رائعة! ممتع جداً اللعب هنا مع لاعبين من جميع أنحاء العالم!',
    hi: 'GG! यहाँ दुनिया भर के खिलाड़ियों के साथ खेलकर बहुत मज़ा आ रहा है!',
    tr: 'GG! Burada dünyanın her yerinden oyuncularla oynamak çok keyifli!',
    nl: 'GG! Superleuk om hier met spelers van over de hele wereld te spelen!',
    pl: 'GG! Świetna zabawa grać tutaj z ludźmi z całego świata!',
    uk: 'GG! Дуже круто грати тут з гравцями з усього світу!',
  },
};

// Build fast lookup map from normalized phrase -> phraseKey + sourceLang
const NORMALIZED_PHRASE_LOOKUP = new Map<string, { key: string; lang: LangCode }>();
for (const [key, variants] of Object.entries(PHRASEBOOK)) {
  for (const [langCode, phrase] of Object.entries(variants) as Array<[LangCode, string]>) {
    NORMALIZED_PHRASE_LOOKUP.set(normalizeForMatch(phrase), { key, lang: langCode });
  }
}

function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[!?.,¡¿。！？،؛]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Multi-language common expression glossary for user-typed custom messages
const CUSTOM_EXPRESSIONS: Array<{
  triggers: string[];
  translations: Record<LangCode, string>;
}> = [
  {
    triggers: ['olá', 'ola', 'oi', 'e aí', 'fala galera', 'hello', 'hi', 'hey', 'hola', 'bonjour', 'salut', 'hallo', 'ciao', 'привет', '你好', 'こんにちは', '안녕', 'مرحبا', 'नमस्ते', 'merhaba', 'hoi', 'cześć', 'привіт'],
    translations: {
      pt: 'Olá',
      en: 'Hello',
      es: 'Hola',
      fr: 'Bonjour',
      de: 'Hallo',
      it: 'Ciao',
      ru: 'Привет',
      zh: '你好',
      ja: 'こんにちは',
      ko: '안녕하세요',
      ar: 'مرحباً',
      hi: 'नमस्ते',
      tr: 'Merhaba',
      nl: 'Hallo',
      pl: 'Cześć',
      uk: 'Привіт',
    },
  },
  {
    triggers: ['tudo bem', 'como vai', 'how are you', 'como estas', 'comment ça va', 'wie geht es dir', 'come stai', 'как дела', '你好吗', '元気ですか', '잘 지내요', 'كيف حالك', 'कैसे हो', 'nasılsın', 'hoe gaat het', 'jak się masz', 'як справи'],
    translations: {
      pt: 'tudo bem?',
      en: 'how are you?',
      es: '¿cómo estás?',
      fr: 'comment ça va ?',
      de: 'wie geht es dir?',
      it: 'come stai?',
      ru: 'как дела?',
      zh: '你好吗？',
      ja: '元気ですか？',
      ko: '잘 지내세요?',
      ar: 'كيف حالك؟',
      hi: 'आप कैसे हैं?',
      tr: 'nasılsın?',
      nl: 'hoe gaat het?',
      pl: 'jak się masz?',
      uk: 'як справи?',
    },
  },
  {
    triggers: ['bora jogar', 'vamos jogar', 'quer jogar', 'lets play', "let's play", 'want to play', 'vamos a jugar', 'on joue', 'lass uns spielen', 'giochiamo', 'давай играть', '一起玩吧', 'プレイしよう', '같이 게임해요', 'هيا نلعب', 'चलो खेलते हैं', 'hadi oynayalım', 'laten we spelen', 'zagrajmy', 'давай грати'],
    translations: {
      pt: 'vamos jogar',
      en: "let's play",
      es: 'vamos a jugar',
      fr: 'jouons',
      de: 'lass uns spielen',
      it: 'giochiamo',
      ru: 'давайте играть',
      zh: '我们一起玩吧',
      ja: '一緒にプレイしよう',
      ko: '같이 게임해요',
      ar: 'هيا نلعب',
      hi: 'चलो खेलते हैं',
      tr: 'hadi oynayalım',
      nl: 'laten we spelen',
      pl: 'zagrajmy',
      uk: 'давайте грати',
    },
  },
  {
    triggers: ['boa jogada', 'jogada top', 'nice move', 'good move', 'buena jugada', 'joli coup', 'guter zug', 'bella mossa', 'отличный ход', '好棋', 'ナイスムーブ', '멋진 수', 'حركة رائعة', 'अच्छी चाल', 'güzel hamle', 'mooie zet', 'świetny ruch', 'чудовий хід'],
    translations: {
      pt: 'boa jogada',
      en: 'nice move',
      es: 'buena jugada',
      fr: 'joli coup',
      de: 'guter Zug',
      it: 'bella mossa',
      ru: 'отличный ход',
      zh: '好棋',
      ja: 'ナイスムーブ',
      ko: '멋진 수',
      ar: 'حركة رائعة',
      hi: 'अच्छी चाल',
      tr: 'güzel hamle',
      nl: 'mooie zet',
      pl: 'świetny ruch',
      uk: 'чудовий хід',
    },
  },
  {
    triggers: ['boa sorte', 'good luck', 'buena suerte', 'bonne chance', 'viel glück', 'buona fortuna', 'удачи', '祝你好运', '頑張って', '행운을 빌어요', 'حظاً موفقاً', 'शुभकामनाएँ', 'bol şans', 'veel succes', 'powodzenia', 'удачі'],
    translations: {
      pt: 'boa sorte',
      en: 'good luck',
      es: 'buena suerte',
      fr: 'bonne chance',
      de: 'viel Glück',
      it: 'buona fortuna',
      ru: 'удачи',
      zh: '祝你好运',
      ja: '頑張って',
      ko: '행운을 빌어요',
      ar: 'حظاً موفقاً',
      hi: 'शुभकामनाएँ',
      tr: 'bol şans',
      nl: 'veel succes',
      pl: 'powodzenia',
      uk: 'удачі',
    },
  },
  {
    triggers: ['sua vez', 'your turn', 'tu turno', 'ton tour', 'dein zug', 'tuo turno', 'твой ход', '轮到你了', 'あなたの番', '네 차례', 'دورك', 'आपकी बारी', 'senin sıran', 'jouw beurt', 'twoja kolej', 'твій хід'],
    translations: {
      pt: 'sua vez',
      en: 'your turn',
      es: 'tu turno',
      fr: 'ton tour',
      de: 'dein Zug',
      it: 'tocca a te',
      ru: 'твой ход',
      zh: '轮到你了',
      ja: 'あなたの番',
      ko: '당신 차례',
      ar: 'دورك',
      hi: 'आपकी बारी',
      tr: 'senin sıran',
      nl: 'jouw beurt',
      pl: 'twoja kolej',
      uk: 'твій хід',
    },
  },
  {
    triggers: ['obrigado', 'obrigada', 'valeu', 'thanks', 'thank you', 'gracias', 'merci', 'danke', 'grazie', 'спасибо', '谢谢', 'ありがとう', '감사합니다', 'شكراً', 'धन्यवाद', 'teşekkürler', 'bedankt', 'dzięki', 'дякую'],
    translations: {
      pt: 'obrigado',
      en: 'thank you',
      es: 'gracias',
      fr: 'merci',
      de: 'danke',
      it: 'grazie',
      ru: 'спасибо',
      zh: '谢谢',
      ja: 'ありがとう',
      ko: '감사합니다',
      ar: 'شكراً',
      hi: 'धन्यवाद',
      tr: 'teşekkürler',
      nl: 'bedankt',
      pl: 'dzięki',
      uk: 'дякую',
    },
  },
  {
    triggers: ['jogo da velha', 'tic-tac-toe', 'tic tac toe', 'tres en raya', 'morpion', 'tris', 'крестики-нолики', '井字棋', '三目並べ', '틱택토', 'إكس أو', 'टिक-टैक-टो', 'xox', 'kółko i krzyżyk', 'хрестики-нулики'],
    translations: {
      pt: 'Jogo da Velha',
      en: 'Tic-Tac-Toe',
      es: 'Tres en Raya',
      fr: 'Morpion',
      de: 'Tic-Tac-Toe',
      it: 'Tris',
      ru: 'Крестики-нолики',
      zh: '井字棋',
      ja: '三目並べ',
      ko: '틱택토',
      ar: 'إكس أو',
      hi: 'टिक-टैक-टो',
      tr: 'XOX',
      nl: 'Boter-kaas-en-eieren',
      pl: 'Kółko i Krzyżyk',
      uk: 'Хрестики-нулики',
    },
  },
  {
    triggers: ['xadrez', 'chess', 'ajedrez', 'échecs', 'schach', 'scacchi', 'шахматы', '国际象棋', 'チェス', '체스', 'شطرنج', 'शतरंज', 'satranç', 'schaken', 'szachy', 'шахи'],
    translations: {
      pt: 'Xadrez',
      en: 'Chess',
      es: 'Ajedrez',
      fr: 'Échecs',
      de: 'Schach',
      it: 'Scacchi',
      ru: 'Шахматы',
      zh: '国际象棋',
      ja: 'チェス',
      ko: '체스',
      ar: 'الشطرنج',
      hi: 'शतरंज',
      tr: 'Satranç',
      nl: 'Schaken',
      pl: 'Szachy',
      uk: 'Шахи',
    },
  },
  {
    triggers: ['dama', 'damas', 'checkers', 'dames', 'шашки', '跳棋', 'チェッカー', '체커', 'دامة', 'चेकर्स', 'dammen', 'warcaby'],
    translations: {
      pt: 'Dama',
      en: 'Checkers',
      es: 'Damas',
      fr: 'Dames',
      de: 'Dame',
      it: 'Dama',
      ru: 'Шашки',
      zh: '跳棋',
      ja: 'チェッカー',
      ko: '체커',
      ar: 'الدامة',
      hi: 'चेकर्स',
      tr: 'Dama',
      nl: 'Dammen',
      pl: 'Warcaby',
      uk: 'Шашки',
    },
  },
  {
    triggers: ['convite', 'convidar', 'invite', 'invitación', 'invitation', 'einladung', 'invito', 'приглашение', '邀请', '招待', '초대', 'دعوة', 'निमंत्रण', 'davet', 'uitnodiging', 'zaproszenie', 'запрошення'],
    translations: {
      pt: 'convite',
      en: 'invite',
      es: 'invitación',
      fr: 'invitation',
      de: 'Einladung',
      it: 'invito',
      ru: 'приглашение',
      zh: '邀请',
      ja: '招待',
      ko: '초대',
      ar: 'دعوة',
      hi: 'निमंत्रण',
      tr: 'davet',
      nl: 'uitnodiging',
      pl: 'zaproszenie',
      uk: 'запрошення',
    },
  },
  {
    triggers: ['sala', 'room', 'salle', 'raum', 'stanza', 'комната', '房间', 'ルーム', '방', 'غرفة', 'कमरा', 'oda', 'kamer', 'pokój', 'кімната'],
    translations: {
      pt: 'sala',
      en: 'room',
      es: 'sala',
      fr: 'salle',
      de: 'Raum',
      it: 'stanza',
      ru: 'комната',
      zh: '房间',
      ja: 'ルーム',
      ko: '방',
      ar: 'غرفة',
      hi: 'कमरा',
      tr: 'oda',
      nl: 'kamer',
      pl: 'pokój',
      uk: 'кімната',
    },
  },
  {
    triggers: ['bom jogo', 'good game', 'buen juego', 'bon jeu', 'gutes spiel', 'buon gioco', 'хорошей игры', '好局', '良いゲーム', '좋은 게임', 'لعبة جيدة', 'अच्छा खेल', 'iyi oyunlar', 'goed spel', 'dobra gra', 'гарна гра'],
    translations: {
      pt: 'bom jogo',
      en: 'good game',
      es: 'buen juego',
      fr: 'bon jeu',
      de: 'gutes Spiel',
      it: 'buon gioco',
      ru: 'хорошей игры',
      zh: '好局',
      ja: '良いゲーム',
      ko: '좋은 게임',
      ar: 'لعبة جيدة',
      hi: 'अच्छा खेल',
      tr: 'iyi oyunlar',
      nl: 'goed spel',
      pl: 'dobra gra',
      uk: 'гарна гра',
    },
  },
  {
    triggers: ['quem quer', 'who wants', 'quién quiere', 'quien quiere', 'qui veut', 'wer will', 'chi vuole', 'кто хочет', '谁想', '誰か', '누가', 'من يريد', 'कौन चाहता है', 'kim ister', 'wie wil', 'kto chce', 'хто хоче'],
    translations: {
      pt: 'quem quer',
      en: 'who wants',
      es: 'quién quiere',
      fr: 'qui veut',
      de: 'wer will',
      it: 'chi vuole',
      ru: 'кто хочет',
      zh: '谁想',
      ja: '誰か',
      ko: '누가',
      ar: 'من يريد',
      hi: 'कौन चाहता है',
      tr: 'kim ister',
      nl: 'wie wil',
      pl: 'kto chce',
      uk: 'хто хоче',
    },
  },
  {
    triggers: ['jogar', 'play', 'jugar', 'jouer', 'spielen', 'giocare', 'играть', '玩', 'プレイ', '게임', 'يلعب', 'खेलना', 'oynamak', 'spelen', 'zagrać', 'грати'],
    translations: {
      pt: 'jogar',
      en: 'play',
      es: 'jugar',
      fr: 'jouer',
      de: 'spielen',
      it: 'giocare',
      ru: 'играть',
      zh: '玩',
      ja: 'プレイ',
      ko: '게임',
      ar: 'اللعب',
      hi: 'खेलना',
      tr: 'oynamak',
      nl: 'spelen',
      pl: 'grać',
      uk: 'грати',
    },
  },
  {
    triggers: ['agora', 'now', 'ahora', 'maintenant', 'jetzt', 'adesso', 'сейчас', '现在', '今', '지금', 'الآن', 'अभी', 'şimdi', 'nu', 'teraz', 'зараз'],
    translations: {
      pt: 'agora',
      en: 'now',
      es: 'ahora',
      fr: 'maintenant',
      de: 'jetzt',
      it: 'adesso',
      ru: 'сейчас',
      zh: '现在',
      ja: '今',
      ko: '지금',
      ar: 'الآن',
      hi: 'अभी',
      tr: 'şimdi',
      nl: 'nu',
      pl: 'teraz',
      uk: 'зараз',
    },
  },
  {
    triggers: ['amigo', 'amigos', 'friend', 'friends', 'ami', 'freund', 'amico', 'друг', '朋友', '友達', '친구', 'صديق', 'दोस्त', 'arkadaş', 'vriend', 'przyjaciel', 'друзі'],
    translations: {
      pt: 'amigo',
      en: 'friend',
      es: 'amigo',
      fr: 'ami',
      de: 'Freund',
      it: 'amico',
      ru: 'друг',
      zh: '朋友',
      ja: '友達',
      ko: '친구',
      ar: 'صديق',
      hi: 'दोस्त',
      tr: 'arkadaş',
      nl: 'vriend',
      pl: 'przyjaciel',
      uk: 'друг',
    },
  },
  {
    triggers: ['partida', 'match', 'partie', 'partita', 'партия', '比赛', '試合', '경기', 'مباراة', 'मैच', 'maç', 'wedstrijd', 'partia', 'партія'],
    translations: {
      pt: 'partida',
      en: 'match',
      es: 'partida',
      fr: 'partie',
      de: 'Partie',
      it: 'partita',
      ru: 'партия',
      zh: '比赛',
      ja: '試合',
      ko: '경기',
      ar: 'مباراة',
      hi: 'मैच',
      tr: 'maç',
      nl: 'wedstrijd',
      pl: 'partia',
      uk: 'партія',
    },
  },
  {
    triggers: ['estou pronto', 'pronto', 'ready', 'listo', 'prêt', 'bereit', 'готовый', 'готов', '准备好了', '準備OK', '준비됐어요', 'جاهز', 'तैयार', 'hazırım', 'klaar', 'gotowy', 'готовий'],
    translations: {
      pt: 'pronto',
      en: 'ready',
      es: 'listo',
      fr: 'prêt',
      de: 'bereit',
      it: 'pronto',
      ru: 'готов',
      zh: '准备好了',
      ja: '準備完了',
      ko: '준비 완료',
      ar: 'جاهز',
      hi: 'तैयार',
      tr: 'hazır',
      nl: 'klaar',
      pl: 'gotowy',
      uk: 'готовий',
    },
  },
  {
    triggers: ['vamos', "let's go", 'vamos allá', 'allons-y', 'los geht', 'andiamo', 'поехали', '走吧', '行こう', '갑시다', 'هيا بنا', 'चलो', 'hadi', 'kom op', 'dawaj', 'поїхали'],
    translations: {
      pt: 'vamos lá',
      en: "let's go",
      es: '¡vamos!',
      fr: 'allons-y !',
      de: "los geht's!",
      it: 'andiamo!',
      ru: 'поехали!',
      zh: '开始吧！',
      ja: 'さあ行こう！',
      ko: '갑시다!',
      ar: 'هيا بنا!',
      hi: 'चलो!',
      tr: 'hadi!',
      nl: 'kom op!',
      pl: 'zaczynamy!',
      uk: 'поїхали!',
    },
  },
  {
    triggers: ['sim', 'yes', 'sí', 'oui', 'ja', 'sì', 'да', '是', 'はい', '네', 'نعم', 'हाँ', 'evet', 'tak', 'так'],
    translations: {
      pt: 'sim',
      en: 'yes',
      es: 'sí',
      fr: 'oui',
      de: 'ja',
      it: 'sì',
      ru: 'да',
      zh: '是的',
      ja: 'はい',
      ko: '네',
      ar: 'نعم',
      hi: 'हाँ',
      tr: 'evet',
      nl: 'ja',
      pl: 'tak',
      uk: 'так',
    },
  },
  {
    triggers: ['não', 'nao', 'no', 'non', 'nein', 'нет', '不', 'いいえ', '아니요', 'لا', 'नहीं', 'hayır', 'nee', 'nie', 'ні'],
    translations: {
      pt: 'não',
      en: 'no',
      es: 'no',
      fr: 'non',
      de: 'nein',
      it: 'no',
      ru: 'нет',
      zh: '不',
      ja: 'いいえ',
      ko: '아니요',
      ar: 'لا',
      hi: 'नहीं',
      tr: 'hayır',
      nl: 'nee',
      pl: 'nie',
      uk: 'ні',
    },
  },
];

const TRANSLATED_FROM_LABEL: Record<LangCode, string> = {
  pt: 'Tradução automática',
  en: 'Translated',
  es: 'Traducido',
  fr: 'Traduit',
  de: 'Übersetzt',
  it: 'Tradotto',
  ru: 'Перевод',
  zh: '翻译',
  ja: '翻訳',
  ko: '번역',
  ar: 'مترجم',
  hi: 'अनुवाद',
  tr: 'Çeviri',
  nl: 'Vertaald',
  pl: 'Tłumaczenie',
  uk: 'Переклад',
};

export function detectMessageLanguage(text: string, hintLang?: LangCode): LangCode {
  const trimmed = text.trim();
  if (!trimmed) return hintLang || 'pt';

  // 1. Exact phrasebook match
  const exact = NORMALIZED_PHRASE_LOOKUP.get(normalizeForMatch(trimmed));
  if (exact) return exact.lang;

  // 2. Non-Latin script detection
  if (/[\u3040-\u30FF]/.test(trimmed)) return 'ja';
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(trimmed)) return 'ko';
  if (/[\u4E00-\u9FFF]/.test(trimmed)) return 'zh';
  if (/[\u0600-\u06FF]/.test(trimmed)) return 'ar';
  if (/[\u0900-\u097F]/.test(trimmed)) return 'hi';
  if (/[\u0400-\u04FF]/.test(trimmed)) {
    if (/[іїєґІЇЄҐ]/.test(trimmed) || /\b(привіт|дякую|грати|шахи|шашки|кімната)\b/i.test(trimmed)) {
      return 'uk';
    }
    return 'ru';
  }

  // 3. Distinctive Latin scripts & high-signal keywords
  const lower = trimmed.toLowerCase();
  if (/[ğışİ]/.test(trimmed) || /\b(merhaba|satranç|oynamak|teşekkürler|bol şans)\b/i.test(lower)) {
    return 'tr';
  }
  if (/[ąćęłńóśźż]/.test(trimmed) || /\b(cześć|szachy|warcaby|zagrać|powodzenia|dzięki)\b/i.test(lower)) {
    return 'pl';
  }
  if (/[äöüß]/.test(trimmed) || /\b(hallo|schach|spielen|viel glück|danke|bereit)\b/i.test(lower)) {
    return 'de';
  }
  if (/[¿¡ñ]/.test(trimmed) || /\b(hola|ajedrez|damas|jugar|buena suerte|gracias|sala)\b/i.test(lower)) {
    if (/\b(olá|bora|xadrez|velha|valeu|obrigado|quem)\b/i.test(lower)) return 'pt';
    return 'es';
  }
  if (/\b(bonjour|salut|échecs|dames|jouer|bonne chance|merci|allons)\b/i.test(lower)) {
    return 'fr';
  }
  if (/\b(ciao|scacchi|giocare|buona fortuna|grazie|stanza|andiamo)\b/i.test(lower)) {
    return 'it';
  }
  if (/\b(hoi|schaken|dammen|spelen|succes|bedankt|potje|kamer)\b/i.test(lower)) {
    return 'nl';
  }
  if (/[ãõç]/.test(trimmed) || /\b(olá|ola|bora|xadrez|velha|jogar|quem|valeu|obrigado|convite|tudo bem|beleza|partiu)\b/i.test(lower)) {
    return 'pt';
  }
  if (/\b(hello|hey|chess|checkers|play|who wants|good luck|match|room|nice move|invite|ready|thanks)\b/i.test(lower)) {
    return 'en';
  }

  return hintLang && isValidLangCode(hintLang) ? hintLang : 'pt';
}

export function translateMessage(
  text: string,
  sourceLang: LangCode,
  targetLang: LangCode,
): string {
  const trimmed = text.trim();
  if (!trimmed || sourceLang === targetLang) return trimmed;

  // 1. Exact phrasebook translation (100% fluent native translation)
  const exact = NORMALIZED_PHRASE_LOOKUP.get(normalizeForMatch(trimmed));
  if (exact) {
    return PHRASEBOOK[exact.key][targetLang] || trimmed;
  }

  // 2. Expression-level substitution for custom user messages
  let translated = trimmed;
  let matchCount = 0;

  // Sort triggers longest first to preserve multi-word phrases
  const orderedRules = [...CUSTOM_EXPRESSIONS].map((rule) => ({
    ...rule,
    triggers: [...rule.triggers].sort((a, b) => b.length - a.length),
  }));

  for (const rule of orderedRules) {
    const replacement = rule.translations[targetLang];
    if (!replacement) continue;
    for (const trig of rule.triggers) {
      const isLatin = /^[a-z0-9\s'’-]+$/i.test(trig);
      const escaped = trig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = isLatin
        ? new RegExp(`(?<![\\p{L}])${escaped}(?![\\p{L}])`, 'giu')
        : new RegExp(escaped, 'giu');
      if (regex.test(translated)) {
        translated = translated.replace(regex, replacement);
        matchCount += 1;
        break;
      }
    }
  }

  if (matchCount > 0 && translated.toLowerCase() !== trimmed.toLowerCase()) {
    return translated;
  }

  // 3. Fallback when an arbitrary slang/custom phrase has no glossary hit
  const targetMeta = getLangMeta(targetLang);
  const srcMeta = getLangMeta(sourceLang);
  return `${targetMeta.flag} [${TRANSLATED_FROM_LABEL[targetLang]} ${srcMeta.shortLabel}→${targetMeta.shortLabel}]: ${trimmed}`;
}
