import type { Metadata } from "next";

import RequestsDesk from "@/components/admin/console/RequestsDesk";

export const metadata: Metadata = {
  title: "Demandes — ACADIA",
  description: "Administration : demandes des étudiants.",
};

// L'accès est contrôlé par le serveur sur chaque route /api/admin ; la page affiche le refus le cas échéant.
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <RequestsDesk />
    </div>
  );
}
