"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Line } from "../hooks/useInterview";
import { cn } from "@/lib/utils";

/**
 * The live transcript as a conversation, with a box to type an answer. Always available: if the microphone is muted,
 * broken or simply not preferred, a typed answer is read, evaluated and answered exactly like a spoken one.
 */
export function ChatPanel({ lines, onSend, canSend, interviewerName, onClose }: { lines: Line[]; onSend: (text: string) => boolean; canSend: boolean; interviewerName: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [lines.length]);

  const submit = () => {
    if (!text.trim()) return;
    if (onSend(text)) {
      setText("");
      setFailed(false);
    } else setFailed(true); // keep the text: nothing is lost when the connection is down
  };

  return (
    <aside aria-label="Interview chat" className="absolute inset-0 z-20 flex min-h-0 w-full flex-col overflow-hidden bg-[#2b2c30] sm:static sm:w-96 sm:shrink-0 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="font-sans text-base font-medium">In-call messages</h2>
        <Button variant="ghost" size="sm" className="text-white hover:bg-white/10" onClick={onClose} aria-label="Close chat panel">Close</Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3" role="log" aria-live="polite" aria-label="Conversation so far">
        {lines.length === 0 && <p className="text-sm text-white/55">The conversation appears here. You can answer by voice or by typing below.</p>}
        {lines.map((l) => (
          <div key={l.id} className={cn("max-w-[90%] rounded-xl px-3 py-2 text-sm leading-snug", l.role === "student" ? "ml-auto bg-[#3b5a8f]/60" : "bg-[#3c4043]")}>
            <p className="mb-0.5 text-[11px] text-white/55">{l.role === "student" ? `You${l.source === "chat" ? " (typed)" : ""}` : interviewerName}</p>
            <p className="whitespace-pre-line">{l.text}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="border-t border-white/10 p-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="sr-only" htmlFor="chat-answer">Type your answer</label>
        <textarea
          id="chat-answer"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
          disabled={!canSend}
          className="w-full resize-none rounded-xl border border-transparent bg-[#3c4043] px-3 py-2 text-sm placeholder:text-white/45 focus:border-[#8ab4f8] focus:outline-none disabled:opacity-50"
          placeholder="Type your answer. Enter sends, Shift+Enter adds a line."
        />
        {failed && <p className="mt-1 text-xs text-red-200" role="alert">Not connected right now. Your text is kept: try again in a moment.</p>}
        <div className="mt-2 flex justify-end">
          <Button type="submit" size="sm" disabled={!canSend || !text.trim()}>Send</Button>
        </div>
      </form>
    </aside>
  );
}
