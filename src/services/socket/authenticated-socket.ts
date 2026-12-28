import { io, type Socket } from "socket.io-client";
import { runtimeConfig } from "@/config/runtime";
import { authToken } from "@/services/api/api-client";

const RETRY_AFTER_REJECTION_MS = 3_000;

/**
 * A live connection that signs in with the current token on every attempt. socket.io stops for
 * good when the server rejects a connection (e.g. the session ended with an API restart), so that
 * case is retried here with whatever token the page holds by then.
 */
export function openAuthenticatedSocket(): { socket: Socket; close: () => void } {
  const socket = io(runtimeConfig.socketUrl || "http://localhost:4000", {
    transports: ["websocket"],
    auth: (send) => send({ token: authToken.get() }),
  });
  let retry: number | undefined;
  socket.on("connect_error", () => {
    if (socket.active) return; // socket.io is already retrying a network failure
    window.clearTimeout(retry);
    retry = window.setTimeout(() => socket.connect(), RETRY_AFTER_REJECTION_MS);
  });
  return {
    socket,
    close: () => {
      window.clearTimeout(retry);
      socket.disconnect();
    },
  };
}
