"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useAuth } from "@/contexts/AuthContext";

const STAFF_TABS = [
  { href: "/dashboard/admin", label: "Accueil" },
  { href: "/dashboard/admin/payments", label: "Paiements" },
  { href: "/dashboard/admin/requests", label: "Demandes" },
];
const OWNER_TABS = [
  { href: "/dashboard/admin/staff", label: "Administrateurs" },
  { href: "/dashboard/admin/free-accounts", label: "Comptes gratuits" },
  { href: "/dashboard/admin/settings", label: "Prix et réglages" },
  { href: "/dashboard/admin/users", label: "Comptes inscrits" },
  { href: "/dashboard/admin/directors", label: "Directeurs" },
  { href: "/dashboard/admin/stages", label: "Stages" },
  { href: "/dashboard/admin/product", label: "Produit" },
  // Espace séparé, avec sa propre connexion.
  { href: "/team", label: "Team OS ↗" },
];

/** Onglets de la console ; chaque page reste protégée par le serveur, l'affichage ne fait que guider. */
export default function ConsoleNav() {
  const pathname = usePathname();
  const { user } = useAuth();
  if (!user || (user.role !== "admin" && !user.accountAdmin)) return null;
  const tabs = user.role === "admin" ? [...STAFF_TABS, ...OWNER_TABS] : STAFF_TABS;
  return (
    <nav aria-label="Console ACADIA" className="border-b border-slate-200 bg-white px-4 sm:px-6">
      <ul className="flex gap-1 overflow-x-auto py-2">
        {tabs.map((t) => {
          const active = pathname === t.href;
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={active ? "page" : undefined} className={`block whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${active ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
