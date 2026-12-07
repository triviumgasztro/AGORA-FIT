/** Makes clear that this is a frontend preview with sample data. */
export function PreviewBanner() {
  return (
    <div className="border-b border-brass/20 bg-brass-light px-4 py-1.5 text-center text-[12px] text-[#6b5120]">
      <span className="font-semibold">Előnézet</span> · mintaadatokkal; rendelés, fizetés és feltöltés még nincs szerverhez kötve.
    </div>
  );
}
