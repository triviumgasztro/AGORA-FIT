/** Makes clear that this is a preview with sample data – quiet, but always there. */
export function PreviewBanner() {
  return (
    <p className="screen-x py-2 text-center text-[11.5px] text-muted lg:text-left">
      <span className="font-semibold text-brass">Előnézet</span> · mintaadatokkal, a rendelés és a fizetés még nincs
      bekötve
    </p>
  );
}
