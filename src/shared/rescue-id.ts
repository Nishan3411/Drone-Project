/**
 * A person's rescue number, such as RESCUE-01. The tracker starts counting again on every scan, so
 * its number is used only while it is free: two people must never share one, or a kit could be
 * sent to the wrong person.
 */
export function rescueIdFor(trackId: string, taken: readonly string[]) {
  const wanted = `RESCUE-${trackId.replace(/\D/g, "") || "01"}`;
  if (!taken.includes(wanted)) return wanted;
  const highest = Math.max(...taken.map((id) => Number(id.replace(/\D/g, "")) || 0));
  return `RESCUE-${String(highest + 1).padStart(2, "0")}`;
}
