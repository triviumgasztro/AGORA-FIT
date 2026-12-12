-- A new delivery address starts in Tatabánya, 2800 (both stay editable). Only the column defaults change:
-- no stored address is touched, and an order keeps its own address snapshot.
ALTER TABLE "delivery_profiles" ALTER COLUMN "postal_code" SET DEFAULT '2800';--> statement-breakpoint
ALTER TABLE "delivery_profiles" ALTER COLUMN "city" SET DEFAULT 'Tatabánya';
