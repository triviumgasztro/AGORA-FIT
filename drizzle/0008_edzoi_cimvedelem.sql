-- 5. csomag: a rendelés szállítási címe csak a vendégé (és az adminé).
-- Eddig az agora_app szerepkör (vendég és edző) oszlopszinten olvashatta az orders.address_snapshot mezőt; az edző
-- a sorhoz a vendégei rendelésein keresztül hozzá is fért. Az alkalmazás nem kérte le, de az adatbázis sem engedi többé:
-- a vendég a saját rendelése címét egy szűk függvényen át kapja meg. Nem töröl és nem ír át adatot.

REVOKE SELECT (address_snapshot) ON orders FROM agora_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_my_order_address(oid integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.address_snapshot FROM orders o
  WHERE o.id = oid AND app_role() = 'ugyfel' AND o.customer_id = app_customer_id()
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_my_order_address(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_my_order_address(integer) TO agora_app;
