"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db/client";
import { banners, siteSettings } from "@/lib/db/schema";
import { logAudit } from "@/lib/audit";

export type BannerState = { ok?: boolean; error?: string };

function refresh() {
  revalidatePath("/"); // home
  revalidatePath("/admin/banners");
}

// As medidas são as proporções exatas do banner na home (ver HeroBanners).
const TAMANHOS = { computador: [2560, 1000], celular: [1080, 1440] } as const;

// Compresses an uploaded image to a wide hero JPEG and stores it in the
// product-images bucket (banners/ folder), returning the public URL.
async function uploadImage(file: File, onde: keyof typeof TAMANHOS = "computador"): Promise<string> {
  const buf = Buffer.from(await file.arrayBuffer());
  const jpeg = await sharp(buf)
    .rotate()
    .resize(TAMANHOS[onde][0], TAMANHOS[onde][1], { fit: "cover", position: "attention" })
    .jpeg({ quality: 82 })
    .toBuffer();
  const path = `banners/${randomUUID()}.jpg`;
  const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const res = await fetch(`${SUPA}/storage/v1/object/product-images/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, "Content-Type": "image/jpeg", "x-upsert": "true" },
    body: jpeg,
  });
  if (!res.ok) throw new Error(`upload ${res.status}`);
  return `${SUPA}/storage/v1/object/public/product-images/${path}`;
}

function fields(formData: FormData) {
  return {
    title: String(formData.get("title") ?? "").trim(),
    subtitle: String(formData.get("subtitle") ?? "").trim(),
    ctaLabel: String(formData.get("ctaLabel") ?? "").trim(),
    ctaHref: String(formData.get("ctaHref") ?? "").trim(),
    align: (String(formData.get("align") ?? "center") as "left" | "center" | "right"),
  };
}

export async function createBanner(_prev: BannerState, formData: FormData): Promise<BannerState> {
  await requireAdmin();
  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0) return { error: "Envie uma imagem." };
  if (file.size > 10 * 1024 * 1024) return { error: "Imagem muito grande (máx. 10MB)." };

  const fileCel = formData.get("imageMobile");

  let imageUrl: string;
  let mobileImageUrl: string | null = null;
  try {
    imageUrl = await uploadImage(file);
    if (fileCel instanceof File && fileCel.size > 0) mobileImageUrl = await uploadImage(fileCel, "celular");
  } catch {
    return { error: "Falha ao enviar a imagem. Tente novamente." };
  }

  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${banners.sortOrder}), -1)::int` })
    .from(banners);
  await db.insert(banners).values({ imageUrl, mobileImageUrl, ...fields(formData), sortOrder: (max ?? -1) + 1 });
  await logAudit({ action: "banner.create", entity: "banner" });
  refresh();
  return { ok: true };
}

export async function updateBanner(id: string, _prev: BannerState, formData: FormData): Promise<BannerState> {
  await requireAdmin();
  const file = formData.get("image");
  const set: Record<string, unknown> = {
    ...fields(formData),
    sortOrder: Math.round(Number(formData.get("sortOrder") ?? 0)) || 0,
  };
  if (file instanceof File && file.size > 0) {
    try {
      set.imageUrl = await uploadImage(file);
    } catch {
      return { error: "Falha ao enviar a nova imagem." };
    }
  }
  const fileCel = formData.get("imageMobile");
  if (fileCel instanceof File && fileCel.size > 0) {
    try {
      set.mobileImageUrl = await uploadImage(fileCel, "celular");
    } catch {
      return { error: "Falha ao enviar a foto do celular." };
    }
  }
  await db.update(banners).set(set).where(eq(banners.id, id));
  await logAudit({ action: "banner.update", entity: "banner", entityId: id });
  refresh();
  return { ok: true };
}

export async function toggleBanner(id: string, active: boolean) {
  await requireAdmin();
  await db.update(banners).set({ active }).where(eq(banners.id, id));
  // Fica na auditoria: um banner "sumido" do site agora tem explicação.
  await logAudit({ action: active ? "banner.mostrar" : "banner.esconder", entity: "banner", entityId: id });
  refresh();
}

export async function deleteBanner(id: string) {
  await requireAdmin();
  await db.delete(banners).where(eq(banners.id, id));
  await logAudit({ action: "banner.delete", entity: "banner", entityId: id });
  refresh();
}

/**
 * Abertura da árvore e slide da marca.
 *
 * As duas coisas são decisão de marca e mudam conforme a época (numa
 * campanha forte talvez a árvore vá para o fim; num lançamento, para o
 * começo), então ficam no painel em vez de presas no código.
 */
export async function saveHomeMarca(_prev: BannerState, formData: FormData): Promise<BannerState> {
  await requireAdmin();

  const introEnabled = formData.get("introEnabled") === "on";
  const brandSlideEnabled = formData.get("brandSlideEnabled") === "on";
  const brandSlidePosition = formData.get("brandSlidePosition") === "first" ? "first" : "last";

  await db
    .update(siteSettings)
    .set({ introEnabled, brandSlideEnabled, brandSlidePosition, updatedAt: new Date() })
    .where(eq(siteSettings.id, 1));

  await logAudit({
    action: "settings.home_marca",
    entity: "site_settings",
    entityId: "1",
    detail: { introEnabled, brandSlideEnabled, brandSlidePosition },
  });
  refresh();
  return { ok: true };
}
