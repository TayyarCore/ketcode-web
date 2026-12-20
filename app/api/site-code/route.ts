const reply = (data: unknown, status = 200) =>
  Response.json(data, {status, headers: {"Cache-Control":"private, no-store"}});

export async function POST(request: Request) {
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return reply({},401);
  try {
    const {id, issue} = await request.json();
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) || typeof issue !== "boolean") return reply({},400);
    const base = process.env.SUPABASE_URL?.replace(/\/$/, "");
    const key = process.env.SUPABASE_PUBLISHABLE_KEY;
    const target = process.env.TAYYAR_SUPABASE_URL;
    const api = process.env.TAYYAR_PUBLISHABLE_KEY;
    if (!base?.startsWith("https://") || !key || !target?.startsWith("https://") || !api) return reply({},503);
    const headers = {authorization:auth,apikey:key};
    const read = async (path: string) => {
      const response = await fetch(base + path,{headers,cache:"no-store",redirect:"error"});
      return response.ok ? response.json() : null;
    };
    const user = await read("/auth/v1/user");
    if (!user?.email_confirmed_at || !user.id) return reply({},403);
    const rows = await read("/rest/v1/delivery_orders?select=source_key,client_id,ends_on&id=eq." + id);
    const order = rows?.[0];
    if (!order?.source_key || order.client_id !== user.id ||
        (order.ends_on && Date.now() >= Date.parse(order.ends_on+"T21:00:00Z"))) return reply({},403);
    // Server-only per-order configuration. Never trust browser-provided routing.
    const binding = JSON.parse(process.env.TAYYAR_FACTORY_ORDERS || "{}")[order.source_key];
    if (binding?.client !== user.id || !/^[a-f0-9]{64}$/.test(binding.secret)) return reply({},403);
    const response = await fetch(target + "/rest/v1/rpc/factory_site_code",{
      method:"POST",cache:"no-store",redirect:"error",
      headers:{apikey:api,"Content-Type":"application/json"},
      body:JSON.stringify({p_order:order.source_key,p_secret:binding.secret,p_issue:issue})
    });
    if (!response.ok) return reply({},503);
    const data = await response.json();
    if (issue && data?.status === "issued" && /^[A-F0-9]{16}$/.test(data.code)) return reply({code:data.code});
    if (["ready","linked","wait"].includes(data?.status)) return reply({status:data.status});
    return reply({},403);
  } catch { return reply({},503); }
}
