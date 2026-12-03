import { euro, fmtDay } from "@/lib/format";
import type { PipelineStats } from "@/lib/pipeline";

// Balken: gewonnenes Auftragsvolumen gegen das Ziel, offene Angebote gestreift dahinter
export function PipelineBar({ s, compact = false }: { s: PipelineStats; compact?: boolean }) {
  const pct = (n: number) => (s.ziel > 0 ? Math.min(100, (n / s.ziel) * 100) : 0);
  const won = pct(s.gewonnen);
  const offer = Math.min(100 - won, pct(s.imAngebot));
  const rest = Math.max(0, s.ziel - s.gewonnen);

  return (
    <div className={`os-pipe-goal${compact ? " is-compact" : ""}`}>
      <div className="os-pipe-goal-head">
        <span className="os-pipe-goal-num">{euro(s.gewonnen)}</span>
        <span className="os-card-meta">von {euro(s.ziel)} bis {fmtDay(s.bis)}</span>
      </div>
      <div
        className="os-pipe-bar"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={s.ziel}
        aria-valuenow={s.gewonnen}
        aria-label={`${euro(s.gewonnen)} von ${euro(s.ziel)}`}
      >
        <span className="is-won" style={{ width: `${won}%` }} />
        {offer > 0 && <span className="is-offer" style={{ width: `${offer}%` }} />}
      </div>
      <div className="os-pipe-legend">
        <span><i className="is-won" />gewonnen {Math.round(won)} %</span>
        {s.imAngebot > 0 && <span><i className="is-offer" />im Angebot {euro(s.imAngebot)}</span>}
        {!compact && <span>{rest > 0 ? `noch ${euro(rest)} in ${s.tageBisStichtag} Tagen` : "Ziel erreicht"}</span>}
      </div>
    </div>
  );
}
