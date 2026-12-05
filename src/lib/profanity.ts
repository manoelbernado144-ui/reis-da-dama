const BANNED_WORDS = [
  'porra',
  'caralho',
  'krl',
  'puta',
  'puto',
  'putinha',
  'fdp',
  'filho da puta',
  'filha da puta',
  'viado',
  'veado',
  'bicha',
  'boiola',
  'arrombado',
  'arrombada',
  'cuzao',
  'cuzaum',
  'cuzinho',
  'buceta',
  'xoxota',
  'xota',
  'merda',
  'bosta',
  'desgraca',
  'desgracado',
  'desgracada',
  'corno',
  'corna',
  'vagabundo',
  'vagabunda',
  'piranha',
  'vadia',
  'otario',
  'otaria',
  'imbecil',
  'idiota',
  'babaca',
  'trouxa',
  'pau no cu',
  'vai tomar no cu',
  'tomar no cu',
  'vtnc',
  'vsf',
  'pqp',
  'cacete',
  'kct',
  'foda se',
  'fodase',
  'foder',
  'foda',
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'dick',
  'pussy',
  'cunt',
  'bastard',
  'mierda',
  'cabron',
  'pendejo',
  'pendeja',
  'gilipollas',
  'maricon',
  'chinga',
];

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseRepeats(input: string): string {
  return input.replace(/(.)\1{2,}/g, '$1$1');
}

export function containsProfanity(text: string): boolean {
  const normalized = normalizeText(text);
  if (!normalized) return false;
  const collapsed = collapseRepeats(normalized);
  const compact = collapsed.replace(/\s+/g, '');

  for (const word of BANNED_WORDS) {
    const cleanWord = normalizeText(word);
    if (!cleanWord) continue;
    if (cleanWord.includes(' ')) {
      if (collapsed.includes(cleanWord)) return true;
    } else {
      const regex = new RegExp(`\\b${cleanWord}\\b`, 'i');
      if (regex.test(collapsed)) return true;
      if (cleanWord.length >= 4 && compact.includes(cleanWord)) return true;
    }
  }
  return false;
}
