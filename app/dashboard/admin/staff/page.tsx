import type { Metadata } from "next";

import StaffPanel from "@/components/admin/console/StaffPanel";

export const metadata: Metadata = {
  title: "Administrateurs — ACADIA",
  description: "Administration : administrateurs de compte et contacts d'urgence.",
};

// L'accès est contrôlé par le serveur sur chaque route /api/admin ; la page affiche le refus le cas échéant.
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <StaffPanel />
    </div>
  );
}
