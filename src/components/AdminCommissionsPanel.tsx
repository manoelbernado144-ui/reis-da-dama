import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Building2,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Plus,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useCurrency } from '../lib/currency';
import { formatBrl, parseMoneyInputToCents } from '../lib/format';
import { type AdminAuthSource } from '../lib/adminDirect';
import { fetchCarteiraAdmFromSupabase, supabase } from '../lib/supabase';
import { AdminHouseEarningsCard } from './AdminHouseEarningsCard';
import { AdminPlatformProfitsSection } from './AdminPlatformProfitsSection';

export interface AdminCommissionRecord {
  id: string;
  id_jogador: string;
  email: string;
  playerName: string;
  gameName: string;
  roomCode: string;
  stakeCents: number;
  totalPrizeCents: number;
  commission10Cents: number;
  playerPayout90Cents: number;
  status: 'pago';
  data: string;
}

export interface AdminSavedWallet {
  id: string;
  nome: string;
  chavePix: string;
  tipo: string;
  createdAt: string;
}

export interface AdminSavedBank {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  nome: string;
  cpf: string;
  chavePix: string;
  createdAt: string;
}

export interface AdminCommissionWithdrawal {
  id: string;
  amountCents: number;
  destinationType: 'carteira' | 'banco';
  destinationId: string;
  destinationLabel: string;
  status: 'pendente' | 'pago';
  createdAt: string;
  paidAt?: string;
  pixKey?: string;
  pixKeyType?: string;
  pixHolderName?: string;
  bankInfo?: string;
  playerName?: string;
  playerEmail?: string;
  isPlayerWithdrawal?: boolean;
}

export interface AdminCommissionsSummary {
  commissionBalanceCents: number;
  totalEarnedCents: number;
  totalWithdrawnCents: number;
  pendingWithdrawalsCents: number;
  commissions: AdminCommissionRecord[];
  withdrawals: AdminCommissionWithdrawal[];
  wallets: AdminSavedWallet[];
  banks: AdminSavedBank[];
  supabaseComissoesConnected?: boolean;
}

interface AdminCommissionsPanelProps {
  mode: 'commissions' | 'wallets_banks' | 'admin_saques';
  adminToken: string;
  authSource?: AdminAuthSource;
  summary: AdminCommissionsSummary | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSessionExpired: (msg: string) => void;
  onGoToWalletsBanks: () => void;
  onGoToSaques?: () => void;
}

const WALLET_TYPE_OPTIONS = [
  'CPF',
  'CNPJ',
  'E-mail',
  'Telefone',
  'Chave Aleatória',
  'Carteira Digital',
];

function formatDateTimePt(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminCommissionsPanel: React.FC<AdminCommissionsPanelProps> = ({
  mode,
  adminToken,
  authSource = 'api',
  summary,
  loading,
  onRefresh,
  onSessionExpired,
  onGoToWalletsBanks,
  onGoToSaques,
}) => {
  const { formatMoney } = useCurrency();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  async function handleCopyPixKey(rowId: string, keyValue: string) {
    const clean = keyValue.trim();
    if (!clean) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clean);
      } else {
        throw new Error('Clipboard unavailable');
      }
      setCopiedKeyId(rowId);
      window.setTimeout(() => setCopiedKeyId((prev) => (prev === rowId ? null : prev)), 2200);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedKeyId(rowId);
        window.setTimeout(() => setCopiedKeyId((prev) => (prev === rowId ? null : prev)), 2200);
      } catch {
        // ignore
      }
    }
  }

  // Withdraw form inside "Meu Saldo de Comissões"
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('');
  const [selectedDestination, setSelectedDestination] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);
  const [saquesFilter, setSaquesFilter] = useState<'all' | 'pendente' | 'pago'>('all');

  // Report search
  const [reportSearch, setReportSearch] = useState('');

  // Add Wallet form
  const [walletNome, setWalletNome] = useState('');
  const [walletChavePix, setWalletChavePix] = useState('');
  const [walletTipo, setWalletTipo] = useState('CPF');
  const [savingWallet, setSavingWallet] = useState(false);
  const [deletingWalletId, setDeletingWalletId] = useState<string | null>(null);

  // Add Bank form
  const [bankBanco, setBankBanco] = useState('');
  const [bankAgencia, setBankAgencia] = useState('');
  const [bankConta, setBankConta] = useState('');
  const [bankNome, setBankNome] = useState('');
  const [bankCpf, setBankCpf] = useState('');
  const [bankChavePix, setBankChavePix] = useState('');
  const [savingBank, setSavingBank] = useState(false);
  const [deletingBankId, setDeletingBankId] = useState<string | null>(null);

  const [sbCarteiraSaldoCents, setSbCarteiraSaldoCents] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const syncCarteiraAdm = async () => {
      const snap = await fetchCarteiraAdmFromSupabase();
      if (active && snap.ok && snap.saldoCents !== null) {
        setSbCarteiraSaldoCents(snap.saldoCents);
      }
    };
    void syncCarteiraAdm();
    const intervalId = window.setInterval(() => {
      void syncCarteiraAdm();
    }, 8000);
    const channel = supabase
      .channel('admin-commissions-carteira-adm-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'carteira_adm' }, () => {
        void syncCarteiraAdm();
      })
      .subscribe();
    return () => {
      active = false;
      window.clearInterval(intervalId);
      void supabase.removeChannel(channel);
    };
  }, [summary]);

  const wallets = summary?.wallets ?? [];
  const banks = summary?.banks ?? [];
  const commissions = summary?.commissions ?? [];
  const withdrawals = summary?.withdrawals ?? [];
  const balanceCents =
    sbCarteiraSaldoCents !== null ? sbCarteiraSaldoCents : (summary?.commissionBalanceCents ?? 0);

  const destinationOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    for (const w of wallets) {
      opts.push({
        value: `carteira:${w.id}`,
        label: `Carteira · ${w.nome} (${w.tipo}) — PIX: ${w.chavePix}`,
      });
    }
    for (const b of banks) {
      opts.push({
        value: `banco:${b.id}`,
        label: `Banco · ${b.banco} · Ag ${b.agencia} · Conta ${b.conta} — ${b.nome} · PIX: ${b.chavePix}`,
      });
    }
    return opts;
  }, [wallets, banks]);

  const effectiveDestination =
    selectedDestination && destinationOptions.some((o) => o.value === selectedDestination)
      ? selectedDestination
      : destinationOptions[0]?.value || '';

  const filteredCommissions = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    if (!q) return commissions;
    return commissions.filter(
      (c) =>
        c.email.toLowerCase().includes(q) ||
        c.id_jogador.toLowerCase().includes(q) ||
        c.playerName.toLowerCase().includes(q),
    );
  }, [commissions, reportSearch]);

  async function handleCommissionWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    const amountCents = parseMoneyInputToCents(withdrawAmountInput);
    if (!amountCents || amountCents < 100) {
      setErrorMsg('Informe um valor válido para saque (mínimo R$ 1,00).');
      return;
    }
    if (amountCents > balanceCents) {
      setErrorMsg('Saldo de comissões insuficiente para este valor.');
      return;
    }
    if (!effectiveDestination) {
      setErrorMsg('Cadastre uma Carteira ou Banco em "Minhas Carteiras e Bancos" antes de sacar.');
      return;
    }

    const [destinationType, destinationId] = effectiveDestination.split(':') as [
      'carteira' | 'banco',
      string,
    ];

    setWithdrawing(true);
    try {
      const res = await fetch('/api/admin/commissions/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ amountCents, destinationType, destinationId }),
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        onSessionExpired(data.error || 'Sessão ADM expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível registrar o saque.');
        return;
      }
      setWithdrawAmountInput('');
      setWithdrawOpen(false);
      setFeedback(
        `Saque de ${formatBrl(amountCents)} registrado com status PENDENTE e descontado do seu Saldo de Comissões.`,
      );
      await onRefresh();
    } catch {
      setErrorMsg('Erro de rede ao registrar saque.');
    } finally {
      setWithdrawing(false);
    }
  }

  async function handleMarkWithdrawalPaid(id: string) {
    setErrorMsg(null);
    setFeedback(null);
    setMarkingPaidId(id);
    try {
      const res = await fetch(`/api/admin/commissions/withdrawals/${encodeURIComponent(id)}/mark-paid`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        onSessionExpired(data.error || 'Sessão ADM expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao marcar saque como pago.');
        return;
      }
      setFeedback('Saque marcado como PAGO.');
      await onRefresh();
    } catch {
      setErrorMsg('Erro de rede ao atualizar status do saque.');
    } finally {
      setMarkingPaidId(null);
    }
  }

  async function handleAddWallet(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    setSavingWallet(true);
    try {
      const res = await fetch('/api/admin/accounts/wallets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          nome: walletNome.trim(),
          chavePix: walletChavePix.trim(),
          tipo: walletTipo.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        onSessionExpired(data.error || 'Sessão ADM expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao salvar carteira.');
        return;
      }
      setWalletNome('');
      setWalletChavePix('');
      setWalletTipo('CPF');
      setFeedback('Carteira salva com sucesso! Ela já aparece nas opções de saque.');
      await onRefresh();
    } catch {
      setErrorMsg('Erro de rede ao salvar carteira.');
    } finally {
      setSavingWallet(false);
    }
  }

  async function handleDeleteWallet(id: string) {
    setErrorMsg(null);
    setFeedback(null);
    setDeletingWalletId(id);
    try {
      const res = await fetch(`/api/admin/accounts/wallets/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        onSessionExpired(data.error || 'Sessão ADM expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao excluir carteira.');
        return;
      }
      setFeedback('Carteira excluída.');
      await onRefresh();
    } catch {
      setErrorMsg('Erro de rede ao excluir carteira.');
    } finally {
      setDeletingWalletId(null);
    }
  }

  async function handleAddBank(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    setSavingBank(true);
    try {
      const res = await fetch('/api/admin/accounts/banks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          banco: bankBanco.trim(),
          agencia: bankAgencia.trim(),
          conta: bankConta.trim(),
          nome: bankNome.trim(),
          cpf: bankCpf.trim(),
          chavePix: bankChavePix.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        onSessionExpired(data.error || 'Sessão ADM expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao salvar banco.');
        return;
      }
      setBankBanco('');
      setBankAgencia('');
      setBankConta('');
      setBankNome('');
      setBankCpf('');
      setBankChavePix('');
      setFeedback('Banco salvo com sucesso! Ele já aparece nas opções de saque.');
      await onRefresh();
    } catch {
      setErrorMsg('Erro de rede ao salvar banco.');
    } finally {
      setSavingBank(false);
    }
  }

  async function handleDeleteBank(id: string) {
    setErrorMsg(null);
    setFeedback(null);
    setDeletingBankId(id);
    try {
      const res = await fetch(`/api/admin/accounts/banks/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as { error?: string };
      if (res.status === 401) {
        onSessionExpired(data.error || 'Sessão ADM expirada. Faça login novamente.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao excluir banco.');
        return;
      }
      setFeedback('Banco excluído.');
      await onRefresh();
    } catch {
      setErrorMsg('Erro de rede ao excluir banco.');
    } finally {
      setDeletingBankId(null);
    }
  }

  if (mode === 'wallets_banks') {
    return (
      <div className="mt-6 space-y-6">
        {errorMsg && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-300">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* CARTEIRAS */}
          <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <div className="flex items-center gap-2.5 border-b border-zinc-800 pb-3">
              <Wallet className="h-5 w-5 text-[#FACC15]" />
              <div>
                <h2 className="font-display text-xl font-extrabold text-white uppercase">
                  Minhas Carteiras
                </h2>
                <p className="text-xs text-zinc-400">
                  Adicione, visualize ou exclua suas carteiras PIX para saque
                </p>
              </div>
            </div>

            <form onSubmit={handleAddWallet} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-300">Nome</label>
                <input
                  type="text"
                  required
                  value={walletNome}
                  onChange={(e) => setWalletNome(e.target.value)}
                  placeholder="Ex: Mercado Pago Principal"
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300">Chave PIX</label>
                  <input
                    type="text"
                    required
                    value={walletChavePix}
                    onChange={(e) => setWalletChavePix(e.target.value)}
                    placeholder="CPF, e-mail, telefone ou aleatória"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300">Tipo</label>
                  <select
                    value={walletTipo}
                    onChange={(e) => setWalletTipo(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white focus:border-[#FACC15] focus:outline-none"
                  >
                    {WALLET_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingWallet}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#FACC15] px-4 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308] disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>{savingWallet ? 'Salvando...' : 'Adicionar Carteira'}</span>
              </button>
            </form>

            <div className="mt-5 space-y-2.5">
              <div className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
                Carteiras Cadastradas ({wallets.length})
              </div>
              {wallets.length === 0 ? (
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 px-4 py-5 text-center text-xs text-zinc-500">
                  Nenhuma carteira cadastrada ainda.
                </div>
              ) : (
                wallets.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white">{w.nome}</span>
                        <span className="rounded border border-[#FACC15]/35 bg-[#FACC15]/10 px-2 py-0.5 text-[10px] font-bold text-[#FACC15] uppercase">
                          {w.tipo}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-xs break-all text-zinc-300">
                        PIX: {w.chavePix}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deletingWalletId === w.id}
                      onClick={() => void handleDeleteWallet(w.id)}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 text-xs font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Excluir</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* BANCOS */}
          <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
            <div className="flex items-center gap-2.5 border-b border-zinc-800 pb-3">
              <Building2 className="h-5 w-5 text-emerald-400" />
              <div>
                <h2 className="font-display text-xl font-extrabold text-white uppercase">
                  Meus Bancos
                </h2>
                <p className="text-xs text-zinc-400">
                  Adicione, visualize ou exclua suas contas bancárias para saque
                </p>
              </div>
            </div>

            <form onSubmit={handleAddBank} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-semibold text-zinc-300">Banco</label>
                  <input
                    type="text"
                    required
                    value={bankBanco}
                    onChange={(e) => setBankBanco(e.target.value)}
                    placeholder="Ex: Nubank, Itaú"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300">Agência</label>
                  <input
                    type="text"
                    required
                    value={bankAgencia}
                    onChange={(e) => setBankAgencia(e.target.value)}
                    placeholder="0001"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300">Conta</label>
                  <input
                    type="text"
                    required
                    value={bankConta}
                    onChange={(e) => setBankConta(e.target.value)}
                    placeholder="123456-7"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300">Nome do Titular</label>
                  <input
                    type="text"
                    required
                    value={bankNome}
                    onChange={(e) => setBankNome(e.target.value)}
                    placeholder="Nome completo"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300">CPF</label>
                  <input
                    type="text"
                    required
                    value={bankCpf}
                    onChange={(e) => setBankCpf(e.target.value)}
                    placeholder="000.000.000-00"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300">Chave PIX</label>
                <input
                  type="text"
                  required
                  value={bankChavePix}
                  onChange={(e) => setBankChavePix(e.target.value)}
                  placeholder="Chave PIX vinculada a este banco"
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingBank}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-extrabold text-black uppercase hover:bg-emerald-400 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>{savingBank ? 'Salvando...' : 'Adicionar Banco'}</span>
              </button>
            </form>

            <div className="mt-5 space-y-2.5">
              <div className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
                Bancos Cadastrados ({banks.length})
              </div>
              {banks.length === 0 ? (
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 px-4 py-5 text-center text-xs text-zinc-500">
                  Nenhum banco cadastrado ainda.
                </div>
              ) : (
                banks.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3.5"
                  >
                    <div className="min-w-0 space-y-0.5 text-xs">
                      <div className="text-sm font-bold text-white">
                        {b.banco}{' '}
                        <span className="font-mono text-xs font-normal text-zinc-400">
                          · Ag {b.agencia} · Conta {b.conta}
                        </span>
                      </div>
                      <div className="text-zinc-300">
                        {b.nome} · CPF: <span className="font-mono">{b.cpf}</span>
                      </div>
                      <div className="font-mono break-all text-emerald-300">
                        PIX: {b.chavePix}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deletingBankId === b.id}
                      onClick={() => void handleDeleteBank(b.id)}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 text-xs font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Excluir</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const filteredWithdrawals = useMemo(() => {
    if (saquesFilter === 'all') return withdrawals;
    return withdrawals.filter((w) => w.status === saquesFilter);
  }, [withdrawals, saquesFilter]);

  const balanceCardSection = (
    <div className="rounded-xl border border-[#FACC15]/45 bg-[#0D0D0F] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FACC15]/15 text-[#FACC15]">
            <Coins className="h-6 w-6" />
          </div>
          <div>
            <div className="text-xs font-bold tracking-wider text-[#FACC15] uppercase">
              Saldo Carteira ADM · Comissões (10%)
            </div>
            <div className="font-mono-num mt-0.5 text-3xl font-extrabold text-white">
              {formatMoney(balanceCents)}
            </div>
            {sbCarteiraSaldoCents !== null && (
              <div className="mt-0.5 text-[11px] font-medium text-emerald-400">
                Lido ao vivo da tabela <span className="font-mono">carteira_adm</span> (Supabase)
              </div>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
              <span>
                Total acumulado 10%:{' '}
                <strong className="font-mono-num text-emerald-400">
                  {formatMoney(summary?.totalEarnedCents ?? 0)}
                </strong>
              </span>
              <span>·</span>
              <span>
                Total sacado:{' '}
                <strong className="font-mono-num text-zinc-200">
                  {formatMoney(summary?.totalWithdrawnCents ?? 0)}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setWithdrawOpen((v) => !v);
              setErrorMsg(null);
              setFeedback(null);
            }}
            className="flex min-h-[44px] items-center gap-2 rounded-lg bg-[#FACC15] px-5 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
          >
            <ArrowUpCircle className="h-4 w-4" />
            <span>{withdrawOpen ? 'Fechar Saque' : 'Sacar'}</span>
          </button>

          <button
            type="button"
            onClick={onGoToWalletsBanks}
            className="flex min-h-[44px] items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-4 text-xs font-bold text-zinc-200 hover:border-[#FACC15] hover:text-[#FACC15]"
          >
            <Building2 className="h-4 w-4" />
            <span>Carteiras e Bancos</span>
          </button>

          {mode === 'commissions' && onGoToSaques && (
            <button
              type="button"
              onClick={onGoToSaques}
              className="flex min-h-[44px] items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-4 text-xs font-bold text-zinc-200 hover:border-emerald-400 hover:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Ver Saques ({withdrawals.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Withdraw Form */}
      {withdrawOpen && (
        <form
          onSubmit={handleCommissionWithdraw}
          className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950 p-4"
        >
          {destinationOptions.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-300">
              <span>
                Você ainda não cadastrou nenhuma Carteira ou Banco. Cadastre primeiro em{' '}
                <strong className="text-[#FACC15]">Minhas Carteiras e Bancos</strong> para sacar.
              </span>
              <button
                type="button"
                onClick={onGoToWalletsBanks}
                className="min-h-[38px] rounded-lg bg-[#FACC15] px-3.5 text-xs font-extrabold text-black uppercase hover:bg-[#EAB308]"
              >
                Cadastrar agora
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-6">
                <label className="block text-xs font-semibold text-zinc-300">
                  Para qual Banco ou Carteira sacar
                </label>
                <select
                  value={effectiveDestination}
                  onChange={(e) => setSelectedDestination(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-zinc-800 bg-black px-3 text-xs text-white focus:border-[#FACC15] focus:outline-none"
                >
                  {destinationOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-zinc-300">
                    Valor do Saque (R$)
                  </label>
                  {balanceCents > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setWithdrawAmountInput((balanceCents / 100).toFixed(2).replace('.', ','))
                      }
                      className="text-[11px] font-bold text-[#FACC15] hover:underline"
                    >
                      Usar tudo
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={withdrawAmountInput}
                  onChange={(e) => setWithdrawAmountInput(e.target.value)}
                  placeholder="10,00"
                  className="font-mono-num mt-1 min-h-[42px] w-full rounded-lg border border-zinc-800 bg-black px-3 text-sm font-bold text-white placeholder-zinc-600 focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={withdrawing || balanceCents < 100}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-extrabold text-black uppercase hover:bg-emerald-400 disabled:opacity-50"
                >
                  <ArrowUpCircle className="h-4 w-4" />
                  <span>{withdrawing ? 'Processando...' : 'Confirmar Saque'}</span>
                </button>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );

  // MODE: 'admin_saques' — Aba Saques dedicada do ADM
  if (mode === 'admin_saques') {
    const pendingCount = withdrawals.filter((w) => w.status === 'pendente').length;
    const paidCount = withdrawals.filter((w) => w.status === 'pago').length;
    return (
      <div className="mt-6 space-y-6">
        {errorMsg && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-300">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
            {feedback}
          </div>
        )}

        {balanceCardSection}

        <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-extrabold text-white uppercase">
                Saques do ADM
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Histórico de saques das suas comissões · Somente visualização + marcar como Pago
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'all', label: `Todos (${withdrawals.length})` },
                  { id: 'pendente', label: `Pendentes (${pendingCount})` },
                  { id: 'pago', label: `Pagos (${paidCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSaquesFilter(tab.id)}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-extrabold uppercase transition-colors ${
                    saquesFilter === tab.id
                      ? 'bg-[#FACC15] text-black'
                      : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-950 font-bold tracking-wider text-zinc-400 uppercase">
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Solicitante</th>
                  <th className="px-4 py-3 text-right">Valor</th>
                  <th className="px-4 py-3">Chave Pix Completa / Dados Bancários</th>
                  <th className="px-4 py-3 text-right">Status</th>
                  <th className="px-4 py-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {loading && !summary ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                      Carregando saques...
                    </td>
                  </tr>
                ) : filteredWithdrawals.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                      Nenhum saque registrado neste filtro ainda.
                    </td>
                  </tr>
                ) : (
                  filteredWithdrawals.map((w) => {
                    const resolvedPixKey = (w.pixKey || '').trim();
                    const copyTarget = resolvedPixKey || w.destinationLabel;
                    const isCopied = copiedKeyId === w.id;
                    return (
                      <tr key={w.id} className="transition-colors hover:bg-zinc-900/50">
                        <td className="font-mono-num px-4 py-3 whitespace-nowrap text-zinc-300">
                          {formatDateTimePt(w.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                                w.isPlayerWithdrawal
                                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                                  : 'border-[#FACC15]/40 bg-[#FACC15]/15 text-[#FACC15]'
                              }`}
                            >
                              {w.isPlayerWithdrawal ? 'Jogador' : 'ADM'}
                            </span>
                            <span className="font-semibold text-white">
                              {w.playerName || w.pixHolderName || (w.isPlayerWithdrawal ? 'Jogador' : 'Comissão ADM')}
                            </span>
                          </div>
                          {w.playerEmail && (
                            <div className="mt-0.5 text-[11px] text-zinc-400">{w.playerEmail}</div>
                          )}
                          {w.pixHolderName && w.pixHolderName !== w.playerName && (
                            <div className="mt-0.5 text-[11px] text-[#FACC15]">
                              Titular: {w.pixHolderName}
                            </div>
                          )}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-sm font-extrabold whitespace-nowrap text-[#FACC15]">
                          {formatMoney(w.amountCents)}
                        </td>
                        <td className="px-4 py-3 text-zinc-200">
                          {resolvedPixKey ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                {w.pixKeyType && (
                                  <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] uppercase">
                                    {w.pixKeyType}
                                  </span>
                                )}
                                <span className="font-mono text-xs font-bold break-all select-all text-white">
                                  {resolvedPixKey}
                                </span>
                              </div>
                              {w.bankInfo && (
                                <div className="text-[11px] text-zinc-400">
                                  Dados bancários: {w.bankInfo}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="break-words text-zinc-200">{w.destinationLabel}</div>
                          )}
                          {w.status === 'pendente' && copyTarget && (
                            <button
                              type="button"
                              onClick={() => void handleCopyPixKey(w.id, copyTarget)}
                              className="mt-2 inline-flex min-h-[30px] items-center gap-1.5 rounded-md border border-[#FACC15]/50 bg-[#FACC15]/15 px-2.5 py-1 text-[11px] font-extrabold text-[#FACC15] transition-colors hover:bg-[#FACC15] hover:text-black"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Chave Copiada!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>Copiar Chave</span>
                                </>
                              )}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {w.status === 'pago' ? (
                            <span className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-400 uppercase">
                              Pago
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded border border-[#FACC15]/40 bg-[#FACC15]/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#FACC15] uppercase">
                              Pendente
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {w.status === 'pendente' ? (
                            <button
                              type="button"
                              disabled={markingPaidId === w.id}
                              onClick={() => void handleMarkWithdrawalPaid(w.id)}
                              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-[11px] font-extrabold text-black uppercase hover:bg-emerald-400 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{markingPaidId === w.id ? 'Salvando...' : 'Marcar como Pago'}</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-zinc-500">
                              {w.paidAt ? `Pago em ${formatDateTimePt(w.paidAt)}` : 'Concluído'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // MODE: 'commissions' — Meu Saldo de Comissões + Relatório de Usuários (Comissões 10% / 90%)
  return (
    <div className="mt-6 space-y-6">
      {errorMsg && (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
          {feedback}
        </div>
      )}

      {/* CARD: MEU SALDO DE COMISSÕES + BOTÃO SACAR */}
      {balanceCardSection}

      {/* SEÇÃO: COMISSÃO E LUCROS DA PLATAFORMA (`platform_settings`, `admin_profit_summary`, `admin_ledger`) */}
      <AdminPlatformProfitsSection
        adminToken={adminToken}
        authSource={authSource}
        onSessionExpired={onSessionExpired}
      />

      {/* CARD: LUCRO TOTAL DA CASA (10%) + HISTÓRICO POR PARTIDA (admin_earnings) */}
      <AdminHouseEarningsCard
        adminToken={adminToken}
        authSource={authSource}
        onSessionExpired={onSessionExpired}
      />

      {/* RELATÓRIO DE USUÁRIOS (COMISSÕES 10% / 90%) */}
      <div className="rounded-xl border border-zinc-800 bg-[#0D0D0F] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-white uppercase">
              Relatório de Usuários — Comissões 10%
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Divisão automática por partida vencida: 90% vai para o SALDO do jogador e 10% vai automaticamente para o caixa do ADM (saldo_taxas)
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="Buscar por Email ou ID..."
              className="min-h-[40px] w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pr-3 pl-9 text-xs text-white placeholder-zinc-500 focus:border-[#FACC15] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-950 font-bold tracking-wider text-zinc-400 uppercase">
                <th className="px-3.5 py-3">Data</th>
                <th className="px-3.5 py-3">Email</th>
                <th className="px-3.5 py-3">ID</th>
                <th className="px-3.5 py-3 text-right">Valor da partida</th>
                <th className="px-3.5 py-3 text-right">Prêmio total</th>
                <th className="px-3.5 py-3 text-right">Seus 10%</th>
                <th className="px-3.5 py-3 text-right">Pagamento jogador 90%</th>
                <th className="px-3.5 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {loading && !summary ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-zinc-400">
                    Carregando relatório de comissões...
                  </td>
                </tr>
              ) : filteredCommissions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-zinc-400">
                    Nenhuma comissão registrada ainda. Assim que um jogador vencer uma partida, a divisão 90%/10% aparecerá aqui automaticamente.
                  </td>
                </tr>
              ) : (
                filteredCommissions.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-zinc-900/50">
                    <td className="font-mono-num px-3.5 py-3 whitespace-nowrap text-zinc-300">
                      {formatDateTimePt(row.data)}
                    </td>
                    <td className="px-3.5 py-3 font-medium text-white">{row.email || '—'}</td>
                    <td className="px-3.5 py-3 font-mono text-zinc-400">{row.id_jogador || '—'}</td>
                    <td className="font-mono-num px-3.5 py-3 text-right whitespace-nowrap text-zinc-200">
                      {formatMoney(row.stakeCents)}
                    </td>
                    <td className="font-mono-num px-3.5 py-3 text-right font-bold whitespace-nowrap text-white">
                      {formatMoney(row.totalPrizeCents)}
                    </td>
                    <td className="font-mono-num px-3.5 py-3 text-right font-extrabold whitespace-nowrap text-[#FACC15]">
                      {formatMoney(row.commission10Cents)}
                    </td>
                    <td className="font-mono-num px-3.5 py-3 text-right font-bold whitespace-nowrap text-emerald-400">
                      {formatMoney(row.playerPayout90Cents)}
                    </td>
                    <td className="px-3.5 py-3 text-right whitespace-nowrap">
                      <span className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-extrabold text-emerald-400 uppercase">
                        Pago
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
