const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));

function section(start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error("Missing source marker: " + start);
  const to = source.indexOf(end, from + start.length);
  if (to < 0) throw new Error("Missing end marker: " + end);
  return source.slice(from, to);
}

Deno.test("admin endpoints require a valid active owner or staff role", () => {
  const auth = section("const adminAction =", "const dailyApiKey");
  if (!auth.includes('authorization.startsWith("Bearer ")')) throw new Error("Bearer session is not required.");
  if (!auth.includes("db.auth.getUser(accessToken)")) throw new Error("Supabase must validate the user session.");
  if (!auth.includes('.select("role,is_active")')) throw new Error("Role and active state must be loaded.");
  if (!auth.includes('!roleRow.is_active')) throw new Error("Paused staff must be denied server-side.");
  if (!auth.includes('["owner", "staff"].includes(roleRow.role)')) throw new Error("Only owner/staff roles may enter admin actions.");
});

Deno.test("staff cannot read private reflection records or research exports", () => {
  const list = section('if (action === "admin_list")', 'if (action === "admin_export_research")');
  if (!list.includes('if (adminRole !== "owner")')) throw new Error("admin_list must be owner-only for private records.");
  if (!list.includes("reports: [], staff: []")) throw new Error("Staff response must not include private records or staff roster.");
  const exportBlock = section('if (action === "admin_export_research")', 'if (action === "admin_question_list")');
  if (!exportBlock.includes('if (adminRole !== "owner")')) throw new Error("Research export must be owner-only.");
});

Deno.test("question review and staff management are owner-only", () => {
  for (const marker of [
    'if (action === "admin_question_list")',
    'if (action === "admin_question_update")',
    'if (action === "admin_invite_staff")',
    'if (action === "admin_set_staff_active")',
  ]) {
    const i = source.indexOf(marker);
    if (i < 0) throw new Error("Missing endpoint: " + marker);
    const block = source.slice(i, i + 700);
    if (!block.includes('if (adminRole !== "owner")')) throw new Error("Endpoint is not explicitly owner-only: " + marker);
  }
});

Deno.test("private messages, voice access, and call controls are owner-only", () => {
  const actions = [
    "admin_call_start", "admin_call_status", "admin_call_join", "admin_call_end",
    "admin_conversation_message_send", "admin_conversation_message_list",
    "admin_voice_list", "admin_voice_prepare", "admin_voice_commit",
  ];
  for (const action of actions) {
    const marker = 'if (action === "' + action + '")';
    const i = source.indexOf(marker);
    if (i < 0) throw new Error("Missing sensitive endpoint: " + action);
    const block = source.slice(i, i + 900);
    if (!block.includes('if (adminRole !== "owner")')) throw new Error("Sensitive endpoint is not owner-only: " + action);
  }
});

Deno.test("staff cannot be promoted or reactivated through a non-owner path", () => {
  const invite = section('if (action === "admin_invite_staff")', 'if (action === "admin_set_staff_active")');
  if (!invite.includes('if (adminRole !== "owner")')) throw new Error("Staff invitation must be owner-only.");
  const active = section('if (action === "admin_set_staff_active")', 'const paidVoiceStatuses');
  if (!active.includes('if (adminRole !== "owner")')) throw new Error("Staff activation changes must be owner-only.");
  if (!active.includes('.eq("role", "staff")')) throw new Error("Owner must not use this action to alter their own role.");
});
