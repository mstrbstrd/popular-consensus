// Session descriptions go through the authenticated inbox. Chat text and
// acknowledgments travel only on the ordered, reliable WebRTC data channel.
const label = "pc-private-v1";
export const textLimit = 2000;
export type ChatLine = { id: string; text: string; mine: boolean; time: number; delivered?: boolean };
type Events = {
  open: () => void;
  closed: (reason: string) => void;
  receive: (item: ChatLine) => void;
  acknowledge: (id: string) => void;
};

export function privateChannel(events: Events) {
  const connection = new RTCPeerConnection({ iceServers: [] });
  let channel: RTCDataChannel | undefined;
  let disposed = false;
  let answered = false;
  let serial = 0;
  let timer: number | undefined;
  let disconnectTimer: number | undefined;
  let expires = Infinity;
  let expiryTimer: number | undefined;

  function expired() {
    if (Date.now() < expires) return false;
    finish("The chat session expired. Start a new invitation to reconnect.");
    return true;
  }

  function close() {
    if (disposed) return;
    disposed = true;
    window.clearTimeout(expiryTimer);
    window.clearTimeout(timer);
    window.clearTimeout(disconnectTimer);
    channel?.close();
    connection.close();
  }
  function finish(reason = "The other person left the chat.") {
    if (disposed) return;
    close();
    events.closed(reason);
  }
  function bind(port: RTCDataChannel) {
    if (disposed || channel || port.label !== label) { port.close(); return; }
    channel = port;
    port.onopen = () => {
      if (disposed) return;
      window.clearTimeout(timer);
      events.open();
    };
    port.onclose = () => finish();
    port.onerror = () => finish("The direct connection was interrupted.");
    port.onmessage = ({ data }) => {
      if (disposed || expired() || port.readyState !== "open") return;
      if (typeof data !== "string" || data.length > 12500) return finish("Unsupported message. Chat ended.");
      try {
        const packet = JSON.parse(data);
        if (!Number.isSafeInteger(packet?.id) || packet.id < 1) return;
        const id = String(packet.id);
        if (packet.kind === "ack") { events.acknowledge(id); return; }
        if (packet.kind !== "text" || typeof packet.text !== "string" ||
          !packet.text.trim() || packet.text.length > textLimit) return;
        events.receive({ id, text: packet.text, mine: false, time: Date.now() });
        port.send(JSON.stringify({ kind: "ack", id: packet.id }));
      } catch { finish("Unable to read a message. Chat ended."); }
    };
  }
  const unreachable = () => finish("Could not connect directly. Try the same network or a different browser.");
  connection.onconnectionstatechange = () => {
    window.clearTimeout(disconnectTimer);
    if (connection.connectionState === "disconnected") disconnectTimer = window.setTimeout(unreachable, 7000);
    if (connection.connectionState === "failed") unreachable();
  };
  connection.ondatachannel = e => bind(e.channel);
  async function localDescription() {
    // No trickle signaling. Wait for a complete host candidate set so a
    // candidate arriving after the SDP cannot require a second invitation.
    if (connection.iceGatheringState !== "complete") {
      await new Promise<void>((resolve, reject) => {
        const stop = window.setTimeout(() => reject(new Error("Could not find a direct route.")), 9000);
        connection.onicegatheringstatechange = () => {
          if (connection.iceGatheringState === "complete") {
            window.clearTimeout(stop);
            resolve();
          }
        };
      });
    }
    const sdp = connection.localDescription?.sdp;
    if (disposed || !sdp || !sdp.includes("a=candidate:")) throw new Error("No direct network route is available.");
    return sdp;
  }
  async function remote(type: "offer" | "answer", sdp: string) {
    const media = sdp.split(/\r?\n/).filter(line => line.startsWith("m="));
    if (media.length !== 1 || !media[0].startsWith("m=application ")) throw new Error("Unsupported invitation.");
    timer = window.setTimeout(unreachable, 20000);
    await connection.setRemoteDescription({ type, sdp });
  }
  return {
    setDeadline(iso: string) {
      const end = Date.parse(iso);
      if (disposed || end === expires) return;
      expires = end;
      window.clearTimeout(expiryTimer);
      expiryTimer = window.setTimeout(expired, Math.max(0, end - Date.now()));
    },
    async offer() {
      bind(connection.createDataChannel(label));
      await connection.setLocalDescription(await connection.createOffer());
      return localDescription();
    },
    async accept(sdp: string) {
      await remote("offer", sdp);
      await connection.setLocalDescription(await connection.createAnswer());
      return localDescription();
    },
    async applyAnswer(sdp: string) {
      if (answered || disposed) return;
      answered = true;
      try { await remote("answer", sdp); }
      catch { unreachable(); }
    },
    send(text: string): ChatLine | undefined {
      if (disposed || expired() || channel?.readyState !== "open" || !text.trim() || text.length > textLimit ||
        channel.bufferedAmount > 65536) return;
      const id = ++serial;
      try { channel.send(JSON.stringify({ kind: "text", id, text })); }
      catch { return; }
      return { id: String(id), text, mine: true, time: Date.now() };
    },
    close
  };
}
