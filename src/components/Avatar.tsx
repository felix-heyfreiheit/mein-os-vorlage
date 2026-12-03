import type { Owner } from "@/lib/types";
import { PROFIL } from "@/profil";
import { IconClaude } from "./icons";

// Wer verantwortlich ist: Du (Foto aus src/profil.ts oder Initiale), Claude mit Zeichen, die zweite Person mit Initiale
export function Avatar({ owner, size = 24 }: { owner: Owner; size?: number }) {
  const label = owner === "ich" ? `Verantwortlich: ${PROFIL.name}` : owner === "claude" ? "Verantwortlich: Claude" : `Verantwortlich: ${PROFIL.partner}`;
  if (owner === "ich" && PROFIL.foto) {
    // eslint-disable-next-line @next/next/no-img-element -- kleines lokales Bild, next/image lohnt hier nicht
    return <img src={PROFIL.foto} alt={label} title={PROFIL.name} className="os-avatar is-photo" width={size} height={size} style={{ width: size, height: size }} />;
  }
  const initiale = owner === "ich" ? PROFIL.name.slice(0, 1).toUpperCase() : PROFIL.partnerInitiale;
  return (
    <span className="os-avatar" data-owner={owner} aria-label={label} title={owner === "claude" ? "Claude" : owner === "ich" ? PROFIL.name : PROFIL.partner} style={{ width: size, height: size }}>
      {owner === "claude" ? <IconClaude size={Math.round(size * 0.6)} /> : initiale}
    </span>
  );
}
