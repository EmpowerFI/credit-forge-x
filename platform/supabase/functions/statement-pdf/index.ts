// statement-pdf — a bank statement PDF, read by the model, for her to confirm.
//
// Called by the diary in the browser (/app/diario/extrato) with her session
// and { pdf: <base64> }, once she has confirmed that this file goes to the AI.
// Answers { bank, from, to, card_bill, movements } and stores nothing: the
// browser then treats them exactly as an OFX's movements. See
// _shared/statement-pdf.ts for what is sent and how the answer is checked.
//
// Refused with ai_off when she has turned the AI off (the weekly tip's
// switch, entrepreneurs.ai_reading), and unavailable without
// ANTHROPIC_API_KEY.
//
// Secrets: ANTHROPIC_API_KEY, optional ANTHROPIC_MODEL; SUPABASE_URL,
// SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY from the runtime.

import { createClient } from "@supabase/supabase-js";
import { spDate } from "../_shared/journal.ts";
import { DEFAULT_MODEL, parseAnthropicResponse } from "../_shared/report.ts";
import { checkStatement, MAX_PDF_BYTES, STATEMENT_TOOL, statementPdfRequest } from "../_shared/statement-pdf.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "not_signed_in" }, 401);
  const asCaller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: who, error: whoError } = await asCaller.auth.getUser();
  if (whoError || !who.user) return json({ error: "not_signed_in" }, 401);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: me } = await db.from("entrepreneurs").select("id, ai_reading").eq("profile_id", who.user.id).maybeSingle();
  if (!me) return json({ error: "not_enrolled" }, 403);
  if (!me.ai_reading) return json({ error: "ai_off" }, 403);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "pdf_unavailable" }, 503);

  let pdf: string;
  try {
    const body = await req.json() as { pdf?: unknown };
    pdf = typeof body?.pdf === "string" ? body.pdf.replace(/\s/g, "") : "";
  } catch {
    return json({ error: "pdf_invalid" }, 400);
  }
  // Base64 is 4 characters for 3 bytes; a PDF starts with "%PDF" (JVBER in base64).
  if (!pdf.startsWith("JVBER") || !/^[A-Za-z0-9+/]+={0,2}$/.test(pdf)) return json({ error: "pdf_invalid" }, 400);
  if (pdf.length * 3 / 4 > MAX_PDF_BYTES) return json({ error: "pdf_too_large" }, 413);

  const model = Deno.env.get("ANTHROPIC_MODEL") || DEFAULT_MODEL;
  const { url, init } = statementPdfRequest(apiKey, model, pdf);
  let answer: unknown;
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(110_000) });
    answer = await response.json();
    if (!response.ok) {
      // The file is hers and is never logged; the model's error is.
      console.error("statement pdf: model answered", response.status, JSON.stringify(answer).slice(0, 300));
      return json({ error: "pdf_unreadable" }, 502);
    }
  } catch (error) {
    console.error("statement pdf: model call failed", error);
    return json({ error: "pdf_unreadable" }, 502);
  }
  const parsed = parseAnthropicResponse(answer, STATEMENT_TOOL.name);
  if (!parsed) return json({ error: "pdf_unreadable" }, 502);
  console.log("statement pdf read", model, parsed.inputTokens, parsed.outputTokens);
  try {
    return json(checkStatement(parsed.input, spDate(new Date())));
  } catch (error) {
    const code = error instanceof Error ? error.message : "pdf_unreadable";
    return json({ error: code === "not_a_statement" || code === "no_movements" ? code : "pdf_unreadable" }, 422);
  }
});
