import React, { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  MessageSquareOff,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatSupabaseAuthError, supabase } from '../lib/supabase';
import type { User } from '../types';

interface RulesModalProps {
  open: boolean;
  user: User | null;
  token: string | null;
  mustAccept?: boolean;
  onAccepted: (updatedUser: User) => void;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  open,
  user,
  token,
  mustAccept = false,
  onAccepted,
  onClose,
}) => {
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const alreadyAccepted = Boolean(user?.rulesAcceptedAt);

  const handleAccept = async () => {
    if (!token || !user) {
      setError('Faça login para aceitar as Regras da Plataforma.');
      return;
    }
    if (!checked) {
      setError('Marque a caixa confirmando que leu e concorda com as regras.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const acceptedAt = new Date().toISOString();
      const { error: updateErr } = await supabase.auth.updateUser({
        data: { rules_accepted_at: acceptedAt },
      });
      if (updateErr) {
        setError(`Supabase Auth: ${formatSupabaseAuthError(updateErr)}`);
        return;
      }
      onAccepted({ ...user, rulesAcceptedAt: acceptedAt });
    } catch (err) {
      setError(`Erro ao salvar aceite das regras: ${formatSupabaseAuthError(err)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-zinc-950 border border-amber-500/40 rounded-lg shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-zinc-950/95 border-b border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
              <Scale className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="font-display text-2xl text-white tracking-wide">
                REGRAS DA PLATAFORMA
              </h2>
              <p className="text-xs text-zinc-400">
                {mustAccept && !alreadyAccepted
                  ? 'Aceite obrigatório antes de iniciar partidas apostadas ou convites.'
                  : 'Normas de conduta, tempo de jogo, apostas P2P e moderação.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white rounded-md hover:bg-zinc-900 transition-colors"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm text-zinc-300">
          {mustAccept && !alreadyAccepted && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed">
                Para garantir partidas justas em R$ no <strong>Reis da Dama</strong>, todo jogador
                precisa ler e aceitar as regras abaixo antes de entrar em qualquer sala.
              </p>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-amber-400 font-semibold text-xs uppercase tracking-wider">
                <Clock className="w-4 h-4" />
                1. Tempo &amp; Relógio
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                <strong>Jogo da Velha:</strong> 15 segundos por jogada. Se o tempo acabar, o jogador
                perde por tempo. <strong>Xadrez:</strong> 10 minutos por jogador no relógio; estourar
                o relógio resulta em derrota. <strong>Dama:</strong> 15 segundos por jogada; 2
                estouros encerram a partida por abandono.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4" />
                2. Apostas P2P &amp; Empates
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Todas as partidas apostadas são validadas pelo servidor. Em caso de{' '}
                <strong>empate</strong> (velha no 3×3, afogamento, repetição tripla ou empate
                acordado no Xadrez), o valor apostado é <strong>devolvido integralmente</strong> aos
                2 jogadores.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-rose-400 font-semibold text-xs uppercase tracking-wider">
                <Ban className="w-4 h-4" />
                3. Política de Abandono (Auto-Ban)
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Sair de uma partida em andamento sem usar o botão <strong>Desistir</strong> ou
                deixar o tempo esgotar conta como <strong>abandono</strong>. Ao acumular{' '}
                <strong className="text-rose-300">3 abandonos</strong>, a conta recebe{' '}
                <strong className="text-rose-300">banimento automático de 1 dia</strong>.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-zinc-900/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center gap-2 text-sky-400 font-semibold text-xs uppercase tracking-wider">
                <MessageSquareOff className="w-4 h-4" />
                4. Chat &amp; Anti-Fraude
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                É estritamente proibido enviar <strong>palavrões, ofensas ou spam</strong> no chat
                geral ou da partida, bem como qualquer <strong>tentativa de fraude</strong>, conluio
                ou manipulação de saldo. Infrações ficam registradas para a moderação.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-rose-950/35 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
            <strong className="text-rose-300">Punições e Suspensão:</strong> A administração pode
            aplicar suspensões de <strong>1 dia, 7 dias, 30 dias ou Permanente</strong> em caso de
            violação das regras. Contas suspensas ficam bloqueadas para login, partidas e saques.
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
              {error}
            </div>
          )}

          {alreadyAccepted ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                Você já aceitou as Regras da Plataforma em{' '}
                {user?.rulesAcceptedAt
                  ? new Date(user.rulesAcceptedAt).toLocaleString('pt-BR')
                  : ''}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold uppercase tracking-wider"
              >
                Fechar
              </button>
            </div>
          ) : (
            <div className="space-y-4 pt-2 border-t border-zinc-800">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    setChecked(e.target.checked);
                    setError(null);
                  }}
                  className="mt-0.5 w-4 h-4 accent-amber-500 rounded cursor-pointer"
                />
                <span className="text-xs text-zinc-200 leading-relaxed">
                  Li e concordo com todas as <strong>Regras da Plataforma</strong>, incluindo o
                  limite de tempo por jogada, a política de 3 abandonos (banimento automático de 1
                  dia), a proibição de xingamentos no chat e as medidas anti-fraude.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={loading || !checked || !token}
                  onClick={handleAccept}
                  className="px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-bold text-xs uppercase tracking-wider transition-colors"
                >
                  {loading ? 'Salvando...' : 'Aceitar Regras e Jogar'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
