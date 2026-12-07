import { redirect } from "next/navigation";

/** The app opens on the sign-in screen; signed-in users land on their dashboard. */
export default function HomePage() {
  redirect("/belepes");
}
