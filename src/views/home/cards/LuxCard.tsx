import Image from "next/image";
import { MemberAvatar } from "@/components/primitives/MemberAvatar";
import { DiscordChip } from "@/components/primitives/DiscordChip";
import type { MemberCardProps } from "./types";

/* ── Lux: Violet Crown // Aura Sovereign ─────────────────────── */
export function LuxCard({ m, copied, onCopy }: MemberCardProps) {
  return (
    <div className="relative flex h-full flex-col overflow-hidden border border-purple-900 bg-slate-950 p-5 shadow-[0_0_30px_rgba(168,85,247,0.2)] transition-all duration-500 hover:border-purple-500/70 hover:shadow-[0_0_60px_rgba(168,85,247,0.5)]">
      {/* Fondo con textura sutil de aurora */}
      <div className="absolute inset-0">
        <Image
          src={m.avatar.src}
          alt=""
          fill
          className="object-cover opacity-25 transition-transform duration-700 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-purple-900/40 via-slate-900 to-indigo-900/30" />
      </div>

      {/* Destellos de aurora */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.15),transparent_40%)]" />
        <div className="absolute bottom-0 right-0 w-full h-full bg-[radial-gradient(ellipse_at_bottom_left,rgba(232,121,249,0.1),transparent_40%)]" />
      </div>

      {/* Glow aura */}
      <div className="pointer-events-none absolute -inset-4 rounded-3xl border border-purple-400/20 opacity-30" />
      <div className="pointer-events-none absolute top-0 left-0 w-20 h-20 rounded-full bg-purple-400/20 blur-sm" />
      <div className="pointer-events-none absolute bottom-0 right-0 w-16 h-16 rounded-full bg-fuchsia-400/15 blur-sm" />

      {/* Header */}
      <div className="relative flex items-center justify-between font-mono text-[9px] tracking-[0.3em] text-purple-300">
        <span className="text-purple-400">AURA // VIOLET CROWN</span>
        <DiscordChip member={m} copied={copied} onCopy={onCopy} />
      </div>

      {/* Contenido inferior */}
      <div className="relative mt-auto pt-4">
        <MemberAvatar member={m} />
        <h3 className="lux-name mt-2 font-serif text-3xl font-bold tracking-tight text-purple-100 drop-shadow-[0_0_15px_rgba(168,85,247,0.8)] sm:text-4xl">
          {m.displayName}
        </h3>
        <p className="mt-1 text-xs text-purple-300/80 font-mono">{m.role}</p>
        <p className="mt-3 border-l-2 border-purple-500/80 pl-3 font-serif text-sm italic text-purple-100/90 leading-snug">
          "{m.quote}"
        </p>
        <div className="mt-4 flex items-center justify-between font-mono text-[9px] tracking-wider text-purple-400">
          <span>LUXURIUM</span>
          <span>{m.status ?? "ONLINE"}</span>
        </div>
      </div>
      <span aria-hidden className="gll-tear" />
    </div>
  );
}