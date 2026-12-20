import type { Metadata } from "next";

import SettingsPanel from "@/components/admin/console/SettingsPanel";

export const metadata: Metadata = {
  title: "Prix et réglages — ACADIA",
  description: "Administration : prix, interrupteur du paiement et numéros Mobile Money.",
};

// L'accès est contrôlé par le serveur sur chaque route /api/admin ; la page affiche le refus le cas échéant.
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <SettingsPanel />
    </div>
  );
}
