/** Runs refetch after an EventSource drops and connects again. The first open is the initial load. */
export function refetchOnReconnect(source: EventSource, refetch: () => void): void {
  let opened = false;
  source.addEventListener("open", () => {
    if (!opened) {
      opened = true;
      return;
    }
    refetch();
  });
}
