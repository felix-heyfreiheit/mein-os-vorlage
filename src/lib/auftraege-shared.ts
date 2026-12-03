// Texte der Aufträge über die Spalte „Bei Claude“, auf Server und im Browser gleich.
// Das Board fragt nach, solange eine Karte einen dieser Stände hat, damit du den Fortschritt ohne Neuladen siehst.
export const JOB_WAIT_TEXT = "Wartet auf deinen Mac. Claude fängt gleich an.";
export const JOB_RUN_PREFIX = "Claude arbeitet daran";

export const jobPending = (stand: string) => stand === JOB_WAIT_TEXT || stand.startsWith(JOB_RUN_PREFIX);
