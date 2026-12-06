export interface F1TeamLivery {
  id: string;
  name: string;
  shortCode: string;
  hex: string;
  accentHex: string;
  primaryColor: number;
  accentColor: number;
  underglowColor: number;
}

export const F1_MAX_PLAYERS = 8;

export const F1_TEAMS: F1TeamLivery[] = [
  {
    id: 'red',
    name: 'Scuderia Vermelha',
    shortCode: 'FER',
    hex: '#DC0000',
    accentHex: '#FACC15',
    primaryColor: 0xdc0000,
    accentColor: 0xfacc15,
    underglowColor: 0xef4444,
  },
  {
    id: 'blue',
    name: 'Red Bull Azul',
    shortCode: 'RBR',
    hex: '#1E40AF',
    accentHex: '#EF4444',
    primaryColor: 0x1e40af,
    accentColor: 0xef4444,
    underglowColor: 0x3b82f6,
  },
  {
    id: 'teal',
    name: 'Mercedes Petronas',
    shortCode: 'MER',
    hex: '#00D2BE',
    accentHex: '#E2E8F0',
    primaryColor: 0x00d2be,
    accentColor: 0xe2e8f0,
    underglowColor: 0x2dd4bf,
  },
  {
    id: 'orange',
    name: 'McLaren Papaya',
    shortCode: 'MCL',
    hex: '#FF8000',
    accentHex: '#0EA5E9',
    primaryColor: 0xff8000,
    accentColor: 0x0ea5e9,
    underglowColor: 0xf97316,
  },
  {
    id: 'green',
    name: 'Aston Racing Green',
    shortCode: 'AMR',
    hex: '#006F62',
    accentHex: '#A3E635',
    primaryColor: 0x006f62,
    accentColor: 0xa3e635,
    underglowColor: 0x10b981,
  },
  {
    id: 'pink',
    name: 'Alpine Rosa Neon',
    shortCode: 'ALP',
    hex: '#EC4899',
    accentHex: '#38BDF8',
    primaryColor: 0xec4899,
    accentColor: 0x38bdf8,
    underglowColor: 0xf472b6,
  },
  {
    id: 'gold',
    name: 'Lotus Preto & Ouro',
    shortCode: 'LOT',
    hex: '#EAB308',
    accentHex: '#18181B',
    primaryColor: 0xeab308,
    accentColor: 0x18181b,
    underglowColor: 0xfacc15,
  },
  {
    id: 'purple',
    name: 'Apex Roxo Turbo',
    shortCode: 'APX',
    hex: '#9333EA',
    accentHex: '#22D3EE',
    primaryColor: 0x9333ea,
    accentColor: 0x22d3ee,
    underglowColor: 0xa855f7,
  },
];

export function getF1TeamById(id: string | null | undefined): F1TeamLivery {
  if (!id) return F1_TEAMS[0];
  const normalized = id.trim().toLowerCase();
  return (
    F1_TEAMS.find(
      (t) =>
        t.id === normalized ||
        t.hex.toLowerCase() === normalized ||
        t.shortCode.toLowerCase() === normalized,
    ) || F1_TEAMS[0]
  );
}

export function pickFirstAvailableF1TeamId(takenColorIds: Iterable<string>): string {
  const taken = new Set<string>();
  for (const raw of takenColorIds) {
    taken.add(getF1TeamById(raw).id);
  }
  const free = F1_TEAMS.find((t) => !taken.has(t.id));
  return free ? free.id : F1_TEAMS[0].id;
}
