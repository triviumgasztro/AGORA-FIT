import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

/** Shown after a valid submit while authentication is not yet connected. */
export function AuthPreviewResult({ message }: { message: string }) {
  return (
    <div className="mt-6 flex flex-col gap-4" role="status">
      <Notice tone="warning" title="A fiókkezelés még nincs bekötve">
        {message} Az adatokat nem küldtük el sehová.
      </Notice>
      <ButtonLink href="/vezerlopult" variant="secondary">
        Előnézet megnyitása mintaadatokkal <ArrowRight className="size-4" aria-hidden />
      </ButtonLink>
    </div>
  );
}
