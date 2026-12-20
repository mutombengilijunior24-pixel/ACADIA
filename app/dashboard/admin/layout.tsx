import type { ReactNode } from "react";

import ConsoleNav from "@/components/admin/console/ConsoleNav";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ConsoleNav />
      {children}
    </>
  );
}
