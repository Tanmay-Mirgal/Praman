"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";

interface ToastItem {
  id: number;
  message: string;
  kind: "error" | "success";
}
const ToastCtx = createContext<(message: string, kind?: "error" | "success") => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function Providers({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toast = useCallback((message: string, kind: "error" | "success" = "error") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
        // Errors surface as toasts; 401s are handled by the shell redirect.
        queryCache: new QueryCache({
          onError: (e) => (e as { status?: number }).status !== 401 && toast(e.message),
        }),
        mutationCache: new MutationCache({ onError: (e) => toast(e.message) }),
      }),
  );

  return (
    <QueryClientProvider client={client}>
      <ToastCtx.Provider value={toast}>
        {children}
        <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`rounded-lg border px-3 py-2.5 text-sm shadow-pop ${t.kind === "error" ? "border-blocked/30 bg-blocked-soft text-blocked-fg" : "border-verified/30 bg-verified-soft text-verified-fg"}`}
            >
              {t.message}
            </div>
          ))}
        </div>
      </ToastCtx.Provider>
    </QueryClientProvider>
  );
}
