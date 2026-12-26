#!/usr/bin/env bash
# Logikai adatbázis-mentés (H10, 2026-12-26). Csak olvas: az adatbázison semmit nem változtat.
#
#   DATABASE_URL=... scripts/backup.sh [kimeneti-fájl]
#
# - pg_dump egyedi (custom) formátumban, tömörítve; alapértelmezett hely: backups/agora-<UTC idő>.dump
#   (a backups/ mappa a .gitignore-ban van: mentés soha nem kerül a tárolóba).
# - A fájl személyes és egészségügyi adatot tartalmaz: csak a tulajdonos olvashatja (umask 077), titkosított,
#   hozzáférés-korlátozott helyen kell tárolni; a megőrzési időről az adatkezelési döntés szól.
# - A kapcsolódási címet soha nem írja ki. A pg_dump fő verziója legalább a szerveré legyen (különben a pg_dump
#   maga áll le hibával).
# - Neon esetén az elsődleges visszaállítási út a szolgáltató időponti visszaállítása (branch); ez a második vonal.
set -euo pipefail
: "${DATABASE_URL:?Nincs DATABASE_URL beállítva.}"
case "$DATABASE_URL" in postgres://*|postgresql://*) ;; *) echo "A DATABASE_URL nem PostgreSQL-cím." >&2; exit 2 ;; esac
out="${1:-backups/agora-$(date -u +%Y%m%dT%H%M%SZ).dump}"
umask 077
mkdir -p "$(dirname "$out")"
[ -e "$out" ] && { echo "A(z) $out már létezik; nem írom felül." >&2; exit 2; }
pg_dump --format=custom --compress=6 --no-owner --file="$out" --dbname="$DATABASE_URL"
# Ellenőrzés: a mentés olvasható, és tartalmazza a migrációs nyilvántartást.
listing=$(pg_restore --list "$out")
items=$(grep -c " TABLE DATA " <<<"$listing" || true)
grep -q "TABLE DATA drizzle __drizzle_migrations" <<<"$listing" || { echo "A mentésből hiányzik a migrációs nyilvántartás." >&2; exit 1; }
echo "Mentés kész: $out ($(du -h "$out" | cut -f1), $items tábla adata)."
