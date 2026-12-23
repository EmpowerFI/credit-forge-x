import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  decodeVapidKeys, goalAlertNotification, isPushService, meiAlertNotification, outcomeOf, premiumAlertNotification, reminderNotification,
  testNotification,
} from "./push.ts";

Deno.test("a reminder carries no figure, and its tap opens the diary with its id", () => {
  const n = reminderNotification("daily", "6c1f0a8e-0000-4000-8000-000000000001");
  assertEquals(n.title, "Como foram suas vendas hoje? 💜");
  assertEquals(n.url, "/app/diario?lembrete=6c1f0a8e-0000-4000-8000-000000000001");
  for (const text of [n.title, n.body, reminderNotification("pause", "x").body, testNotification().body]) {
    assert(!/R\$|\d{2,}/.test(text), `no amount in: ${text}`);
  }
  assertEquals(reminderNotification("pause", "x").title, "Vamos pausar os lembretes");
});

Deno.test("a push service's answer, as it is recorded", () => {
  assertEquals(outcomeOf(201), "accepted");
  assertEquals(outcomeOf(200), "accepted");
  assertEquals(outcomeOf(410), "gone");
  assertEquals(outcomeOf(404), "gone");
  assertEquals(outcomeOf(403), "failed");
  assertEquals(outcomeOf(429), "failed");
  assertEquals(outcomeOf(500), "failed");
});

Deno.test("only the browsers' push services are ever called", () => {
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://web.push.apple.com/QGx2",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://wns2-par02p.notify.windows.com/w/?token=BQYAAA",
  ]) assert(isPushService(ok), ok);
  for (const bad of [
    "http://fcm.googleapis.com/fcm/send/x",
    "https://fcm.googleapis.com:8443/fcm/send/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evil.example/fcm.googleapis.com",
    "https://169.254.169.254/latest",
    "https://push.apple.com.example.org/x",
    "not a url",
  ]) assert(!isPushService(bad), bad);
});

Deno.test("the VAPID pair is read from its base64url JSON, and nothing else is accepted", () => {
  const pair = {
    publicKey: { kty: "EC", crv: "P-256", x: "x", y: "y" },
    privateKey: { kty: "EC", crv: "P-256", x: "x", y: "y", d: "d" },
  };
  const b64 = btoa(JSON.stringify(pair)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assertEquals(decodeVapidKeys(b64), pair);
  const noPrivate = btoa(JSON.stringify({ publicKey: pair.publicKey, privateKey: pair.publicKey }));
  assertThrows(() => decodeVapidKeys(noPrivate));
});

Deno.test("a MEI notice names the month and the due date, never an amount, and opens Meu MEI", () => {
  const soon = meiAlertNotification("das_soon", "a1", 2027, 1, "2027-02-22");
  assertEquals(soon.title, "O DAS de janeiro vence dia 22/02");
  assertEquals(soon.url, "/app/diario/perfil/mei?aviso=a1");
  assertEquals(meiAlertNotification("das_due", "a2", 2027, 1, "2027-02-22").title, "Hoje vence o DAS de janeiro");
  assertEquals(meiAlertNotification("dasn_soon", "a3", 2026, null, "2027-05-31").title, "A DASN-SIMEI de 2026 vence em 31/05");
  for (const kind of ["das_soon", "das_due", "dasn_soon", "dasn_due"] as const) {
    const n = meiAlertNotification(kind, "x", 2026, kind.startsWith("das_") ? 11 : null, "2026-12-21");
    assert(!/R\$/.test(n.title + n.body), `no amount in: ${n.title} ${n.body}`);
    assert(n.tag.startsWith("diario-mei-"));
  }
});

Deno.test("a Premium notice names the day it ends, never a price, and opens the Premium page", () => {
  const soon = premiumAlertNotification("trial_soon", "p1", "2027-03-30");
  assertEquals(soon.title, "Seu Premium grátis vai até 30/03");
  assertEquals(soon.url, "/app/diario/premium?aviso=p1");
  assertEquals(premiumAlertNotification("annual_soon", "p2", "2027-03-30").title, "Seu Premium anual vai até 30/03");
  for (const kind of ["trial_soon", "trial_last", "comp_soon", "comp_last", "annual_soon", "annual_last", "charge_failed"] as const) {
    const n = premiumAlertNotification(kind, "x", "2027-03-30");
    assert(!/R\$|\d+,\d\d/.test(n.title + n.body), `no price in: ${n.title} ${n.body}`);
    assertEquals(n.tag, "diario-premium");
    assert(n.title.length <= 60, `short enough for a lock screen: ${n.title}`);
  }
});

Deno.test("a goal notice names the goal and its day, and opens where the next step is done", () => {
  const soon = goalAlertNotification("goal_soon", "g1", "Organize sua rotina", "2027-01-24", "open_days");
  assertEquals(soon.title, 'A meta "Organize sua rotina" vai até 24/01');
  assertEquals(soon.url, "/app/diario/perfil/negocio?aviso=g1");
  const last = goalAlertNotification("goal_last", "g2", "Dê o primeiro passo", "2027-01-22", "pay_goal");
  assertEquals(last.title, 'Hoje é o último dia da meta "Dê o primeiro passo"');
  assertEquals(last.body, "Defina sua meta de pró-labore no Diário.");
  const broken = goalAlertNotification("streak_broken", "g3", "Construa um hábito", "2027-02-15", null);
  assertEquals(broken.url, "/app/diario?aviso=g3");
  assert(broken.body.includes("Construa um hábito"));
  for (const n of [soon, last, broken]) {
    assertEquals(n.tag, "diario-meta");
    assert(!/R\$|\d+,\d\d/.test(n.title + n.body), `no amount in: ${n.title} ${n.body}`);
  }
});
