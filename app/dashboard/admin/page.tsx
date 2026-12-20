import type { Metadata } from "next";

import ConsoleHome from "@/components/admin/console/ConsoleHome";

export const metadata: Metadata = {
  title: "Console — ACADIA",
  description: "Administration : paiements à vérifier, demandes et encaissements.",
};

// L'accès est contrôlé par le serveur sur chaque route /api/admin ; la page affiche le refus le cas échéant.
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <ConsoleHome />
    </div>
  );
}
