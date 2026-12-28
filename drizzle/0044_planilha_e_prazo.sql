CREATE TABLE "planilha_ligacao" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"chave_hash" text NOT NULL,
	"planilha_id" text DEFAULT '' NOT NULL,
	"inicio_em" timestamp with time zone DEFAULT now() NOT NULL,
	"ultima_em" timestamp with time zone,
	"link_aberto" boolean DEFAULT true NOT NULL,
	"estado" jsonb
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "planilha_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "planilha_cancelar" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "dias_preparo" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "prazo_entrega_dias" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "planilha_peca" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "planilha_cor" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "dias_pronta" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "planilha_ligacao" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "site_settings" SET "dias_pronta" = 1 WHERE "id" = 1 AND "dias_preparo" > 0;--> statement-breakpoint
UPDATE "products" AS p SET "planilha_peca" = v.peca, "planilha_cor" = v.cor FROM (VALUES
	('egipcia-branca', 'Egípcia', 'Branco'),
	('egipcia-azul-escuro', 'Egípcia', 'Azul'),
	('egipcia-oliva', 'Egípcia', 'Verde Musgo'),
	('egipcia-preta', 'Egípcia', 'Preto'),
	('egipcia-areia', 'Egípcia', 'Bege'),
	('regata-branca', 'Regata', 'Branco'),
	('regata-preta', 'Regata', 'Preto'),
	('regata-grafite', 'Regata', 'Cinza'),
	('regata-oliva', 'Regata', 'Verde Militar'),
	('regata-marrom', 'Regata', 'Marrom'),
	('oversized-grafite', 'Oversized', 'Cinza'),
	('oversized-branca', 'Oversized', 'Branco'),
	('oversized-vinho', 'Oversized', 'Vinho'),
	('oversized-oliva', 'Oversized', 'Verde Militar'),
	('oversized-taupe', 'Oversized', 'Marrom'),
	('oversized-cinza-claro', 'Oversized', 'Azul Bebê'),
	('manga-over-azul', 'Manga Over', 'Azul'),
	('manga-over-preta', 'Manga Over', 'Preto'),
	('manga-over-clara', 'Manga Over', 'Bege'),
	('manga-over-caramelo', 'Manga Over', 'Caramelo'),
	('manga-over-branca', 'Manga Over', 'Branco')
) AS v(slug, peca, cor) WHERE p."slug" = v.slug;
