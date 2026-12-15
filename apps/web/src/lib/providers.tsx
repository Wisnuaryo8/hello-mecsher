"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ApiError } from "./api";
import { useSocketEvent } from "./socket";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            refetchOnWindowFocus: true,
            retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <RealtimeBridge />
      {children}
    </QueryClientProvider>
  );
}

/** Event real-time memicu muat ulang data yang terkait, tanpa refresh halaman. */
function RealtimeBridge() {
  const qc = useQueryClient();
  const router = useRouter();
  useSocketEvent<{ caseId: string }>("case.updated", ({ caseId }) => {
    void qc.invalidateQueries({ queryKey: ["case", caseId] });
    void qc.invalidateQueries({ queryKey: ["cases"] });
    void qc.invalidateQueries({ queryKey: ["board"] });
    void qc.invalidateQueries({ queryKey: ["offers"] });
    void qc.invalidateQueries({ queryKey: ["dispatches"] });
  });
  useSocketEvent("case.offered", () => void qc.invalidateQueries({ queryKey: ["offers"] }));
  useSocketEvent("offer.withdrawn", () => void qc.invalidateQueries({ queryKey: ["offers"] }));
  useSocketEvent("notification.new", () => void qc.invalidateQueries({ queryKey: ["notifications"] }));
  useSocketEvent("approval.updated", () => void qc.invalidateQueries({ queryKey: ["approvals"] }));
  useSocketEvent("mechanics.updated", () => void qc.invalidateQueries({ queryKey: ["mechanics"] }));
  useSocketEvent<{ dispatchId: string }>("dispatch.status_changed", ({ dispatchId }) => void qc.invalidateQueries({ queryKey: ["dispatch", dispatchId] }));
  useSocketEvent("sla.breached", () => {
    void qc.invalidateQueries({ queryKey: ["board"] });
    void qc.invalidateQueries({ queryKey: ["cases"] });
  });
  // Reset demo membuat ulang semua akun. Super Admin yang menekan reset mendapat cookie baru,
  // pengguna lain kehilangan sesi; halaman netral "/" mengarahkan masing-masing ke portal atau login.
  useSocketEvent("demo.reset", () => {
    qc.clear();
    router.replace("/");
  });
  return null;
}
