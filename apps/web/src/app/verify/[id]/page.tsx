"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { API_URL } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { SealMark } from "@/components/AppShell";

interface Proof {
  valid: boolean;
  status: "valid" | "revoked" | "expired" | "no_longer_valid";
  signatureValid: boolean;
  proof: { skill: string; holder: string; institution: string; verifiedAt: string | null; expiresAt: string | null; method: string; evidenceCount: number };
  publicKey: string;
}

const STATUS_TEXT: Record<Proof["status"], string> = {
  valid: "This skill proof is valid",
  revoked: "The holder withdrew this proof",
  expired: "This skill verification has expired",
  no_longer_valid: "This skill is no longer verified",
};

/** Public page: no login. Shows only the signed minimal payload and its live status. */
export default function VerifyPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Proof | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    fetch(`${API_URL}/public/verify/${id}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setMissing(true)))
      .catch(() => setMissing(true));
  }, [id]);

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-4 py-10">
      <div className="flex items-center gap-2 text-ink">
        <SealMark className="h-8 w-8" />
        <span className="font-display text-xl">Praman</span>
      </div>
      {missing && (
        <div className="rounded-2xl border border-line bg-white p-6">
          <h1 className="font-display text-2xl">Proof not found</h1>
          <p className="mt-2 text-sm text-claim">This link does not match any proof. Check the QR code or ask the holder for a fresh link.</p>
        </div>
      )}
      {!missing && !data && <p className="text-sm text-claim">Checking the signature...</p>}
      {data && (
        <div className={`rounded-2xl border bg-white p-6 ${data.valid ? "border-seal" : "border-lapse"}`}>
          <h1 className="font-display text-2xl">{STATUS_TEXT[data.status]}</h1>
          <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-claim">Skill</dt>
            <dd className="font-semibold">{data.proof.skill}</dd>
            <dt className="text-claim">Holder</dt>
            <dd>{data.proof.holder}</dd>
            <dt className="text-claim">Institution</dt>
            <dd>{data.proof.institution}</dd>
            <dt className="text-claim">Verified on</dt>
            <dd>{fmtDate(data.proof.verifiedAt)}</dd>
            <dt className="text-claim">Valid until</dt>
            <dd>{fmtDate(data.proof.expiresAt)}</dd>
            <dt className="text-claim">How</dt>
            <dd>
              {data.proof.method === "viva" ? "Defended their own GitHub code in a viva, approved by a reviewer" : "Mentor attestation, approved by a second reviewer"}
              {data.proof.evidenceCount > 0 && `, ${data.proof.evidenceCount} evidence file(s)`}
            </dd>
            <dt className="text-claim">Signature</dt>
            <dd className={data.signatureValid ? "text-seal" : "text-alarm"}>{data.signatureValid ? "Genuine (Ed25519)" : "Does not match. Do not trust this page."}</dd>
          </dl>
          <details className="mt-4 text-xs text-claim">
            <summary className="cursor-pointer">Verify it yourself</summary>
            <p className="mt-1">Public key (Ed25519, SPKI PEM). Sign-check the canonical JSON of the proof fields with it.</p>
            <pre className="mt-1 overflow-x-auto rounded bg-paper p-2">{data.publicKey}</pre>
          </details>
        </div>
      )}
      <p className="text-xs text-claim">Only a first name and last initial are shown. No CGPA, contact details or repo contents are shared.</p>
    </main>
  );
}
