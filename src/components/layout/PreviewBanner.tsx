/** Makes clear what is real – quiet, but always there. */
export function PreviewBanner({ live = false }: { live?: boolean }) {
  return (
    <p className="screen-x py-2 text-center text-[11.5px] text-muted lg:text-left">
      {live ? (
        <>
          <span className="font-semibold text-brass">Fejlesztői változat</span> · a fiókod adatai valódiak, a rendelés és
          a fizetés még nincs bekötve
        </>
      ) : (
        <>
          <span className="font-semibold text-brass">Előnézet</span> · mintaadatokkal, a rendelés és a fizetés még nincs
          bekötve
        </>
      )}
    </p>
  );
}
