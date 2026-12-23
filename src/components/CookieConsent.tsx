"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const KEY = "albizia-cookie-consent";

export function CookieConsent() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Reads browser-only storage after mount (avoids a hydration mismatch).
    /* eslint-disable react-hooks/set-state-in-effect */
    try {
      setShow(window.localStorage.getItem(KEY) === null);
    } catch {
      setShow(false);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // "necessary" desliga a contagem de visitas (ver analytics-client.ts).
  function escolher(valor: "accepted" | "necessary") {
    try {
      window.localStorage.setItem(KEY, valor);
      if (valor === "necessary") {
        window.localStorage.removeItem("albizia-vid");
        window.sessionStorage.removeItem("albizia-ses");
      }
    } catch {
      /* ignore */
    }
    setShow(false);
  }

  if (!show || pathname?.startsWith("/admin")) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-content/10 bg-surface/95 px-6 py-4 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 sm:flex-row sm:justify-between">
        <p className="text-[12px] leading-relaxed text-content/60">
          Guardamos no seu aparelho o que a loja precisa para funcionar, como o carrinho, e contamos
          as visitas. A contagem você pode recusar. Saiba mais na{" "}
          <Link href="/privacidade" className="underline underline-offset-2 hover:text-content">
            Política de Privacidade
          </Link>
          .
        </p>
        <div className="flex shrink-0 gap-2 pr-14">
          <button
            onClick={() => escolher("necessary")}
            className="border border-content px-4 py-2.5 text-[12px] uppercase tracking-[0.1em] hover:bg-content hover:text-surface"
          >
            Só o necessário
          </button>
          <button
            onClick={() => escolher("accepted")}
            className="border border-content bg-content px-5 py-2.5 text-[12px] uppercase tracking-[0.1em] text-surface hover:opacity-90"
          >
            Aceitar
          </button>
        </div>
      </div>
    </div>
  );
}
