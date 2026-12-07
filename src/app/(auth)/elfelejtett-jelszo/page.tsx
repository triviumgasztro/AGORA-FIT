import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";

export const metadata: Metadata = { title: "Elfelejtett jelszó" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
