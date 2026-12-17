// LINE webhook ของร้าน: ตอบ Group ID ในกลุ่มเมื่อเชิญ LINE OA เข้ากลุ่ม หรือพิมพ์ "groupid" ในกลุ่ม
// ไม่บันทึกกลุ่มอัตโนมัติ เพราะใครก็เชิญ LINE OA เข้ากลุ่มได้ เจ้าของร้านต้องนำ ID ไปใส่ใน Vault เอง
// ตั้ง secrets ของ Edge Function: LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN (ขั้นตอนใน README)

const encoder = new TextEncoder();

async function hasValidSignature(body: string, signature: string | null): Promise<boolean> {
  const secret = Deno.env.get("LINE_CHANNEL_SECRET");
  if (!secret || !signature) return false;
  let signatureBytes: Uint8Array;
  try {
    signatureBytes = Uint8Array.from(atob(signature), (char) => char.charCodeAt(0));
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, signatureBytes, encoder.encode(body)); // constant-time compare
}

function wantsGroupId(event: any): boolean {
  if (event.source?.type !== "group" || !event.replyToken) return false;
  if (event.type === "join") return true;
  return event.type === "message" && event.message?.type === "text" && event.message.text.trim().toLowerCase() === "groupid";
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response("ok");
  const body = await request.text();
  if (!(await hasValidSignature(body, request.headers.get("x-line-signature")))) {
    return new Response("invalid signature", { status: 401 });
  }
  const { events = [] } = JSON.parse(body);
  for (const event of events.filter(wantsGroupId)) {
    const response = await fetch("https://api.line.me/v2/bot/message/reply", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN")}`
      },
      body: JSON.stringify({
        replyToken: event.replyToken,
        messages: [{
          type: "text",
          text: `Group ID ของกลุ่มนี้:\n${event.source.groupId}\n\nนำไปใส่ใน Supabase Vault ชื่อ line_notify_to เพื่อให้แจ้งเตือนคิวจองเข้ากลุ่มนี้`
        }]
      })
    });
    if (!response.ok) console.error("LINE reply failed", response.status, await response.text());
  }
  return new Response("ok"); // LINE expects 200 even when nothing was replied
});
