ALTER TABLE "collections" ALTER COLUMN "slug" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
DROP TYPE "public"."product_line";