// Wochenreflexion: Fragen und Typen für Server und Browser. Liegt seit 29.11.2026 im Tresor des Journals.
// Die festen Fragen vom 11.11.2026 (Highlights, Herausforderungen, Gelerntes), ergänzt um Note, „anders machen“ und Prioritäten.

export type ReflectionTextKey = "highlights" | "lowlights" | "gelernt" | "anders" | "claude";

export type ReflectionAnswers = {
  highlights: string;
  lowlights: string;
  gelernt: string;
  anders: string;
  claude: string; // Antwort auf Claudes Frage aus dem Rückblick dieser Woche
  prioritaeten: string[]; // höchstens drei
};

export const EMPTY_ANSWERS: ReflectionAnswers = { highlights: "", lowlights: "", gelernt: "", anders: "", claude: "", prioritaeten: ["", "", ""] };

export const QUESTIONS: { key: Exclude<ReflectionTextKey, "claude">; title: string; hint: string }[] = [
  { key: "highlights", title: "Was waren deine Highlights?", hint: "Erfolge, Momente, Menschen, Orte. Auch was du einfach erlebt hast." },
  { key: "lowlights", title: "Was war herausfordernd?", hint: "Lowlights, was gebremst hat, was schwer war." },
  { key: "gelernt", title: "Was hast du dazugelernt?", hint: "Über dich, über die Arbeit, über andere." },
  { key: "anders", title: "Was machst du nächste Woche anders?", hint: "Eine Sache reicht. Nächsten Sonntag siehst du sie hier wieder." },
];
