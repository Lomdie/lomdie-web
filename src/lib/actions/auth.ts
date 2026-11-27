"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createAuthedServerClient } from "@/lib/supabase/server";

const loginSchema = z.object({
  email: z.string().trim().email("Adresse email invalide"),
  password: z.string().min(1, "Mot de passe requis"),
});

export interface LoginFormState {
  status: "idle" | "error";
  message?: string;
}

export async function login(
  _prevState: LoginFormState,
  formData: FormData
): Promise<LoginFormState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { status: "error", message: "Email ou mot de passe invalide." };
  }

  const supabase = await createAuthedServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return { status: "error", message: "Email ou mot de passe incorrect." };
  }

  redirect("/admin");
}

export async function logout() {
  const supabase = await createAuthedServerClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

const requestResetSchema = z.object({
  email: z.string().trim().email("Adresse email invalide"),
});

export interface RequestResetState {
  status: "idle" | "success" | "error";
  message?: string;
}

export async function requestPasswordReset(
  _prevState: RequestResetState,
  formData: FormData
): Promise<RequestResetState> {
  const parsed = requestResetSchema.safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return { status: "error", message: "Adresse email invalide." };
  }

  const supabase = await createAuthedServerClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email);

  return {
    status: "success",
    message:
      "Si un compte existe avec cette adresse, un email de réinitialisation vient d'être envoyé.",
  };
}

const emailLinkSchema = z.object({
  tokenHash: z.string().min(1),
  type: z.enum(["invite", "recovery"]),
});

export interface ConfirmEmailLinkState {
  status: "idle" | "error";
  message?: string;
}

// The token is consumed on form submission only, so that mail scanners
// opening the link do not invalidate it.
export async function confirmEmailLink(
  _prevState: ConfirmEmailLinkState,
  formData: FormData
): Promise<ConfirmEmailLinkState> {
  const invalidLink: ConfirmEmailLinkState = {
    status: "error",
    message: "Ce lien est invalide ou a expiré.",
  };

  const parsed = emailLinkSchema.safeParse({
    tokenHash: formData.get("tokenHash"),
    type: formData.get("type"),
  });

  if (!parsed.success) {
    return invalidLink;
  }

  const supabase = await createAuthedServerClient();
  const { error } = await supabase.auth.verifyOtp({
    token_hash: parsed.data.tokenHash,
    type: parsed.data.type,
  });

  if (error) {
    console.error("confirmEmailLink failed", error);
    return invalidLink;
  }

  redirect("/admin/nouveau-mot-de-passe");
}

const setPasswordSchema = z
  .object({
    password: z.string().min(8, "Le mot de passe doit faire au moins 8 caractères"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Les mots de passe ne correspondent pas",
    path: ["confirmPassword"],
  });

export interface SetPasswordState {
  status: "idle" | "error";
  message?: string;
}

export async function setPassword(
  _prevState: SetPasswordState,
  formData: FormData
): Promise<SetPasswordState> {
  const parsed = setPasswordSchema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Champs invalides.",
    };
  }

  const supabase = await createAuthedServerClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return { status: "error", message: "Impossible de définir le mot de passe." };
  }

  redirect("/admin");
}
