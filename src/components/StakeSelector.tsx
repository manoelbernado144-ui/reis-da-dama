import React from 'react';
import { Lock, Wallet } from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { STAKE_OPTIONS_CENTS, type User } from '../types';

interface StakeSelectorProps {
  user: User | null;
  selectedStakeCents: number;
  onSelectStake: (cents: number) => void;
  onRequireLogin: () => void;
  onOpenWallet: () => void;
}

export const StakeSelector: React.FC<StakeSelectorProps> = ({
  user,
  selectedStakeCents,
  onSelectStake,
  onRequireLogin,
  onOpenWallet,
}) => {
  const { formatMoney } = useCurrency();
  const pot = selectedStakeCents * 2;
  const fee = Math.round(selectedStakeCents * 0.1);
  const winnerPayout = pot - fee;
  const hasBalance = Boolean(user && user.balanceCents >= selectedStakeCents);

  return (
    <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-xl font-bold tracking-wide text-[#FACC15] uppercase">
            Valor da Aposta (Obrigatório)
          </h3>
          <p className="text-xs text-zinc-400">
            Mínimo {formatMoney(200)} · Sem aposta não entra na partida. Vencedor leva o valor dos dois jogadores menos taxa.
          </p>
        </div>
        {user && (
          <div className="font-mono-num text-xs font-semibold text-zinc-300">
            Seu saldo: <span className="text-[#FACC15]">{formatMoney(user.balanceCents)}</span>
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {STAKE_OPTIONS_CENTS.map((val) => {
          const active = selectedStakeCents === val;
          return (
            <button
              key={val}
              type="button"
              onClick={() => onSelectStake(val)}
              className={`font-mono-num min-h-[44px] rounded-lg border px-2 text-xs font-extrabold transition-colors ${
                active
                  ? 'border-[#FACC15] bg-[#FACC15] text-black'
                  : 'border-zinc-800 bg-zinc-950 text-white hover:border-zinc-700'
              }`}
            >
              {formatMoney(val)}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs">
        <div className="text-zinc-300">
          Prêmio do vencedor:{' '}
          <span className="font-mono-num font-bold text-[#FACC15]">
            {formatMoney(winnerPayout)}
          </span>{' '}
          <span className="text-zinc-500">
            (Pote {formatMoney(pot)} − taxa {formatMoney(fee)})
          </span>
        </div>

        {!user ? (
          <button
            type="button"
            onClick={onRequireLogin}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#FACC15] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#EAB308]"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Entrar para Apostar</span>
          </button>
        ) : !hasBalance ? (
          <button
            type="button"
            onClick={onOpenWallet}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-emerald-400"
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>Saldo insuficiente · Recarregar via Pix</span>
          </button>
        ) : null}
      </div>
    </div>
  );
};

