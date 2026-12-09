import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { isDatabaseConfigured } from "@/server/db";

export const metadata: Metadata = { title: "Elfelejtett jelszó" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm live={isDatabaseConfigured()} />;
}
