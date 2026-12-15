# The diary's next four features — plan

**Source:** founder's brief, 9 Dec 2026.
**Status, 15 Dec: all four features, and the engagement attestation (5), are in production.** 4 on 9 Dec (PR #214); 3 on 10 Dec (PRs #216 and #217); 2 on 14 Dec (PR #218); 5 on 15 Dec (PRs #219, #220); 1 on 15 Dec (PR #222, console PR #49). Parked: the weekly AI tip (PR #215, 9 Dec) and the week's goal (PR #221, 15 Dec). The founder accepted every recommendation (D1–D9 as below).

| # | Feature | Size | Depends on |
|---|---|---|---|
| 4 | Download the month as `.csv` | S (2–3 days) | — |
| 3 | More than one business | L (2–3 weeks) | — |
| 2 | Bank statement upload pre-fills the diary | L (2–3 weeks) | 3 |
| 1 | Business matching, with WhatsApp contact by consent | M–L (2 weeks) | 3 |

**Recommended order: 4 → 3 → 2 → 1.**

- **4 goes first.** It is small, touches nothing structural and ships value this month.
- **3 goes next because 1, 2 and 4 all attach to *a business*.** Built before it, each would key on the woman and need redoing.
- **2 comes before 1** because it feeds the habit the campaigns measure. Matching needs a critical mass of women in the same city or sector, which 12–55 women do not make yet.

---

## 0 · How every feature travels: dev → test → production

The diary reads the app's database (`VITE_DIARY_SUPABASE_URL`). Its schema lives in `platform/supabase/migrations`, and its functions in `platform/supabase/functions`.

| Stage | Where | What proves it |
|---|---|---|
| **Develop** | local stack (`npx supabase start --workdir platform`) | the pgTAP suite and `vitest`; `scripts/platform/fresh-install-run.sh` for ordering |
| **Test** | dev `boivrcjvsnrmzbregavl`, plus the branch's Vercel **preview** on `empowerfi-seeker-dev`, whose `VITE_DIARY_SUPABASE_*` already point at dev | the founder runs the feature end to end with a test account; the test script for each feature is below |
| **Production** | `efylyaroluqatqmtuuml`, the production site | `scripts/platform/apply-credit-migrations.sh` against prod (not `db push`), merge to `main`, functions deployed, smoke check |

**Checked 9 Dec: the test database is dev, not staging.** Staging (`tfjxvliinkhlimxfrkpr`) has no diary at all. Dev and prod both record the platform's 201 migrations up to `20270126000000` in `credit_migrations.schema_migrations`, so they match. The platform never uses `db push`: `supabase_migrations` belongs to the mobile app's repo, and `apply-credit-migrations.sh` applies the platform's migrations and records them with their checksum. Before each feature, compare `credit_migrations` on dev and prod; any gap goes to dev first.

**One rule for every migration:** additive and reversible within the release. Add the new column or table and backfill it, ship the code that uses it, and only drop the old path in a later release.

**Feature flags.** Each feature ships dark behind a build-time flag in `src/app/diary/` (the `COMPOSER_PARKED` / `BILLING_PARKED` pattern). Production then gets the schema before the founder turns the screen on.

---

## 5 · Engagement attestation (60 and 90 days)

**Founder's decision (14 Dec):** sixty days of diary attest that she kept it, not that she is ready for a loan. There is no financial model yet.

**In production since 15 Dec (PRs #219 and #220, migrations 20270203 and 20270204; console PR #47):**
- Migration `20270203000000_an_attestation_of_engagement_not_of_credit.sql`: `diary_attestation(p_business_id)` returns her status (being built until 60 days, issued at 60, complete at 90), the days in her diary (a statement's days before it do not count), and the chosen business's money from her diary's first day: month by month sales, expenses and balance (counted as the month statement counts them), how her clients pay most often (by line), and her biggest fixed and variable expense. `private.expense_nature` follows the month report's split (`Reports.tsx` KINDS), except marketing: variable by default, and fixed in the attestation only when, in each of the last three complete months, she spent on it within 10% of the three months' average (`private.marketing_is_steady`, founder decision 15 Dec). Since 20270204 the month report follows the same rule through one helper, `private.marketing_is_fixed(business, month)`: the three complete months up to the month shown (the three before it while it runs). `diary_month_statement` returns `marketing_fixed`, The report shows the lines without explaining the kinds (founder, 15 Dec: too much explanation).
- No credit offer goes to a partner, at any number of days: `private.credit_offers_paused()` returns true and `share_propose` refuses with `credit_offers_paused` (P0001, so the automatic proposal leaves the benefit waiting). `share_candidates` says `credit_paused`. To lift it, a migration makes the function return false.
- The app: **Minha conta > Atestado de engajamento** (`src/app/diary/Attestation.tsx`), a passport page with the stamp, the days against 60 and 90, the months, and the three highlights. It says it is not a credit analysis.
- pgTAP `diary_attestation.test.sql` (19).

**Test script (dev):** open Perfil > Atestado de engajamento on an account under 60 days (being built, days left), and on one over 60 (issued, date of the sixtieth day). With two businesses, switch and check the money changes and the days do not.

---

## 4 · The month as a spreadsheet (`.csv`)

**What she gets.** On **Reports**, under a month she has recorded, a button *Baixar planilha (.csv)*. The file opens in Excel, Google Sheets and Numbers.

**In production since 9 Dec (PR #214):** `diary_month_export` (migration `20270127000000`, pgTAP `diary_month_export.test.sql`, 16 tests), `src/app/diary/monthCsv.ts` (7 vitest tests) and the button on Reports.

**Who gets it: "registered the month" is the rule that already exists.** `journal_month_status` counts a month when no calendar week in it is missing more than one day. Days off and "no activity" days count. The same rule closes the month for the credit engine, so one definition serves both. While the month is still open, or it falls short, the button is replaced by one line saying why and how many days are missing. **D1 (accepted):** this rule, with one addition from the founder's 06/12 decision (20270126): a day her business does not open counts as filled. The month must also have ended, with at least one day recorded.

**Enforced on the server.** A new `diary_month_export(p_period, p_business_id)` checks the rule and returns the rows. The browser only formats them, so hiding a button is not the gate.

**The file**

- **Format.** UTF-8 with a BOM, `;` as the separator, decimal comma and `dd/mm/aaaa` dates. This is what a Brazilian Excel opens without the import wizard. `.csv` it is, not `.xlsx`: one less dependency, and it opens everywhere.
- **Columns:** Data · Tipo (Venda/Gasto) · Descrição · Categoria · Forma de pagamento · Valor (R$) · Parcela · Vencimento · Situação (ativa/anulada) · Origem (anotada/extrato — after 2).
- **Summary.** The month's summary (sold, spent, salary, what was left) goes in a second file, or as rows at the end. **D2:** prefer one file with summary rows at the end, since a woman opens one file.
- **File name:** `empowerfi-<negocio>-<aaaa-mm>.csv`.

**Tests**
- vitest: the formatter, covering accents, `;` inside a description, negative amounts and voided lines.
- pgTAP: refused for a month that does not count, refused for another woman's business, and the rows equal `journal_dre` for the month.

**Test script (dev):** a test account records a full month (seeded), downloads it, and opens it in Excel and Google Sheets. A month one week short shows the reason instead of the button.

---

## 3 · More than one business

**Today:** one person is one `entrepreneurs` row (`profile_id` is unique). Lines (`journal_entries`), days (`journal_days`), months (`checkins`, `month_snapshots`), open days, the salary and the campaign all hang off it.

**Shape.** A new `public.businesses` table holds `id`, `entrepreneur_id`, `name`, `sector_slug`, `open_days`, `created_at` and `archived_at`. Every existing woman gets one business, backfilled from `entrepreneurs.business_sector`. `journal_entries` and `journal_days` gain `business_id` (backfilled, then `not null`). The key of `journal_days` becomes `(business_id, day)`.

**What belongs to the business, and what to her.** This is the decision that sizes the work:

| Per business | Per woman |
|---|---|
| sales and expenses, categories, payment methods | her identity, consent, sign-in |
| open days and days off | reminders (one notification, not one per business) |
| the month's report, the `.csv`, the month status | campaigns and rewards (**D3**) |
| sector (drives the match lists in 1) | her monthly salary (**D4**) |

- **D3 · Campaign days.** Is a day kept when *any* of her businesses recorded it, or must *each* record it? **Recommended: any.** The campaign rewards the woman's habit, and asking for two diaries a day doubles the effort of the women with the most on their plate.
- **D4 · Salary.** Is it one salary for the woman, split across businesses, or one per business? **Recommended: one per business.** "What was left" per business is only honest if each carries the pay it costs her; she can leave it empty on the smaller one.
- **D5 · Credit readiness.** The credit engine reads one entrepreneur's months. Should a lender see each business apart or consolidated? **Recommended for now: the first business feeds readiness, and the others are diary-only.** Revisit when a real loan needs it.

**UI**
- A business switcher at the top of Today, History and Reports. It shows only when she has more than one business, so the single-business women see no change.
- *Adicionar outro negócio* lives in Reminders, which becomes *Ajustes*.
- An archived business keeps its history and reports and is never deleted. Deleting the account still deletes everything.

**Migration risk.** This touches the functions every screen calls (`diary_record`, `diary_history`, `diary_month`, `journal_dre`, `journal_month_status`, the campaign's `campaign_on_track`, `reward_*`). Each gains an optional `p_business_id`; when it is omitted, the function uses her first business. Old clients keep working through the release.

**Tests**
- pgTAP: the backfill gives every woman exactly one business; lines never cross businesses; a campaign day counts per D3; RLS refuses another woman's business.
- vitest: the switcher, and a single business showing no switcher.

**In production since 10 Dec (PRs #216 and #217, migrations 20270128 and 20270129). As built (9 Dec).**
- The table is `public.diary_businesses`, not `businesses`: that name is the mobile app's marketplace listings, in the same database.
- `journal_days` stays her day, derived from the new `diary_business_days`, so every reader of her day (campaign, rewards, streak, reminders, impact, credit) is unchanged and D3 holds by construction.
- Each business has its own profile (name, sector, city/state, time running, CNPJ), open days and pay goal (founder, 9 Dec: "os negócios precisam ter perfis separados"). The first one's profile is mirrored onto `entrepreneurs`, where credit, impact and the app read it.
- The engagement is hers: `entrepreneurs.open_days` is the union of her active businesses' open days, so the campaign asks for a record on a day any of them opens, and a day none opens counts as closed.
- She can add businesses at sign-up (name and sector; the rest under Perfil) or later under Perfil > Meus negócios. Each business's settings live only under Perfil > Meus negócios (founder, 10 Dec: a cleaner Today).
- Up to 5 active businesses. The first one cannot be archived.
- The WhatsApp channel writes to and lists the first business.
- Week dots and Challenges read the new `diary_her_days`.
- The console counts them (20270129): each campaign's participant list shows how many active businesses each woman keeps, and the campaign's total. The sponsor view (`impact_live`) does not count businesses: what a sponsor sees is a separate decision.

**Test script (dev):** an existing account sees no change. Sign up a new account with two businesses. On an existing one, add a second business, give it other open days under Perfil > Meus negócios, record a sale in each, and check that each business's report and `.csv` hold only its own sales. The campaign view still counts the day.

---

## 2 · A bank statement pre-fills the diary

**In production since 14 Dec (PR #218, migrations 20270130, 20270131, 20270202, function `statement-pdf`):**
- OFX and CSV read in the browser (`src/app/diary/statement.ts`); the CSV reader finds columns by name rather than one adapter per bank, and names Nubank (account and card bill), Inter and Mercado Pago by their header. Real files from each bank are still wanted to confirm it.
- PDF through `statement-pdf` (D6): only with the AI on, after she agrees for that file; nothing is stored. Most banks export only PDF, so it stays, but the PDF never leaves her phone (founder, 14 Dec): its text is taken out there (`pdfText.ts`, pdf.js loaded on demand), only the lines with a date or an amount are kept, and her name, CPF/CNPJ, agency and account, e-mail, phone, CEP and long numbers are hidden (`maskStatement`) before the text is sent; the function hides the recognisable patterns again. She can see exactly what will be sent. A scanned PDF has no text and is refused.
- `statement_imports`, `from_statement`, `business_record` with an import id (20270130). A statement fills any day of its period up to 400 days back, before her diary too (founder, 14 Dec, option B; 20270202): those days show in her history, reports and spreadsheet, but a statement day before her diary began (`private.diary_start`) counts for no reward, not for credit's sixty days, and not in the sponsor's or the console's figures. No description is stored at all.
- D7 via `private.day_kept_for_a_reward` in every reward and payout path; the month's .csv gains *Origem* (20270131). The sponsor view does NOT split statement days from days written on the day (founder, 14 Dec: what matters is the days recorded, not how they came in); the split was built and reverted, and never reached production.

**What she does.** *Importar extrato* on Today: she chooses the file and the business. The diary lists each movement as a suggestion (date, amount, description). For each one she confirms:
- business or personal,
- sale or expense (pre-set from the sign of the amount),
- the category (pre-set when the description makes it obvious: *maquininha*, *iFood*, *aluguel*…).

Personal movements are discarded, never stored. Only what she confirms becomes a line.

**Formats, in order of value:**

1. **OFX.** Most Brazilian banks export it, and it is one standard. Parsed **in the browser**, so the full statement never reaches our servers.
2. **CSV,** one adapter per bank (Nubank, Inter, Itaú, Banco do Brasil, Caixa, Bradesco, Mercado Pago, PagBank). Also parsed in the browser.
3. **PDF,** what most women actually download, and the hardest. Reading it needs the AI on the server. **D6:** offer PDF reading with AI under the same opt-in as the weekly tip, which never sends her name, e-mail or city. The PDF is not kept after reading.

**Days count backwards: the rule this changes.** Today a day can be written only today or tomorrow (`a_day_is_written_on_the_day`, 20261112). The brief asks that each past day she confirms from a statement counts as a recorded day. That is a deliberate change to what a "kept day" means, and campaigns pay a reward for keeping 30 of them. A statement uploaded on day 28 could keep 28 days at once.

- **D7 · Statement days in a paid campaign.** **Recommended:** they count, as the brief asks, with three guards:
  - only days inside the campaign period, and never before she joined it;
  - each day records its origin (`journal_days.source = 'statement'`);
  - the sponsor view shows *days written on the day* and *days confirmed from a statement* apart.

  That way the sponsor sees what it is paying for and nothing is hidden. The alternative, counting them in reports but not for rewards, is safer for the sponsor but goes against the brief.
- **Duplicates.** A movement matching a line she already wrote (same day, same amount, same direction) is shown as *já anotado* and skipped by default.
- **Pix descriptions carry other people's names.** The description is shown to her while she confirms. Only the category and amount are stored, plus a description she may edit. Third parties' names are not kept (LGPD minimisation).

**Shape**
- `statement_imports` holds `id`, `business_id`, `format`, `bank`, `period_from`, `period_to`, `lines_suggested`, `lines_confirmed` and `created_at`, with no file content.
- Confirmed lines go through the same `diary_record` path with `source = 'statement'` and the movement's own date.
- A new `diary_record_backdated` accepts a past date **only** with an import id.

**Later, not now:** Open Finance (Pluggy/Belvo) reads the account directly with consent. It is the real end state, but it brings a contract, a cost per connection and a regulated consent flow. Uploading proves whether women want this first.

**Tests**
- vitest: OFX and each CSV adapter against real anonymised sample files (collect 2–3 per bank from the team's own accounts), the dedupe and the category guesses.
- pgTAP: a backdated line without an import is refused; a statement day counts per D7 and is labelled; another woman's import is refused.

**Test script (dev):** upload a real OFX and a CSV (with test data only: dev is not for real statements). Confirm 10 movements across 5 past days, mark 3 as personal, and check that those 3 appear nowhere. The 5 days show as kept, and the campaign view separates them.

---

## 1 · Business matching

**In production since 15 Dec 2026 (PR #222, migration 20270205; console PR #49).** Founder's answers: D8, the 31 options seeded in the migration; D9, only a business that joined sees the others; contact by a WhatsApp link to her own number (the EmpowerFI WhatsApp channel is discontinued, this is only a link); at most **5** contacts a day per woman. Two changes from the sketch below: the sector stays a label and its category slug is looked up on read (no `sector_slug` column), and a hide works both ways. The console's queue is a separate *Conexões reports* section on the Moderation page; keeping a report takes the business out of Conexões and removes its number, reversibly.

**What she does.** In a new **Conexões** tab she picks, from a list, **what she offers** and **what she is looking for**. The diary then shows women whose offer meets her search, and the other way round. Each match shows the business name, the city and what fits, and never her full name or address. A *Conversar no WhatsApp* button appears **only if the other woman allowed it**.

**The lists.** One catalogue, `match_options`, holds `slug`, `label_pt`, `label_en`, `kind` (offer/interest/both) and `sectors[]`. Each woman sees the options for her business's sector first, then the general ones. Examples:
- fornecedor de matéria-prima ou embalagem
- revenda e consignação
- parceria de divulgação
- entrega
- foto de produto
- costura sob encomenda
- espaço compartilhado
- contabilidade/MEI

**D8:** the founder writes or approves the first list (about 30 options) and the sector mapping.
- **Sector as a slug.** Today signup stores the sector *label*, as free text when not listed. Store the `diary_categories` slug in `businesses.sector_slug`. Free text maps to "general".

**The match.**
- **Ranking:** mutual (she offers what the other wants and the other way round) first, then one-way. Within each, the same city, then the same state, then the rest of Brazil.
- **Computed by a database function on read.** At this size, no batch job.
- **Cooling the list.** At most 20 matches shown, and a woman she hid never returns.

**Contact by consent.**
- `match_profiles` holds `business_id`, `visible`, `whatsapp_ok` and `whatsapp_e164`, with the number confirmed at opt-in. The app's `users.phone` pre-fills it, and she can change it.
- **Defaults:** `visible` is on once she fills the lists, and WhatsApp is **off** until she turns it on.
- The `wa.me/<number>?text=…` link is built **on the server** and returned only for a match whose owner allowed it. The number never travels for women who did not.
- A pre-filled message: *Oi! Vi seu negócio no EmpowerFI Conexões…*

**Safety: a directory of women's phone numbers is a target.**
- Rate limit: at most N contacts revealed per day.
- *Denunciar* and *Ocultar* on every card. Reports go to the admin console's moderation queue in `empowerfi-dashboard`, which already has reinstate/ban.
- Turning WhatsApp off removes the number at once.
- **D9:** visible only to women who also joined Conexões (recommended), or to every diary user.

**Tests**
- pgTAP:
  - a match never returns a number when `whatsapp_ok` is false;
  - a hidden woman never returns;
  - the rate limit holds;
  - RLS refuses reading another woman's lists.
- vitest: the ranking, and the cards without a contact button.

**Test script (dev):** three test accounts in two cities fill complementary lists. Each sees the expected matches in the right order. WhatsApp appears only for the one that allowed it, and reporting one sends it to the console.

---

## What touches the admin console (`empowerfi-dashboard`)

- **2:** nothing. The sponsor view does not split statement days from days written on the day (founder, 14 Dec): what counts is the days kept.
- **5:** the passport page's share list says credit offers are paused (`share_candidates.credit_paused`); the sponsor view's 60+ days hint reads *Engagement attestation issued*.
- **1:** reported Conexões profiles join the moderation queue. A ban also hides her from Conexões.
- **3 (done):** each campaign's participant list counts the businesses each woman keeps. The analytics page reads the mobile app, not the diary, so it is unchanged.

---

## Decisions for the founder

| | Decision | Recommendation | Blocks |
|---|---|---|---|
| D1 | What "registered the month" means for the `.csv` | `journal_month_status` (no week missing more than one day) | 4 |
| D2 | Summary in the same file or a second | same file, rows at the end | 4 |
| D3 | A campaign day with several businesses | kept if *any* business recorded it | 3 |
| D4 | Salary per woman or per business | per business | 3 |
| D5 | Credit readiness with several businesses | the first business; the others diary-only | 3 |
| D6 | PDF statements through the AI | yes, under the AI opt-in; PDF not kept | 2 |
| D7 | Statement days in a paid campaign | count, inside the period, labelled and shown apart to the sponsor | 2 |
| D8 | The first list of offers and interests | **decided:** the 31 in 20270205 | 1 |
| D9 | Who sees Conexões profiles | **decided:** only women who joined Conexões | 1 |
