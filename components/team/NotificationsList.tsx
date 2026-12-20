"use client";

import { Bell } from "lucide-react";
import Link from "next/link";

import { buttonClass } from "./ui";
import { useTeamAction } from "./useTeamAction";

export default function NotificationsList({
  items,
}: {
  items: { id: string; title: string; link: string | null; age: string }[];
}) {
  const { run, pending } = useTeamAction();
  if (items.length === 0) return null;
  return (
    <section className="mb-5 rounded-2xl border border-blue-100 bg-blue-50/60 p-4" aria-label="Notifications">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-blue-800">
          <Bell size={16} aria-hidden /> {items.length} nouveauté(s)
        </p>
        <button type="button" className={`${buttonClass.ghost} min-h-9 text-blue-700`} disabled={pending} onClick={() => run("/api/team/notifications/read", "POST", {})}>
          Tout marquer comme lu
        </button>
      </div>
      <ul className="space-y-1 text-sm">
        {items.map((item) => (
          <li key={item.id} className="flex items-baseline justify-between gap-3">
            {item.link ? (
              <Link href={item.link} className="min-w-0 truncate text-slate-800 hover:underline">
                {item.title}
              </Link>
            ) : (
              <span className="min-w-0 truncate text-slate-800">{item.title}</span>
            )}
            <span className="shrink-0 text-xs text-slate-500">{item.age}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
