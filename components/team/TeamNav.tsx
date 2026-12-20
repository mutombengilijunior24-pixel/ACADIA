"use client";

import {
  AlertOctagon,
  BarChart3,
  CalendarCheck,
  FileText,
  Flag,
  Gauge,
  Menu,
  Rocket,
  Settings2,
  Target,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export type NavKey = "dashboard" | "today" | "goals" | "missions" | "members" | "kpis" | "blockers" | "reports" | "admin";

const ITEMS: { key: NavKey; label: string; href: string; icon: LucideIcon }[] = [
  { key: "dashboard", label: "Dashboard", href: "/team/dashboard", icon: Gauge },
  { key: "today", label: "Aujourd'hui", href: "/team/today", icon: CalendarCheck },
  { key: "goals", label: "Mes objectifs", href: "/team/goals", icon: Target },
  { key: "missions", label: "Missions", href: "/team/missions", icon: Rocket },
  { key: "members", label: "Équipe", href: "/team/members", icon: Users },
  { key: "kpis", label: "KPI", href: "/team/kpis", icon: BarChart3 },
  { key: "blockers", label: "Blocages", href: "/team/blockers", icon: AlertOctagon },
  { key: "reports", label: "Rapports", href: "/team/reports", icon: FileText },
  { key: "admin", label: "Administration", href: "/team/admin", icon: Settings2 },
];

const MOBILE_PRIMARY: NavKey[] = ["today", "goals", "missions", "blockers"];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function TeamNav({
  allowed,
  member,
  unread,
}: {
  allowed: NavKey[];
  member: { name: string; roleLabel: string };
  unread: number;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const items = ITEMS.filter((item) => allowed.includes(item.key));
  const current = items.find((item) => isActive(pathname, item.href));

  const link = (item: (typeof ITEMS)[number], variant: "side" | "sheet") => {
    const Icon = item.icon;
    const active = isActive(pathname, item.href);
    return (
      <Link
        key={item.key}
        href={item.href}
        aria-current={active ? "page" : undefined}
        onClick={variant === "sheet" ? () => setOpen(false) : undefined}
        className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
          active ? "bg-blue-600 text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
        } ${variant === "sheet" ? "text-base" : ""}`}
      >
        <Icon size={18} aria-hidden />
        <span className="truncate">{item.label}</span>
        {item.key === "today" && unread > 0 ? (
          <span className={`ml-auto rounded-full px-2 text-xs font-bold ${active ? "bg-white/20" : "bg-red-100 text-red-700"}`}>
            {unread}
          </span>
        ) : null}
      </Link>
    );
  };

  const brand = (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
        <Flag size={20} aria-hidden />
      </div>
      <div className="min-w-0">
        <p className="text-base font-bold leading-tight text-blue-600">ACADIA TEAM OS</p>
        <p className="truncate text-xs text-slate-500">Le cockpit d&apos;exécution de l&apos;équipe</p>
      </div>
    </div>
  );

  const profile = (
    <div className="border-t border-slate-200 pt-4">
      <p className="truncate text-sm font-semibold text-slate-900">{member.name}</p>
      <p className="text-xs text-slate-500">{member.roleLabel}</p>
      <form action="/team/auth/signout" method="post" className="mt-3">
        <button type="submit" className="min-h-10 text-sm font-medium text-red-600 hover:underline">
          Déconnexion
        </button>
      </form>
    </div>
  );

  return (
    <>
      {/* Desktop */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r border-slate-200 bg-white p-5 lg:flex">
        {brand}
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto" aria-label="Team OS">
          {items.map((item) => link(item, "side"))}
        </nav>
        {profile}
      </aside>

      {/* Mobile : barre supérieure */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur lg:hidden">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">Team OS</p>
          <p className="truncate text-base font-semibold text-slate-900">{current?.label ?? "ACADIA"}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
          aria-label="Ouvrir le menu"
          aria-expanded={open}
        >
          <Menu size={22} />
        </button>
      </header>

      {/* Mobile : menu complet */}
      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu Team OS">
          <button type="button" className="absolute inset-0 bg-slate-900/40" aria-label="Fermer le menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[min(20rem,85vw)] flex-col gap-5 overflow-y-auto bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              {brand}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
                aria-label="Fermer le menu"
              >
                <X size={22} />
              </button>
            </div>
            <nav className="flex flex-col gap-1">{items.map((item) => link(item, "sheet"))}</nav>
            {profile}
          </div>
        </div>
      ) : null}

      {/* Mobile : navigation principale en bas */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Navigation principale"
      >
        {MOBILE_PRIMARY.filter((key) => allowed.includes(key)).map((key) => {
          const item = ITEMS.find((entry) => entry.key === key)!;
          const Icon = item.icon;
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={key}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? "text-blue-600" : "text-slate-500"
              }`}
            >
              <Icon size={20} aria-hidden />
              <span className="max-w-full truncate px-1">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
