// Unterseite wechselt: nur der rechte Teil blendet ein, die Liste bleibt stehen.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="os-page" style={{ gap: "var(--gap-cards)" }}>{children}</div>;
}
