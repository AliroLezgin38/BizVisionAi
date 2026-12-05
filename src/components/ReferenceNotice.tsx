import { ErrorNote } from "./ui/State";

/**
 * Surfaces a reference-data failure instead of silently rendering empty
 * dropdowns. Pages keep their own fallbacks, but the problem is visible.
 */
export function ReferenceNotice({ error }: { error: string | null }) {
  if (!error) return null;
  return <ErrorNote message={`İstinad məlumatları (MongoDB) yüklənmədi — seçimlər boş görünə bilər: ${error}`} />;
}
