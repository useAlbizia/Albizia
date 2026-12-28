import { eq } from "drizzle-orm";
import { db } from "./db/client";
import { siteSettings, legalPages } from "./db/schema";

export type SiteSettings = {
  companyName: string;
  cnpj: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  storeUf: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  whatsapp: string;
  announcementText: string;
  announcementActive: boolean;
  shippingFlatCents: number;
  freeShippingThresholdCents: number;
  lowStockThreshold: number;
  venderSemEstoque: boolean;
  diasPreparo: number;
  diasPronta: number;
  introEnabled: boolean;
  brandSlideEnabled: boolean;
  brandSlidePosition: "first" | "last";
};

const DEFAULTS: SiteSettings = {
  companyName: "ALBIZIA",
  cnpj: "",
  contactEmail: "",
  contactPhone: "",
  address: "",
  storeUf: "",
  instagram: "",
  facebook: "",
  tiktok: "",
  whatsapp: "",
  announcementText: "",
  announcementActive: false,
  shippingFlatCents: 0,
  freeShippingThresholdCents: 0,
  lowStockThreshold: 3,
  venderSemEstoque: false,
  diasPreparo: 0,
  diasPronta: 0,
  introEnabled: true,
  brandSlideEnabled: true,
  brandSlidePosition: "last",
};

export async function getSiteSettings(): Promise<SiteSettings> {
  const row = await db.query.siteSettings.findFirst({ where: eq(siteSettings.id, 1) });
  if (!row) return DEFAULTS;
  return {
    companyName: row.companyName,
    cnpj: row.cnpj,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    address: row.address,
    storeUf: row.storeUf,
    instagram: row.instagram,
    facebook: row.facebook,
    tiktok: row.tiktok,
    whatsapp: row.whatsapp,
    announcementText: row.announcementText,
    announcementActive: row.announcementActive,
    shippingFlatCents: row.shippingFlatCents,
    freeShippingThresholdCents: row.freeShippingThresholdCents,
    lowStockThreshold: row.lowStockThreshold,
    venderSemEstoque: row.venderSemEstoque,
    diasPreparo: row.diasPreparo,
    diasPronta: row.diasPronta,
    introEnabled: row.introEnabled,
    brandSlideEnabled: row.brandSlideEnabled,
    brandSlidePosition: row.brandSlidePosition === "first" ? "first" : "last",
  };
}

export type LegalPage = { slug: string; title: string; body: string };

export const LEGAL_SLUGS = ["termos", "privacidade", "trocas"] as const;

export async function getLegalPage(slug: string): Promise<LegalPage | undefined> {
  const row = await db.query.legalPages.findFirst({ where: eq(legalPages.slug, slug) });
  if (!row) return undefined;
  return { slug: row.slug, title: row.title, body: row.body };
}

export async function getLegalPages(): Promise<LegalPage[]> {
  const rows = await db.query.legalPages.findMany();
  const order = new Map<string, number>(LEGAL_SLUGS.map((s, i) => [s, i]));
  return rows
    .map((r) => ({ slug: r.slug, title: r.title, body: r.body }))
    .sort((a, b) => (order.get(a.slug) ?? 9) - (order.get(b.slug) ?? 9));
}
