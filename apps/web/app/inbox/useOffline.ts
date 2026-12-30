import { useCallback, useEffect, useRef, useState } from "react";
import { InboxError, type OfflineKey, type OfflineLetter } from "../../src/inbox";
import { snapshot, visibleUntil, type Snapshot } from "./offlineTransport";

export function useOffline(actor: string, registration: OfflineKey, peerId: string | undefined, onRefresh: () => Promise<void>) {
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const timer = useRef<number>(0);
  const { publicKey, keyId, version } = registration;
  const refresh = useCallback(async () => {
    if (!request.current) return;
    window.clearTimeout(timer.current);
    request.current.abort();
    const controller = request.current = new AbortController();
    try {
      const next = await snapshot(actor, { publicKey, keyId, version }, peerId,
        AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]));
      if (controller.signal.aborted || !next) return;
      setData(last => {
        const previous = last?.device, current = next.device;
        if (previous && current && previous.keyId === current.keyId &&
            (!("deviceId" in current) || ("deviceId" in previous && current.deviceId === previous.deviceId))) {
          return { ...next, device: previous };
        }
        return next;
      });
      setError("");
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof InboxError && [401, 403, 409].includes(e.status)) {
        setData(undefined);
        void onRefresh();
      }
      setError("Couldn’t sync offline messages. Check your connection.");
    } finally {
      if (request.current === controller && !document.hidden) {
        timer.current = window.setTimeout(refresh, 2600);
      }
    }
  }, [actor, publicKey, keyId, version, peerId, onRefresh]);

  useEffect(() => {
    request.current = new AbortController();
    const resume = () => {
      window.clearTimeout(timer.current);
      if (!document.hidden) void refresh();
    };
    void refresh();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      request.current?.abort();
      request.current = null;
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [refresh]);

  function discard(clientId: string) {
    request.current?.abort();
    setData(last => last && { ...last, box: {
      ...last.box, messages: last.box.messages.filter(letter => letter.clientId !== clientId)
    } });
  }
  const active = useActiveLetters(data);
  return { data, active, error, refresh, discard };
}

// Timers keep running even when the next fetch fails. Expiry unmounts the
// decryption component, dropping both the rendered text and its React state.
function useActiveLetters(data?: Snapshot) {
  const [, render] = useState(0);
  const now = data?.now() ?? 0;
  const active: { letter: OfflineLetter; remaining: number }[] = [];
  if (data) for (const letter of data.box.messages) {
    const deadline = visibleUntil(data.box, letter);
    if (deadline > now) active.push({ letter, remaining: deadline - now });
  }
  const next = Math.min(...active.map(item => item.remaining));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const tick = () => render(i => i + 1);
    const timer = window.setTimeout(tick, Math.min(next, next <= 60000 ? 1000 : 30000));
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [next, active.length]);
  return active;
}
