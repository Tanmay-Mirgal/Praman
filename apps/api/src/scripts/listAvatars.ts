import "../config";

/** Lists LiveAvatar's public avatars so you can choose one per interviewer persona: npm run avatars -w @praman/api */
const key = process.env.LIVEAVATAR_API_KEY;
if (!key) {
  console.error("Set LIVEAVATAR_API_KEY in .env first.");
  process.exit(1);
}
const base = (process.env.LIVEAVATAR_BASE_URL || "https://api.liveavatar.com").replace(/\/$/, "");
for (let page = 1; page <= 10; page++) {
  const res = await fetch(`${base}/v1/avatars/public?page=${page}&page_size=100`, { headers: { "X-API-KEY": key } });
  const json = (await res.json()) as { data?: { next?: string | null; results?: Array<{ id: string; name: string; status: string; preview_url?: string }> }; message?: string };
  if (!res.ok) {
    console.error(`LiveAvatar returned ${res.status}: ${json.message ?? ""}`);
    process.exit(1);
  }
  for (const a of json.data?.results ?? []) if (a.status === "ACTIVE") console.log(`${a.id}  ${a.name}  ${a.preview_url ?? ""}`);
  if (!json.data?.next) break;
}
