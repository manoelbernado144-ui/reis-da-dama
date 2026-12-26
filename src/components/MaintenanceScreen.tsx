import React from 'react';
import { Lock, PauseCircle } from 'lucide-react';
import { SITE_MAINTENANCE_MESSAGE } from '../lib/maintenanceMode';

import crestImg from '../assets/images/crest_reis_dama_1795994181132.jpg';

export const MaintenanceScreen: React.FC = () => {
  return (
    <main className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#06070A] px-4 py-10 text-zinc-100 select-none">
      {/* Subtle architectural dark-gold ambient backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_45%_at_50%_20%,rgba(212,175,55,0.12)_0%,rgba(6,7,10,0)_72%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#D4AF37]/50 to-transparent"
      />

      <section className="relative z-10 w-full max-w-lg rounded-3xl border border-[#D4AF37]/30 bg-[#0D1017]/95 p-8 text-center shadow-[0_28px_80px_rgba(0,0,0,0.75)] sm:p-11">
        {/* Platform Crest */}
        <div className="mx-auto flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-[#D4AF37]/45 bg-[#141821] shadow-[0_0_28px_rgba(212,175,55,0.18)]">
          <img
            src={crestImg}
            alt="REIS DA DAMA"
            className="h-full w-full object-cover"
          />
        </div>

        <div className="mt-5 font-display text-xs font-extrabold tracking-[0.28em] text-[#D4AF37] uppercase">
          REIS DA DAMA
        </div>

        <div className="mx-auto mt-6 inline-flex items-center gap-2 rounded-lg border border-[#D4AF37]/30 bg-[#1A160B] px-3.5 py-1.5 text-[11px] font-bold tracking-wider text-[#F3D06B] uppercase">
          <PauseCircle className="h-3.5 w-3.5 text-[#D4AF37]" />
          <span>Acesso Pausado</span>
        </div>

        <h1 className="mt-5 text-2xl font-black tracking-tight text-white sm:text-3xl leading-snug">
          {SITE_MAINTENANCE_MESSAGE}
        </h1>

        <div className="mx-auto mt-7 h-px w-24 bg-gradient-to-r from-transparent via-[#D4AF37]/45 to-transparent" />

        <div className="mt-6 flex items-center justify-center gap-2 text-xs font-medium text-zinc-400">
          <Lock className="h-3.5 w-3.5 text-[#D4AF37]/80 shrink-0" />
          <span>Login, cadastros, depósitos e partidas estão temporariamente desativados.</span>
        </div>
      </section>
    </main>
  );
};
