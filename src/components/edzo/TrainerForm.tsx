"use client";

import type { ComponentProps } from "react";
import { AdminForm } from "@/components/admin/AdminForm";
import { trainerAction } from "@/app/actions/trainer";

/** The admin form component, posting to the trainer's own server action. */
export function TrainerForm(props: Omit<ComponentProps<typeof AdminForm>, "action">) {
  return <AdminForm {...props} action={trainerAction} />;
}
