"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { CornerDownLeft, Search, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CommandItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  /** Navigates here when chosen. */
  href?: string;
  /** Runs instead of navigating (log out, theme, ...). */
  run?: () => void;
  group: string;
  keywords?: string;
}

/** Quick navigation, opened with Cmd+K or Ctrl+K from anywhere in the shell. */
export function CommandPalette({ open, onOpenChange, items }: { open: boolean; onOpenChange: (open: boolean) => void; items: CommandItem[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => `${i.label} ${i.group} ${i.keywords ?? ""}`.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
  }, [open]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (item: CommandItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    if (item.run) item.run();
    else if (item.href) router.push(item.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (results.length ? (a + 1) % results.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (results.length ? (a - 1 + results.length) % results.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[active]);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-foreground/30 backdrop-blur-[2px] transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <DialogPrimitive.Popup
          onKeyDown={onKeyDown}
          className="fixed left-1/2 top-[15vh] z-50 w-[92vw] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-pop transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0"
        >
          <DialogPrimitive.Title className="sr-only">Quick navigation</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Type to filter pages, use the arrow keys to move and Enter to open.</DialogPrimitive.Description>
          <div className="flex items-center gap-2 border-b px-3">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Go to a page or run an action"
              aria-label="Search pages and actions"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-list"
              aria-activedescendant={results[active] ? `cmd-${results[active].id}` : undefined}
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            <kbd className="metric rounded border bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">Esc</kbd>
          </div>
          <ul ref={listRef} id="command-list" role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto p-1.5">
            {results.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches &ldquo;{query}&rdquo;.</li>}
            {results.map((item, i) => {
              const Icon = item.icon;
              const showGroup = i === 0 || results[i - 1]!.group !== item.group;
              return (
                <li key={item.id} role="presentation">
                  {showGroup && <p className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{item.group}</p>}
                  <button
                    type="button"
                    id={`cmd-${item.id}`}
                    role="option"
                    aria-selected={i === active}
                    data-index={i}
                    onMouseMove={() => setActive(i)}
                    onClick={() => choose(item)}
                    className={cn("flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm", i === active ? "bg-secondary text-foreground" : "text-muted-foreground")}
                  >
                    {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
                    <span className="flex-1 truncate">{item.label}</span>
                    {i === active && <CornerDownLeft aria-hidden className="size-3.5 shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
