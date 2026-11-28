"use client";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Loading, Stat, Table, Td, Textarea, Th } from "@/components/ui/primitives";

interface Message {
  _id: string;
  companyName: string;
  to: string;
  subject: string;
  body: string;
  status: "sent_simulated" | "replied";
  createdAt: string;
  replyText?: string;
  slots?: Array<{ date: string; note: string; clash?: string }>;
}
interface Outbox {
  items: Message[];
  stats: { sent: number; replied: number; replyRate: number | null; slotsProposed: number };
}

const DEFAULT_BODY =
  "Dear {{company}} team,\n\nOur placement cell would like to invite you to hire from our final-year batch this season. Please reply with the dates that suit you for an on-campus drive.\n\nThank you.";

function Row({ m }: { m: Message }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const reply = useMutation({
    mutationFn: () => api<{ slots: Array<{ date: string }> }>(`/mail/outbox/${m._id}/reply`, { body: { text } }),
    onSuccess: (r) => {
      toast(r.slots.length ? `Found ${r.slots.length} proposed date(s). Review them in Approvals.` : "Reply recorded. No dates were proposed.", "success");
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["outbox"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
  });
  return (
    <>
      <tr>
        <Td>{m.companyName}</Td>
        <Td className="text-xs">{m.to}</Td>
        <Td>
          <Badge tone={m.status === "replied" ? "green" : "gray"}>{m.status === "replied" ? "Replied" : "Sent (simulated)"}</Badge>
        </Td>
        <Td className="text-xs">
          {m.slots?.map((s) => (
            <span key={s.date} className="mr-2">
              {s.date}
              {s.clash && <span className="text-alarm"> clash</span>}
            </span>
          ))}
        </Td>
        <Td>
          {m.status === "sent_simulated" ? (
            <Button variant="ghost" onClick={() => setOpen(!open)}>
              Simulate reply
            </Button>
          ) : (
            <span className="text-xs text-claim">{fmtDate(m.createdAt)}</span>
          )}
        </Td>
      </tr>
      {open && (
        <tr>
          <Td colSpan={5}>
            <div className="space-y-2">
              <p className="text-xs text-claim">Paste what the company wrote back. Praman finds any dates they propose; you confirm each one in Approvals.</p>
              <Textarea rows={3} placeholder="We can visit on 14 September 2027." value={text} onChange={(e) => setText(e.target.value)} />
              <Button disabled={text.trim().length < 3 || reply.isPending} onClick={() => reply.mutate()}>
                {reply.isPending ? "Reading reply..." : "Record reply"}
              </Button>
            </div>
          </Td>
        </tr>
      )}
    </>
  );
}

export default function MailPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [subject, setSubject] = useState("Campus drive invitation for {{company}}");
  const [body, setBody] = useState(DEFAULT_BODY);
  const box = useQuery({ queryKey: ["outbox"], queryFn: () => api<Outbox>("/mail/outbox") });
  const companies = useQuery({ queryKey: ["companies"], queryFn: () => api<{ companies: Array<{ _id: string; name: string }> }>("/mail/companies") });
  const send = useMutation({
    mutationFn: () => api<{ queued: number }>("/mail/campaigns", { body: { subject, body } }),
    onSuccess: (r) => {
      toast(`${r.queued} messages queued. Simulated: nothing was sent.`, "success");
      qc.invalidateQueries({ queryKey: ["outbox"] });
    },
  });

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Messages sent (simulated)" value={box.data?.stats.sent ?? "-"} />
        <Stat label="Replies" value={box.data?.stats.replied ?? "-"} />
        <Stat label="Reply rate" value={box.data?.stats.replyRate == null ? "n/a" : `${Math.round(box.data.stats.replyRate * 100)}%`} />
        <Stat label="Dates proposed" value={box.data?.stats.slotsProposed ?? "-"} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New campaign to {companies.data?.companies.length ?? "all"} companies</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-sm text-claim">
            Simulated mailer: nothing leaves this computer. The outbox below shows exactly what would be sent. Use {"{{company}}"} to personalise.
          </p>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
          <Textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
          <Button disabled={send.isPending || subject.length < 3 || body.length < 10} onClick={() => send.mutate()}>
            {send.isPending ? "Queuing..." : "Send campaign (simulated)"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Outbox and replies</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {box.isLoading && <Loading />}
          {box.data && box.data.items.length === 0 && <Empty>Nothing sent yet. Queue a campaign above.</Empty>}
          {box.data && box.data.items.length > 0 && (
            <Table>
              <thead>
                <tr>
                  <Th>Company</Th>
                  <Th>To</Th>
                  <Th>Status</Th>
                  <Th>Proposed dates</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>{box.data.items.slice(0, 40).map((m) => <Row key={m._id} m={m} />)}</tbody>
            </Table>
          )}
          <Button asChild variant="outline">
            <Link href="/officer/approvals">Review proposed dates in Approvals</Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
