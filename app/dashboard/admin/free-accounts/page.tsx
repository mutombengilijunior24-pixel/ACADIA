import type { Metadata } from "next";

import FreeAccountsPanel from "@/components/admin/console/FreeAccountsPanel";

export const metadata: Metadata = {
  title: "Comptes gratuits — ACADIA",
  description: "Administration : comptes gratuits à vie.",
};

// L'accès est contrôlé par le serveur sur chaque route /api/admin ; la page affiche le refus le cas échéant.
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <FreeAccountsPanel />
    </div>
  );
}
