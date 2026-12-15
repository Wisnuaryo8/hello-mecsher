"use client";

import { io, type Socket } from "socket.io-client";
import { useEffect, useRef } from "react";

let socket: Socket | null = null;

/** Satu koneksi Socket.IO per tab, lewat origin web (rewrite /socket.io ke API). */
export function getSocket(): Socket {
  if (!socket) {
    socket = io({ path: "/socket.io", addTrailingSlash: false, withCredentials: true, autoConnect: false, transports: ["polling", "websocket"] });
  }
  return socket;
}

export function connectSocket() {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
}

/** Berlangganan event real-time selama komponen tampil. */
export function useSocketEvent<T = unknown>(event: string, handler: (payload: T) => void) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const s = getSocket();
    const fn = (payload: T) => ref.current(payload);
    s.on(event, fn);
    return () => {
      s.off(event, fn);
    };
  }, [event]);
}

/** Bergabung ke room kasus agar menerima chat dan perubahan status kasus itu. */
export function useCaseRoom(caseId: string | undefined) {
  useEffect(() => {
    if (!caseId) return;
    const s = getSocket();
    const join = () => s.emit("case.join", { caseId });
    join();
    s.on("connect", join);
    return () => {
      s.off("connect", join);
      s.emit("case.leave", { caseId });
    };
  }, [caseId]);
}
