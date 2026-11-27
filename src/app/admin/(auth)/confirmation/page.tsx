import type { Metadata } from "next";
import { ConfirmEmailLinkForm } from "@/components/admin/confirm-email-link-form";

export const metadata: Metadata = { title: "Confirmation" };

export default async function ConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string }>;
}) {
  const { token_hash: tokenHash = "", type = "" } = await searchParams;

  return <ConfirmEmailLinkForm tokenHash={tokenHash} type={type} />;
}
