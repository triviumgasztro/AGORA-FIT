-- Induló audit (2026-12-22) – mélységi védelem: egy leadott rendelés árai, összesítése és kedvezményei a leadás után
-- nem módosíthatók, az admin közvetlen SQL-jével sem. (Eddig csak a vendég ágát ellenőrizte az adatbázis; az admin
-- szerepkör egy második kedvezményt is beszúrhatott, vagy átírhatta a végösszeget.) Az alkalmazás ezeket soha nem
-- írja: az állapotot és a fizetési állapotot igen (ezek szabadon maradnak), a visszatérítés külön táblában (refunds)
-- készül, az ételcsere pedig a régi áron, új tétellel. Kivétel a „system” környezet (migráció, kezdőadat).
CREATE OR REPLACE FUNCTION trg_orders_prices_frozen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') = 'system' THEN
    RETURN NEW;
  END IF;
  IF (NEW.number, NEW.customer_id, NEW.created_at, NEW.mode, NEW.frequency, NEW.packaging, NEW.first_date, NEW.last_date,
      NEW.meal_count, NEW.meals_subtotal, NEW.packaging_total, NEW.drop_count, NEW.delivery_total, NEW.discount_total,
      NEW.total, NEW.pricing_settings_id, NEW.coupon_rule_id)
     IS DISTINCT FROM
     (OLD.number, OLD.customer_id, OLD.created_at, OLD.mode, OLD.frequency, OLD.packaging, OLD.first_date, OLD.last_date,
      OLD.meal_count, OLD.meals_subtotal, OLD.packaging_total, OLD.drop_count, OLD.delivery_total, OLD.discount_total,
      OLD.total, OLD.pricing_settings_id, OLD.coupon_rule_id) THEN
    RAISE EXCEPTION 'A leadott rendelés árai és összesítése nem módosíthatók. Visszatérítést a rendelés oldalán lehet előkészíteni.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS orders_prices_frozen ON orders;
--> statement-breakpoint
CREATE TRIGGER orders_prices_frozen BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION trg_orders_prices_frozen();
--> statement-breakpoint
-- A kedvezménysor csak a vendég saját rendelésének leadásakor keletkezhet (ott az order_discounts_place ellenőriz,
-- halmozás nélkül – D8); utólag senki nem ad hozzá, nem ír át és nem töröl, csak a „system” környezet.
CREATE OR REPLACE FUNCTION trg_order_discounts_frozen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r text := coalesce(nullif(app_role(), ''), 'system');
BEGIN
  IF r = 'system' OR (TG_OP = 'INSERT' AND r = 'ugyfel') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'A rendelés kedvezményei a leadás után nem módosíthatók.' USING ERRCODE = 'check_violation';
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS order_discounts_frozen ON order_discounts;
--> statement-breakpoint
CREATE TRIGGER order_discounts_frozen BEFORE INSERT OR UPDATE OR DELETE ON order_discounts
  FOR EACH ROW EXECUTE FUNCTION trg_order_discounts_frozen();
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_orders_prices_frozen(), trg_order_discounts_frozen() FROM PUBLIC;
