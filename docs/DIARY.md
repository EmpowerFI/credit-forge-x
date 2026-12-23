# The EmpowerFI diary

The diary is the entrepreneur's daily financial record. It is free, on the web at **[www.empowerfi.io/app/diario](https://www.empowerfi.io/app/diario)**, and installable as an app on the phone (a PWA). Since 5 November 2026 it is the only channel: the WhatsApp check-in and the store apps came before it ([STUDY-WHATSAPP.md](STUDY-WHATSAPP.md) is kept as history).

**Real data, a separate database.** The diary has its own client (`src/app/diary/db.ts`, `VITE_DIARY_SUPABASE_URL` and `VITE_DIARY_SUPABASE_PUBLISHABLE_KEY`) pointed at the app's production database. The rest of the platform, the showroom, stays on its own project with simulated data, so real figures never land there. A build that points the diary at the showroom shows "the diary is not open here yet".

## What she sees

| Screen | Route | What |
|---|---|---|
| **Sign in** | `/app/diario/entrar` | A 6-digit code sent to her e-mail. An account of the EmpowerFI app is reused. |
| **Today** (Hoje) | `/app/diario` | *I sold or spent*, one item at a time, typed (voice left the web diary; it lives on only in the Seeker hackathon build); paid now, later or in instalments. *No activity?* records a quiet day in one tap. Then **Your month** (sales, business expenses, her monthly owner's pay (*pró-labore*, called *salário* until 16 Dec 2026) and the profit so far), **Suas recompensas** once a devnet reward was paid into her wallet ([MISSIONS.md](MISSIONS.md)), the day's summary (*Hoje no seu negócio*: sales, expenses and, on a line of its own, always shown, her personal spending), **Your week** and the campaigns open to her. |
| **History** (Histórico) | `/app/diario/historico` | The days she recorded, with corrections and voids, and her Missions rewards. |
| **Statement** (Extrato) | `/app/diario/extrato` | *Importar extrato*: her bank's OFX or CSV, read on her phone, or a PDF (text taken out and masked on the phone, read by `statement-pdf` only with the AI on and her OK for that file; nothing is kept). Each movement is suggested as a sale or an expense of the business on screen; she confirms them. Each line is *Do negócio*, *Pessoal* (an expense then goes in as Gasto pessoal; a personal income is not recorded) or *Não registrar*. It can fill days up to 400 back, before her diary too; those days count for no reward, not for the attestation and not in the sponsor's figures. |
| **Reports** (Relatórios) | `/app/diario/relatorios` | **Como foi o seu mês**: any month she has recorded, in plain words rather than a DRE. One sentence first (sold, spent, what was left), each amount in the colour of its line. Then what came in (sales received, by how she was paid) and what went out in three kinds, each split by category: variable expenses that follow her sales (goods, packaging, card and app fees, transport), fixed expenses that come every month (rent and bills, staff, advertising, loan instalments) and other (equipment, no category), with how much of every R$ 100 sold went on variable expenses. Then what was left before her pró-labore, her pró-labore, and the profit or loss. Her **personal spending** (*Gasto pessoal*, category `withdrawal`, called *Retirada para casa* until 16 Dec 2026) is shown apart, never as a business cost: a line of its own on the month card, always shown, in purple (`--personal`; sales are blue, expenses terracotta), with its share of the month's sales, and in the detail, with what is still to receive or pay in later months. Sales and purchases made in the month in instalments or to pay later are summed in a box of their own: the whole amount, what falls due in the month (already in the statement) and what falls due later, so an instalment purchase never looks missing. It counts money as **Your month** does, so the two agree (`diary_month_statement`). A finished, well-kept month has *Baixar planilha (.csv)* (`diary_month_export`). |
| **Challenges** (Desafios) | `/app/diario/desafios` | *Minha jornada*: her campaign's progress and reward, the campaigns open to her, and the sponsors (the old Sponsors tab, `/app/diario/patrocinadores`, redirects here). *Who supports you*: the sponsors of the **real** campaigns running today that she is in, one tile each, the logo (or the name) opening the sponsor's page in a new tab. A campaign's co-sponsors show too, each with its own logo and link (`program_cosponsors`, 20270106). Devnet campaigns never show here; the dashboard sets which campaigns are real ([MISSIONS.md](MISSIONS.md)). Below them, *Parceiros estratégicos*: EmpowerFI's strategic partners (such as conta.vc), added, ordered and hidden from the dashboard's **Partners** page (`strategic_partners`, `partner_save`, `diary_partners`). A partner tied to no campaign shows to every entrepreneur; one tied to campaigns in the campaign's form (`program_partners`, `campaign_partners_set`) shows only to the women in them, with the campaign's name. |
| **Conexões** | `/app/diario/conexoes` | Women find each other's businesses. See [Conexões](#conexões-since-15-december-2026-migration-20270205000000) below. |
| **Profile** (Minha conta) | `/app/diario/perfil/:section` | Her data; **Meus negócios** (her businesses, the days each opens, the pay goal); **Atestado de engajamento**; reminders (`/app/diario/lembretes` redirects here); install; privacy and the impact-figures consent; the AI choice; help; language; deleting her account. |

- **Days off.** The days her business does not open (set in Reminders) ask for nothing: on such a day Today says *Dia de descanso* instead of asking how it went, and **Your week** shows it disabled. She can still note a sale on it, and that day then counts as kept. A Missions campaign is completed by recording every day she opens within its 30 days.
- **Her monthly pró-labore** (her owner's pay; *salário* until 16 Dec 2026, renamed to treat her as the owner of a business). The month card asks for it once (she can leave it for later) and the profit is what is left after the expenses and that pró-labore. A day's share of it is counted only on the days her business opens.
- **The tip of the week** (*Dica da semana*) — **parked since 9 Dec 2026** (`WEEKLY_TIP_PARKED` in `src/app/diary/diary.ts`, PR #215); it is not written or shown. As it worked (since 13/11/2026; before, a *leitura*, then briefly a longer *conselho*). When a week closes with at least three days kept, `diary-reading` writes it the next time she opens the diary, in the manner of a small-business adviser: one word of praise for a good practice or one place to improve, given what she sells and the week's figures, and one small action that costs nothing — at most three short sentences, and nothing else is shown. The model (`_shared/report.ts`, tool `write_tip`) sees her sector and the week's figures, including sales by how she was paid and expenses by category; every number it writes is checked against hers, it may not speak in Sebrae's name, and a refused or missing answer is replaced by fixed sentences. A reading written before shows its action. By AI only if she agreed.
- **The tutorial.** A carousel of screenshots of the diary itself (`tour-steps.ts`), shown once and reopened from Reminders. Retake the pictures whenever a screen changes: `scripts/diary/tour-shots.mjs` answers every call itself, so it needs no account and no network.
- **More than one business** (since 10 Dec 2026, migration `20270128000000`). Each business has its own lines, days, pró-labore and open days (`diary_businesses`); the switcher at the top of each screen picks the one shown. A campaign day counts if *any* of her businesses recorded it.
- **The engagement attestation** (since 15 Dec 2026, `diary_attestation`). Under Minha conta: a passport page that is issued at 60 days of diary and complete at 90, with her months, how her clients pay and her biggest expenses. It attests that she kept the diary, not that she is ready for credit; credit offers to partners are paused (`private.credit_offers_paused()`).
- **The week's goal** (*meta da semana*) is **parked since 15 Dec 2026** (`WEEK_GOAL_PARKED`): she is no longer asked for one.
- **Offline.** Items she noted but has not saved stay on the phone (`localStorage`) until she confirms them.

## Conexões (since 15 December 2026, migration `20270205000000`)

- **Joining.** For the business on screen she picks up to 10 things she **offers** and up to 10 she **looks for**, from 31 options (`match_options`; her sector's first, then the general ones). *Mostrar meu negócio* puts her in the list; *Receber contato pelo WhatsApp* with her number lets others call her (the number is pre-filled from her app account). Only a business that joined sees the others.
- **Matches.** Up to 20 businesses whose offer meets her search or the other way round: first those that fit both ways (*Combina nos dois sentidos*), then the same city, the same state, the rest of Brazil. A card shows the business name, city and what fits — never her name or her number. Her own other businesses, archived ones, hidden ones and anyone banned in the marketplace are left out.
- **Contact.** *Conversar no WhatsApp* shows only where the other woman allowed it. The `wa.me` link is built on the server when she taps (`diary_match_contact`), at most **5 different businesses a day** per woman; the same one again is free. Turning WhatsApp off erases the number.
- **Ocultar** hides a business from both of them; **Denunciar** (spam, fake, abuse, other) hides it too and sends it to the console's queue: *Moderation → Conexões reports* in `empowerfi-dashboard`. *Keep and remove* takes the business out of Conexões and erases its number; *Dismiss* closes the report; *Restore* brings it back.
- **Where.** Tables `match_*` (no direct access; only the `diary_match*` and `admin_match_*` functions), the screen `src/app/diary/Conexoes.tsx`, pgTAP `diary_conexoes.test.sql`. WhatsApp here is only a link to her own number; the EmpowerFI WhatsApp channel is discontinued.

## Campaigns and sponsors

- A campaign is a `programs` row of a sponsor. She is in one through `program_participants` (by e-mail) or, for a published Missions campaign, by sharing her impact figures. The house campaign, EmpowerFI's own, has no end.
- Sponsors see only group totals, never her name: every count obeys the floor of five women. Their reserved area is `/impacto` (the site links to it as *Área do patrocinador*: in the menu, the footer and the Sponsors page); a sponsor sees a campaign once one of its e-mails is in `sponsor_viewers`.
- **Real or devnet** (`programs.is_real`): only real campaigns put a sponsor in her sponsors list (Desafios). Dashboard campaigns start real; Missions campaigns start devnet.
- Missions pays a reward into a wallet that is hers on chain once she keeps 30 days: [MISSIONS.md](MISSIONS.md).

## Where things are

| Piece | Where |
|---|---|
| Screens | `src/app/diary/` (`DiaryApp.tsx` holds the routes and the tab bar) |
| Calls | `src/app/diary/diary.ts`: one function per `diary_*` database function (`diary_profile`, `diary_record`, `diary_history`, `diary_month`, `diary_monthly_need_set`, `diary_readings`, `diary_sponsors`, `diary_attestation`, `diary_match_*`, …) |
| Edge Functions | `diary-speak` (voice into a draft; used only by the Seeker build since voice left the web diary), `statement-pdf` (a masked PDF statement's text into lines), `diary-reading` (the tip of the week, parked), `diary-push` (reminders, by pg_cron every fifteen minutes), `diary-billing` (Premium payments: QR code, cancel, refund, Asaas webhook, daily reconciliation) |
| Push keys | `scripts/diary/generate-push-keys.mts`, once per environment. Never regenerate them: every phone's subscription would stop. |
| Tests | `src/app/diary/diary.test.ts`; the database functions in the migrations' pgTAP suite |

## Where a day's figures come from (since 19 November 2026, migration `20270113000000`)

The diary counts each line when its money moves (20261221), so a day's "vendeu" and "gastou" can hold an instalment of a line from another day, and leave out what the day's own lines leave for later. `diary_history` now returns, per day, `falling_due` (the instalments of lines from other days that fell due that day: kind, amount, which instalment of how many, and the day the line was made) and `later_cents` (what that day's lines leave for later, by kind). The Today summary and the History list show both under the day's figures (`DayNotes.tsx`): each instalment as "Parcela 1/3 de venda" (or "de gasto"; "Venda recebida hoje" / "Gasto pago hoje" for a single later payment) with its amount, and in small letters the category (an expense), the payment method and the day it was made (`payment_method` since `20270114000000`); then "R$ 150,00 em gastos vencem depois e não contam hoje."

## Paying for Premium (since 22 December 2026, migration `20270212000000`)

Monthly by Pix Automático, the year by one ordinary Pix. The PSP is Asaas; the
account is in Guessanti's name, so her bank shows Guessanti and the QR code
says so. Asaas's sandbox cannot simulate Pix Automático, so on dev a
simulator in `diary-billing` stands in for it and the diary shows a
"Simulador (só no dev)" card for simulated subscriptions.

| | |
|---|---|
| Rules | `private.diary_premium` (who has Premium today) and `public.diary_billing_apply` (one PSP event, once). Paying in the trial starts the paid period after it. A failed monthly charge: 7 days of grace, up to three new attempts. Cancel: lasts to the end of what she paid. Refund: within 7 days of paying, Premium ends that day. The year never renews by itself. |
| Function | `platform/supabase/functions/diary-billing`, adapter in `_shared/billing.ts` (Asaas and the simulator behind one interface). |
| Secrets (by name) | `BILLING_PSP` (`asaas` or `simulator`; unset = simulator), `BILLING_MONTHLY_SIMULATED` (`true` = monthly on the simulator while the rest uses Asaas), `ASAAS_API_KEY`, `ASAAS_ENV` (`sandbox` or `production`), `ASAAS_WEBHOOK_TOKEN`, `BILLING_PAYEE_NAME`, `DIARY_BILLING_SECRET` |
| Vault (reconciliation) | `diary_billing_url` (the function's URL) and `diary_billing_secret` (= `DIARY_BILLING_SECRET`). pg_cron `diary-billing-reconcile` runs at 06:10 São Paulo. |
| Asaas webhook | URL = the function's URL; auth token = `ASAAS_WEBHOOK_TOKEN`; events: payments (`PAYMENT_*`) and Pix Automático (`PIX_AUTOMATIC_*`). |
| Console | `public.diary_premium_billing_admin()`: MRR, subscribers, failed charges, refunds. Simulated subscriptions never count in the MRR. |

Order on dev: the simulator first (only `BILLING_PAYEE_NAME`), then the Asaas
sandbox with `BILLING_MONTHLY_SIMULATED=true`. After her sign-off on dev, one
real monthly subscription at R$ 1 on her own account (price set in the
console), cancelled and refunded, before Premium opens to the women.


## Premium notices on her phone (migration `20270213000000`)

`diary-push` sends them in its fifteen-minute run, after the MEI notices, from 9h in her time zone. At most two for each end of a period, decided 22/12/2026:

| Notice | When |
|---|---|
| `trial_soon`, `trial_last` | 7 to 2 days before her free trial ends; its last day |
| `comp_soon`, `comp_last` | the same for a comp |
| `annual_soon`, `annual_last` | 30 to 2 days before her paid year ends; its last day |
| `charge_failed` | once, when a monthly Pix Automático charge fails (grace) |

None goes when she has already paid for what follows, or when Premium is not offered. No price and no name; a tap opens `/app/diario/premium`. No switch of its own: turning the diary's notifications off on her phone stops them. Claimed in `diary_premium_alerts` (one per kind and period), like `diary_mei_alerts`. Nothing new to configure: the push keys and cron are the ones the reminder already uses.

## A new price and who already subscribes (migration `20270214000000`)

A Pix Automático authorization carries a fixed amount and Asaas documents no way to change it, so D3 was revised on 22/12/2026: whoever subscribes keeps the price she authorized. A new console price applies to new subscriptions; a year is renewed at the price of the day, shown before she pays. No 30-day notice is needed, because nothing she pays changes without her.

When the monthly price goes down, a renewing monthly subscriber (paid, not failing) sees "Mudar para R$ X por mês" on her subscription. It opens one new Pix: a new authorization at the lower amount, paying the month after the one she has. Once it is paid, `diary_billing_apply` hands back her old authorization (`cancel_authorization`) and `diary-billing` cancels it. If that fails, the daily reconciliation retries it (`switches`). Her 7 days to change her mind stay those of when she first subscribed.

## Notas fiscais (migration `20270215000000`)

Every payment received gets an NFS-e from the Asaas account's company, Guessanti IT. The founder confirmed this on 22/12/2026, after checking with her accountant. This covers the year's Pix and each month of Pix Automático alike.

- **Asking.** `diary-billing` asks Asaas for the nota with the payment (`POST /invoices`) as soon as the payment's webhook is applied. Before asking, it checks whether that payment already has a nota (`GET /invoices?payment=`), so a lost answer never gives her two.
- **Answer.** The city's answer comes back through the `INVOICE_*` webhooks: the nota's number and PDF. Her Payments list in the diary shows **Nota fiscal** beside **Comprovante**.
- **Refund.** A refunded payment's nota is cancelled. A nota that was never issued is not needed.
- **Failures.** A failed ask is retried by the next call or by the daily reconciliation. After 5 failures, the console shows it under `invoice_problems`, with what Asaas said. The reconciliation also asks about notas whose webhook is more than an hour late.
- **Simulator.** It authorizes at once, with a `SIM-` number and no PDF.

| Piece | Where |
|---|---|
| Columns | `diary_billing_payments.invoice_*`. `invoice_status` is `pending`, `scheduled`, `authorized`, `error`, `cancel_pending`, `cancelling`, `cancelled`, `cancel_denied` or `not_needed`. |
| Trigger | `diary_billing_invoice_due`: a payment received is `pending`; a refunded one is `cancel_pending`, or `not_needed` if no nota was issued. |
| RPCs (service role) | `diary_billing_invoice_work` (claims items for 10 minutes), `diary_billing_invoice_update` (never steps a nota back), `diary_billing_invoice_failed`. |
| Secrets (by name) | `BILLING_NFSE_SERVICE_CODE` or `BILLING_NFSE_SERVICE_ID` (the city's service, as the accountant gives it), optional `BILLING_NFSE_SERVICE_NAME` (default: the official text of item 1.03), optional `BILLING_NFSE_ISS` (percent, default 0), optional `BILLING_NFSE_NOTE`. Without a code, Asaas is asked for nothing and the payments wait; the simulator needs none. |
| Asaas panel | Fiscal settings of the account: municipal inscription, tax regime, and the city's login or digital certificate. Webhook: add the `INVOICE_*` events. |

**Taxes on the nota.** ISS is the rate in `BILLING_NFSE_ISS` (0 when unset: Guessanti IT, in the Simples Nacional, pays its ISS in the DAS), not withheld. The service is item 1.03 (national code 01.03.0x, chosen with the accountant 23/12/2026). PIS, COFINS, CSLL, INSS and IR are 0, as for a Simples Nacional company. If the accountant says Guessanti IT is not in the Simples, `_shared/billing.ts` needs those taxes before going live.
