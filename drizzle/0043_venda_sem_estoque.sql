ALTER TABLE "order_items" ADD COLUMN "a_buscar" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "vender_sem_estoque" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "dias_preparo" integer DEFAULT 0 NOT NULL;