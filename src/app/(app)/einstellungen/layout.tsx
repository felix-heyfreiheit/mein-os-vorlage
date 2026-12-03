import { PageHeader } from "@/components/PageHeader";
import { SettingsNav } from "@/components/einstellungen/SettingsNav";

export default function EinstellungenLayout({ children }: LayoutProps<"/einstellungen">) {
  return (
    <>
      <PageHeader kicker="Zugang und Darstellung" title="Einstellungen" />
      <div className="os-set">
        <SettingsNav />
        <div className="os-set-main">{children}</div>
      </div>
    </>
  );
}
