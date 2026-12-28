"use client";

import { useActionState } from "react";
import { saveSettings, saveLegalPage, type ContentState } from "./_actions";
import type { SiteSettings, LegalPage } from "@/lib/settings";

const initial: ContentState = {};
const input =
  "border border-content/30 bg-transparent px-4 py-3 text-sm outline-none focus:border-content";

function Status({ state }: { state: ContentState }) {
  if (state.error) return <p className="text-[13px] text-content/70">{state.error}</p>;
  if (state.ok) return <p className="text-[13px] text-content/50">Salvo ✓</p>;
  return null;
}

export function SettingsForm({ settings }: { settings: SiteSettings }) {
  const [state, action, pending] = useActionState(saveSettings, initial);
  return (
    <form action={action} className="flex max-w-lg flex-col gap-3">
      <label className="text-[11px] uppercase tracking-[0.2em] text-content/50">Empresa</label>
      <input name="companyName" defaultValue={settings.companyName} placeholder="Nome/Razão social" className={input} />
      <input name="cnpj" defaultValue={settings.cnpj} placeholder="CNPJ" className={input} />
      <input name="address" defaultValue={settings.address} placeholder="Endereço" className={input} />
      <div className="flex flex-col gap-1">
        <input name="storeUf" defaultValue={settings.storeUf ?? ""} maxLength={2} placeholder="UF de onde você despacha (ex: SP)" className={`${input} uppercase`} />
        <p className="text-[11px] text-content/40">
          Define o CFOP da nota fiscal: venda dentro do estado usa 5102, para fora usa 6102.
        </p>
      </div>
      <label className="mt-3 text-[11px] uppercase tracking-[0.2em] text-content/50">Contato</label>
      <input name="contactEmail" defaultValue={settings.contactEmail} placeholder="E-mail de contato" className={input} />
      <input name="contactPhone" defaultValue={settings.contactPhone} placeholder="Telefone" className={input} />
      <input name="instagram" defaultValue={settings.instagram} placeholder="Instagram (ex: @albizia)" className={input} />
      <input name="facebook" defaultValue={settings.facebook} placeholder="Facebook (URL ou usuário)" className={input} />
      <input name="tiktok" defaultValue={settings.tiktok} placeholder="TikTok (ex: @albizia)" className={input} />
      <input name="whatsapp" defaultValue={settings.whatsapp} placeholder="WhatsApp (só números, ex: 5511999999999)" className={input} />

      <label className="mt-3 text-[11px] uppercase tracking-[0.2em] text-content/50">Barra de aviso (topo)</label>
      <input
        name="announcementText"
        defaultValue={settings.announcementText}
        placeholder="Ex: Frete grátis nas compras acima de R$299"
        className={input}
      />
      <label className="flex items-center gap-2 text-[13px] text-content/70">
        <input
          type="checkbox"
          name="announcementActive"
          defaultChecked={settings.announcementActive}
          className="h-4 w-4 accent-content"
        />
        Exibir a barra de aviso no topo do site
      </label>

      <p className="mt-3 text-[11px] text-content/40">
        O frete (fixo ou Melhor Envio) agora é configurado na aba <strong>Frete</strong>.
      </p>

      <label className="mt-3 text-[11px] uppercase tracking-[0.2em] text-content/50">Estoque</label>
      <input
        name="lowStockThreshold"
        type="number"
        step="1"
        min="0"
        defaultValue={settings.lowStockThreshold}
        placeholder="Alerta de estoque baixo (unidades)"
        className={input}
      />
      <p className="-mt-1 text-[11px] text-content/40">
        Tamanhos com esta quantidade ou menos aparecem como “estoque baixo” no painel e no alerta diário.
      </p>
      <label className="flex items-center gap-2 text-[13px] text-content/70">
        <input
          type="checkbox"
          name="venderSemEstoque"
          defaultChecked={settings.venderSemEstoque}
          className="h-4 w-4 accent-content"
        />
        Vender mesmo sem estoque
      </label>
      <p className="-mt-1 text-[11px] text-content/40">
        Ligado, todos os tamanhos cadastrados ficam à venda, até 10 peças por tamanho em cada pedido. O e-mail de
        pedido novo diz quais peças buscar no fornecedor. O cliente vê só o prazo, sem o motivo.
      </p>
      <label htmlFor="diasPronta" className="mt-1 text-[13px] text-content/70">
        Dias úteis para postar quando todas as peças estão em estoque
      </label>
      <input
        id="diasPronta"
        name="diasPronta"
        type="number"
        step="1"
        min="0"
        max="30"
        defaultValue={settings.diasPronta}
        className={input}
      />
      <p className="-mt-1 text-[11px] text-content/40">A loja mostra “Pronta entrega” com este prazo.</p>
      <label htmlFor="diasPreparo" className="mt-1 text-[13px] text-content/70">
        Dias úteis para postar quando falta alguma peça
      </label>
      <input
        id="diasPreparo"
        name="diasPreparo"
        type="number"
        step="1"
        min="0"
        max="30"
        defaultValue={settings.diasPreparo}
        className={input}
      />
      <p className="-mt-1 text-[11px] text-content/40">
        Vale para o pedido inteiro, que sai em um envio só. Os dois são somados ao prazo da transportadora no checkout
        e no chat. Fornecedor fechado? Aumente este número até ele voltar.
      </p>

      <div className="mt-2 flex items-center gap-4">
        <button type="submit" disabled={pending} className="border border-content px-6 py-3 text-[13px] uppercase tracking-[0.2em] transition-colors hover:bg-content hover:text-surface disabled:opacity-50">
          {pending ? "Salvando..." : "Salvar dados"}
        </button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function LegalForm({ page }: { page: LegalPage }) {
  const [state, action, pending] = useActionState(saveLegalPage, initial);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="slug" value={page.slug} />
      <input name="title" defaultValue={page.title} className={input} />
      <textarea name="body" defaultValue={page.body} rows={10} className={input} />
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className="border border-content px-6 py-3 text-[13px] uppercase tracking-[0.2em] transition-colors hover:bg-content hover:text-surface disabled:opacity-50">
          {pending ? "Salvando..." : "Salvar página"}
        </button>
        <Status state={state} />
      </div>
    </form>
  );
}
