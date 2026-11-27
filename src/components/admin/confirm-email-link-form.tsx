"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { confirmEmailLink, type ConfirmEmailLinkState } from "@/lib/actions/auth";
import { AdminBrand } from "@/components/admin/admin-brand";

const initialState: ConfirmEmailLinkState = { status: "idle" };

export function ConfirmEmailLinkForm({
  tokenHash,
  type,
}: {
  tokenHash: string;
  type: string;
}) {
  const [state, formAction, isPending] = useActionState(
    confirmEmailLink,
    initialState
  );

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 flex flex-col items-center gap-2 text-center">
        <AdminBrand compact />
        <h1 className="font-display text-2xl">Espace équipe Lomdie</h1>
        <p className="text-sm text-muted-foreground">
          Continuez pour choisir votre mot de passe.
        </p>
      </div>

      <form action={formAction} className="space-y-5">
        <input type="hidden" name="tokenHash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />

        {state.status === "error" && state.message && (
          <p className="text-center text-sm text-destructive">
            {state.message}{" "}
            <Link href="/admin/mot-de-passe-oublie" className="underline">
              Recevoir un nouveau lien
            </Link>
          </p>
        )}

        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? "Vérification..." : "Continuer"}
        </Button>
      </form>
    </div>
  );
}
