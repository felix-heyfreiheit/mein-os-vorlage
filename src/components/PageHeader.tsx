import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";

export function PageHeader({ kicker, title, tools }: { kicker: string; title: ReactNode; tools?: ReactNode }) {
  return (
    <header className="os-header">
      <div>
        <div className="os-kicker">{kicker}</div>
        <h1 className="os-title">{title}</h1>
      </div>
      <div className="os-header-tools">
        {tools}
        <ThemeToggle />
      </div>
    </header>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="os-empty">
      <strong>{title}</strong>
      <span>{children}</span>
    </div>
  );
}
