// Sofortige Rückmeldung beim Klick, solange der Server die Seite baut.
export default function Loading() {
  return (
    <div className="os-skel" aria-busy="true" aria-label="Lädt">
      <span style={{ height: 72, maxWidth: 420 }} />
      <span style={{ height: 44, maxWidth: 640 }} />
      <span style={{ height: 320 }} />
    </div>
  );
}
