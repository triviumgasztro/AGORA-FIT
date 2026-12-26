#!/usr/bin/env bash
# Visszaállítás mentésből ÜRES adatbázisba (H10, 2026-12-26). Meglévő adatot soha nem ír felül és nem töröl.
#
#   RESTORE_TARGET_URL=... RESTORE_CONFIRM=<cél adatbázis neve> scripts/restore.sh <mentés.dump>
#
# - A célt külön változó adja (RESTORE_TARGET_URL), nem a DATABASE_URL; ha a kettő egyezik, leáll.
# - A cél adatbázisnak üresnek kell lennie (nincs tábla a public és a drizzle sémában); ha nem az, leáll.
# - RESTORE_CONFIRM-ban vissza kell írni a cél adatbázis nevét (elírás ellen).
# - A négy alkalmazás-szerepkört (NOLOGIN) létrehozza, ha a célfürtben még nincsenek – a jogosultságok rájuk
#   hivatkoznak –, és tagjává teszi a visszaállító felhasználót (az alkalmazás ezzel a felhasználóval kapcsolódjon). Egy tranzakcióban állít vissza: hiba esetén a cél üres marad.
# - Utána: npm run ops:check a cél címével, majd az alkalmazás átállítása csak ellenőrzés után (lásd
#   docs/uzemeltetes-elokeszites.md).
set -euo pipefail
dump="${1:?Add meg a mentésfájlt.}"
: "${RESTORE_TARGET_URL:?Nincs RESTORE_TARGET_URL beállítva.}"
[ -f "$dump" ] || { echo "Nincs ilyen fájl: $dump" >&2; exit 2; }
case "$RESTORE_TARGET_URL" in postgres://*|postgresql://*) ;; *) echo "A RESTORE_TARGET_URL nem PostgreSQL-cím." >&2; exit 2 ;; esac
if [ -n "${DATABASE_URL:-}" ] && [ "$RESTORE_TARGET_URL" = "$DATABASE_URL" ]; then
  echo "A cél megegyezik a DATABASE_URL-lel (a futó alkalmazás adatbázisa): nem állítok vissza rá." >&2; exit 2
fi
q() { psql --no-psqlrc --quiet --tuples-only --no-align --dbname="$RESTORE_TARGET_URL" -v ON_ERROR_STOP=1 -c "$1"; }
name=$(q "select current_database()")
[ "${RESTORE_CONFIRM:-}" = "$name" ] || { echo "Megerősítés hiányzik: RESTORE_CONFIRM=$name" >&2; exit 2; }
tables=$(q "select count(*) from pg_tables where schemaname in ('public','drizzle')")
[ "$tables" = "0" ] || { echo "A(z) $name adatbázis nem üres ($tables tábla): nem írok felül adatot." >&2; exit 2; }
q "DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_app') THEN CREATE ROLE agora_app NOLOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_staff') THEN CREATE ROLE agora_staff NOLOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_kitchen') THEN CREATE ROLE agora_kitchen NOLOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_trainer') THEN CREATE ROLE agora_trainer NOLOGIN NOBYPASSRLS; END IF;
END \$\$" >/dev/null
# A tagságot a mentés nem tartalmazza; a migrációk is a kapcsolódó felhasználónak adják (SET LOCAL ROLE miatt kell).
q "GRANT agora_app, agora_staff, agora_kitchen, agora_trainer TO CURRENT_USER" >/dev/null 2>&1 || true
pg_restore --no-owner --exit-on-error --single-transaction --dbname="$RESTORE_TARGET_URL" "$dump"
echo "Visszaállítva: $name ($(q "select count(*) from pg_tables where schemaname = 'public'") tábla)."
