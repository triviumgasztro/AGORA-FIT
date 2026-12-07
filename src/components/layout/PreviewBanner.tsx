/** Makes clear that this is a frontend preview with sample data. */
export function PreviewBanner() {
  return (
    <div className="border-b border-brass/20 bg-brass-light px-5 py-2 text-center text-[12.5px] text-[#6b5120]">
      <span className="font-semibold">Előnézeti verzió</span> · Mintaadatokkal működik, a rendelés, fizetés és
      feltöltés még nincs szerverhez kötve.
    </div>
  );
}
