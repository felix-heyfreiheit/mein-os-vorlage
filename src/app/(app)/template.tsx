// Bei jedem Seitenwechsel neu: der Inhalt blendet sanft ein (.os-page in globals.css).
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="os-page">{children}</div>;
}
