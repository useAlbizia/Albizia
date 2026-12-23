"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";

const KEY = "albizia-announcement-dismissed";

export function AnnouncementBar({ text }: { text: string }) {
  const pathname = usePathname();
  // Vem do servidor já visível, para não empurrar a página depois de carregada.
  // Quem já fechou este texto não vê: o script do layout marca data-aviso no
  // <html> antes da primeira pintura (regra em globals.css).
  const [dismissed, setDismissed] = useState(false);

  if (!text.trim() || dismissed || pathname?.startsWith("/admin")) return null;

  return (
    <div className="aviso-topo relative bg-content px-10 py-2.5 text-center text-surface">
      <span className="text-[11px] uppercase tracking-[0.18em]">{text}</span>
      <button
        onClick={() => {
          try {
            window.localStorage.setItem(KEY, text);
          } catch {
            /* ignore */
          }
          setDismissed(true);
        }}
        aria-label="Fechar aviso"
        className="absolute right-4 top-1/2 -translate-y-1/2 text-surface/70 transition-colors hover:text-surface"
      >
        ✕
      </button>
    </div>
  );
}
