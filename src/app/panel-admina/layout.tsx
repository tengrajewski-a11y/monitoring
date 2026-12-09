import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { LinkTabs, PageHeader } from "@/components/ui";

const TABS = [
  { href: "/panel-admina/uzytkownicy", label: "Użytkownicy" },
  { href: "/panel-admina/klienci", label: "Klienci" },
  { href: "/panel-admina/dziedziny", label: "Dziedziny" },
  { href: "/panel-admina/frazy", label: "Frazy (media)" },
  { href: "/panel-admina/stan-danych", label: "Stan danych" },
];

export default async function PanelAdminaLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isAdminRole(user.role)) redirect("/");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Administracja"
        title="Panel admina"
        description="Konta zespołu i klientów, przypisania dziedzin oraz konfiguracja monitoringu."
      />
      <LinkTabs tabs={TABS} label="Sekcje panelu administracyjnego" />
      {children}
    </div>
  );
}
