"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db/client";
import { siteSettings, legalPages } from "@/lib/db/schema";
import { logAudit } from "@/lib/audit";

export type ContentState = { ok?: boolean; error?: string };

const settingsSchema = z.object({
  companyName: z.string().max(120).default(""),
  cnpj: z.string().max(30).default(""),
  contactEmail: z.string().max(160).default(""),
  contactPhone: z.string().max(40).default(""),
  address: z.string().max(240).default(""),
  // UF de despacho, usada para decidir o CFOP da nota (5102 dentro do
  // estado, 6102 para fora). Normalizada para maiúscula aqui para a
  // comparação em lib/fiscal.ts não depender de como foi digitado.
  storeUf: z
    .string()
    .max(2)
    .default("")
    .transform((v) => v.trim().toUpperCase()),
  instagram: z.string().max(60).default(""),
  facebook: z.string().max(120).default(""),
  tiktok: z.string().max(60).default(""),
  whatsapp: z.string().max(30).default(""),
  announcementText: z.string().max(160).default(""),
  announcementActive: z.coerce.boolean().default(false),
  lowStockThreshold: z.coerce.number().int().min(0).default(3),
  venderSemEstoque: z.coerce.boolean().default(false),
  diasPreparo: z.coerce.number().int().min(0).max(30).default(0),
  diasPronta: z.coerce.number().int().min(0).max(30).default(0),
});

export async function saveSettings(
  _prev: ContentState,
  formData: FormData
): Promise<ContentState> {
  await requireAdmin();
  const parsed = settingsSchema.safeParse({
    companyName: formData.get("companyName") ?? "",
    cnpj: formData.get("cnpj") ?? "",
    contactEmail: formData.get("contactEmail") ?? "",
    contactPhone: formData.get("contactPhone") ?? "",
    address: formData.get("address") ?? "",
    storeUf: formData.get("storeUf") ?? "",
    instagram: formData.get("instagram") ?? "",
    facebook: formData.get("facebook") ?? "",
    tiktok: formData.get("tiktok") ?? "",
    whatsapp: formData.get("whatsapp") ?? "",
    announcementText: formData.get("announcementText") ?? "",
    announcementActive: formData.get("announcementActive") ? true : false,
    lowStockThreshold: formData.get("lowStockThreshold") ?? 3,
    venderSemEstoque: formData.get("venderSemEstoque") ? true : false,
    diasPreparo: formData.get("diasPreparo") ?? 0,
    diasPronta: formData.get("diasPronta") ?? 0,
  });
  if (!parsed.success) return { error: "Dados inválidos." };
  if (parsed.data.diasPreparo < parsed.data.diasPronta) {
    return { error: "O prazo de quando falta peça não pode ser menor que o da pronta entrega." };
  }

  const values = { ...parsed.data, updatedAt: new Date() };

  await db
    .insert(siteSettings)
    .values({ id: 1, ...values })
    .onConflictDoUpdate({ target: siteSettings.id, set: values });

  await logAudit({ action: "settings.save", entity: "site_settings", entityId: "1" });
  revalidatePath("/", "layout"); // footer shows everywhere
  return { ok: true };
}

const legalSchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1, "Título obrigatório"),
  body: z.string().default(""),
});

export async function saveLegalPage(
  _prev: ContentState,
  formData: FormData
): Promise<ContentState> {
  await requireAdmin();
  const parsed = legalSchema.safeParse({
    slug: formData.get("slug"),
    title: formData.get("title"),
    body: formData.get("body") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  await db
    .update(legalPages)
    .set({ title: parsed.data.title, body: parsed.data.body, updatedAt: new Date() })
    .where(eq(legalPages.slug, parsed.data.slug));

  revalidatePath(`/${parsed.data.slug}`);
  revalidatePath("/admin/conteudo");
  return { ok: true };
}
