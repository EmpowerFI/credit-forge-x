# EmpowerFI

**An intelligence layer for underserved real-world economies: everyday business activity turned into verifiable intelligence, with every step proven on Solana.**

> Prototype of a future regulated P2P productive-credit architecture. Hackathon investments, returns, FX and Pix settlement are simulated; blockchain transactions use test assets on Devnet.

Capital is becoming programmable and small businesses remain invisible to it. In Brazil, **2.6% of women-owned micro and small enterprises reach a formal loan against 4.6% of men-owned ones**, across roughly **ten million** women-led businesses and an estimated **US$15.8 billion** financing gap (IFC and Sicredi 2025; MEMP 2026 — [sources, with their caveats](https://www.empowerfi.io/sources)). Not for want of economic activity: she has sales, clients and cash flow, and all of it is informal, while capital asks for history, revenue and collateral.

So the missing piece is not another lender. It is the data a lender, a sponsor or a protocol would need before any of them can act, and for these businesses that data does not exist anywhere to be fetched. **EmpowerFI collects it at the source and makes it verifiable** — normalised, aggregated into privacy-preserving indicators, and committed to Solana so a stranger can check it without asking us. Today that layer is two products: **the EmpowerFI diary**, a free financial tool for her, and **EmpowerFI Missions**, 30-day engagement campaigns that organizations sponsor (*Impact Marketing*, the one sponsorship product). Programmable financial reputation — verification for institutions, product matching, regulated lending — is the long-term extension, and waits on regulatory structure.

This repository demonstrates the layer by running the whole credit loop on it, end to end. Sponsors of ESG, impact and entrepreneurship programs pay for cohorts and struggle to prove what changed in the businesses they reached. Small loans fail on unit economics: preparing, originating and serving a R$3,000 loan costs nearly as much as a large one, so lenders don't make them. EmpowerFI takes on the part lenders can't afford. Communities prepare their members, members report their months, and a readiness engine tells each of them what is missing, in words she can act on. When a participant who is ready *chooses* to ask for capital, EmpowerFI qualifies the request and a Capital Allocation Engine chooses which pool of P2P capital funds it: Brazilian investors in reais, or international investors in USDC on Solana. She receives and repays in reais, by Pix, either way. EmpowerFI's P2P desk formalises and services the loan. Every fact along the way is recorded in a database and committed to Solana: auditable by anyone, with no personal data on chain. The same longitudinal evidence goes back to the sponsor as Impact Intelligence: what the program did, down to repayment and productive outcomes.

Being ready and not asking is a complete outcome. Nothing in the product pushes anyone into debt.

This repository holds the public site, the diary, Missions and the Colosseum hackathon build of the credit platform (the *showroom*, on simulated data).

## What runs today

| | Where | What |
|---|---|---|
| **The EmpowerFI diary** | [www.empowerfi.io/app/diario](https://www.empowerfi.io/app/diario), installable as an app (PWA) | Her daily record, for one business or several: sales and expenses by voice or by typing, or pre-filled from her bank statement (OFX, CSV or PDF); the month's profit after her monthly salary, her week, the month's report and its spreadsheet (`.csv`); reminders on the days her business opens; **Desafios**, her campaigns and their sponsors; **Conexões**, where women find businesses that offer what they look for and talk on WhatsApp when the other allowed it; and an engagement attestation at 60 and 90 days (not a credit analysis: credit offers are paused). Sign-in by a code sent to her e-mail. Real data, on the app's production database. [docs/DIARY.md](docs/DIARY.md) |
| **EmpowerFI Missions** | [www.empowerfi.io/app/missions](https://www.empowerfi.io/app/missions), the platform's main page, open without a sign-in | A sponsor funds a 30-day campaign from its own wallet into a vault on Solana devnet; one or more sponsors per campaign, each in its own vault. Entrepreneurs who record every day their business opens within those 30 days are paid on chain, once by each vault. [docs/MISSIONS.md](docs/MISSIONS.md) |
| **EmpowerFI on Seeker** (hackathon build, 27–28 Nov 2026) | an Android app for the Solana dApp Store, around [empowerfi-seeker-dev.vercel.app/app/seeker](https://empowerfi-seeker-dev.vercel.app/app/seeker); on the **dev** database, devnet only | The diary on her phone: she records sales and expenses by voice with ElevenLabs, connects the wallet on her phone, and keeps her Missions reward as a reserve or withdraws it. [Below](#empowerfi-on-seeker-hackathon-build-2728-nov-2026) |
| **Campaign management** | the `empowerfi-dashboard` repository (EmpowerFI staff only) | Campaigns and sponsors, logos and links, reviewing and publishing a Missions campaign, and marking each campaign **real** or **devnet** (only real campaigns show in the diary's sponsor list); the sponsor view of each campaign; and moderation, including the diary's **Conexões reports**. |

## EmpowerFI on Seeker (hackathon build, 27–28 Nov 2026)

The diary is already live on the web, so this build is limited to what the hackathon window added. **Everything in this section was written on 27 and 28 November 2026**: PRs #190 to #198. It is a **Seeker-only MVP**: it runs on the app's dev database and on devnet, with test tokens.

**The web diary the women use today did not change.** A build check, the Vite plugin [`scripts/seeker-guard.ts`](scripts/seeker-guard.ts), walks the diary's module graph. If it reaches anything under `src/app/seeker/`, the build fails.

### What she can do on it

1. **Say what she sold or spent.** She talks, and ElevenLabs Scribe (`scribe_v2`) transcribes in Portuguese or English, following the app's language.
   - The shared reader ([`_shared/spoken.ts`](platform/supabase/functions/_shared/spoken.ts)) proposes the lines. Code then checks every amount against her own words.
   - What a voice note gets wrong is left to her hands, not guessed:
     - an expense's category;
     - à vista or in instalments, with how many and the first due date.
   - When nothing is understood, the form opens for her to type the entry.
   - She checks the draft on screen and confirms with a tap: nothing reaches her journal before that.
2. **Connect the wallet on her phone.** She uses Mobile Wallet Adapter (`@solana-mobile/wallet-standard-mobile`). She signs a Sign In With Solana message: no transaction, no fee, valid five minutes, nonce used once. The server checks the Ed25519 signature before her rewards may go there ([`seeker-wallet`](platform/supabase/functions/seeker-wallet/index.ts)).
3. **Keep her reward, or withdraw it.** A Missions reward is paid on devnet into her reward wallet: an address of the rewards program, with no private key anywhere. Then she chooses:
   - **Keep:** it stays there as her reserve.
   - **Send:** this and every later reward go to her phone's wallet by themselves.
   - She can change her mind at any time. The statement links every movement to the Solana explorer.
   - The reserve **earns nothing**. The app shows what a remunerated reserve would give her, with EmpowerFI taking 10% of a positive yield only and never of what she keeps, and says it is a simulation ([migration](platform/supabase/migrations/20270117000000_her_reward_kept_or_sent.sql)). A real yield, Pix and any custody wait for legal and partner checks.

### How it is built

| | |
|---|---|
| [`src/app/seeker/`](src/app/seeker/) | The route `/app/seeker`, lazy-loaded. It is closed on every deployment except the Seeker one (`VITE_SEEKER=1`). |
| [`apps/seeker-shell/`](apps/seeker-shell/) | The Android shell from `npx solana-mobile webshell`: a WebView, so MWA works. It grants the microphone to the app's own origin only. The keystore is not in the repository. |
| [`diary-speak-seeker`](platform/supabase/functions/diary-speak-seeker/index.ts) | A new function, a copy of the diary's `diary-speak` that uses ElevenLabs Scribe to hear her. The ElevenLabs key stays on the server. |
| [`seeker-wallet`](platform/supabase/functions/seeker-wallet/index.ts) | A new function: the sign-in challenge and the signature check. |
| Migrations `20270116…`, `20270117…` | Additive only: new tables and functions. `reward-payout` gained one additive call, which does nothing for a woman who never used the Seeker app. |

The rewards themselves are the existing Missions program on devnet ([docs/MISSIONS.md](docs/MISSIONS.md)): a sponsor's vault pays every woman who recorded each day her business opened in the 30 days.

### Trying it, and its limits

- **Tested on an Android phone**, not on a Seeker, with Solflare as the wallet. MWA is the same standard on Seeker, but Seed Vault itself was not tested.
- **The voice is allow-listed** to the founder and testers. Real entrepreneurs do not use it yet: the plan and its retention terms come first. A judge who signs up sees the rest of the app, but the voice answers `voice_not_allowed`. The demo video shows the voice.
- **Limits:** 2 MB of audio per note and 20 drafts a day per person.
- **Before the first recording** the app says, in plain words, that her audio goes to ElevenLabs, outside Brazil, and asks once.
- **Not in this build:** a spoken read-back of the draft (ElevenLabs text to speech), a dApp Store listing, which the hackathon does not require, and push reminders inside the shell.

The full plan and its decisions are in [PLAN_SEEKER.md](PLAN_SEEKER.md).

## Try the credit platform (showroom)

The showroom is at **[www.empowerfi.io/app/login](https://www.empowerfi.io/app/login)** (or `http://localhost:8080/app/login` locally); `/app` itself opens Missions for anyone not signed in. It reads in English or Portuguese: the Portuguese pages open it in Portuguese, and the EN | PT switch changes it. Sign in with one of the demo accounts: the login page lists them and enters each with one click. They share the password **`EmpowerFI-demo-2026`** (public on purpose; every demo record is simulated), which the page carries for you — the scripts in `scripts/platform` need it, people do not.

The app tells one loop in two stories: **1 Impact Intelligence** and **2 Investor Console**. The **Credit & Capital Engine** is not a third. It runs inside the database when an opportunity opens for funding, so the page that shows its work is reached from the money it decided — a position, an opportunity, or a sponsor drilling into a code — rather than from a menu, because an explanation offered before the thing it explains is a rehearsal of a decision already taken. The **P2P desk** is not a third either, and for the same reason: its six screens are the back office of a decision already taken, so they are reached from the stage of the Capital Journey that says *the desk pays her* rather than from a menu. Community operations, the entrepreneur's own journey, admin and the audit console sit under **Operations**. A demo account moves between them in one click, as the right demo persona. **View platform as** picks one of four views (program sponsor, investor or impact fund, community operator, entrepreneur) and says what each is for, without widening anyone's permissions. It lists no tools: every dashboard carries its own in its sidebar, and offering the same doors twice made the landing read as a second menu.

| Account | Role | What to look at |
|---|---|---|
| `sponsor@demo.empowerfi.io` | Program sponsor | *Impact Intelligence*: a sponsored cohort, run by four communities, from funding deployed to outcomes; the funnel from sponsored to performing; segments with small groups hidden; the reach its sponsorship bought; evidence on Solana; drill into an opportunity and run the engine; an auditable report. |
| `maria@demo.empowerfi.io` | Entrepreneur | *My business*: readiness, what is missing, the monthly check-in, and who sponsors the programme she is in. Her September check-in makes her ready; then she may ask, or not. |
| `leader@demo.empowerfi.io` | Community leader | Grajaú: the funnel from members to funded P2P opportunities, qualified capital demand, funding gap, cost to serve. Jaqueline Pereira is ready and hasn't asked, and nothing moves her. |
| `partner@demo.empowerfi.io` | EmpowerFI P2P desk | Funded opportunities to formalise at the allocation engine's rate, loans to disburse and service. |
| `investor@demo.empowerfi.io` | Capital provider (impact fund) | *Investor Console*: the fund's mandate, opportunities that fit it with affordability and proof status, domestic and global liquidity, and three ways to commit — test USDC from a Solana wallet, shielded ZEC on Zcash testnet with the crossing priced live both ways, or a simulated BRL allocation — then positions with what is outstanding. |
| `auditor@demo.empowerfi.io` | Auditor | Any record → *Verify*: the browser recomputes the proof and reads it from devnet. |
| `admin@demo.empowerfi.io` | EmpowerFI admin | Review queue: verify communities, clear opportunities held for manual review. |

### Check a proof yourself

Click **Verify** beside any proven event: a drawer shows the proof (event, model version, commitment, devnet transaction) and checks it on Solana. With access to the record, or at `/app/audit/<kind>/<id>`, Your browser rebuilds the record's commitment, `SHA-256(domain ‖ 0x00 ‖ canonical JSON)`, and reads the account straight from Solana devnet. It then checks that the two match, that the program owns the account, and that its address is the one derived independently. For assessments it re-runs the engine on the stored inputs, and for outcomes it redoes the arithmetic. Change the record in the database and the verdict turns to MISMATCH. A background job re-checks every proof daily as well.

Program: [`4rqhxEwPiTd5CATztMfNmFfLaSntcmZPuzHKgmbESfRR`](https://explorer.solana.com/address/4rqhxEwPiTd5CATztMfNmFfLaSntcmZPuzHKgmbESfRR?cluster=devnet) (devnet).

## What is built

- **Operating economics** (`operating_economics()`, `/app/capital/economics`): what it costs to operate productive credit, and what may not be sacrificed to make it cheaper. Cost to serve beside eligibility discipline, time to decision beside affordability checks, scalability beside follow-up, capital access beside portfolio quality — each measured from the platform's own rows at a stated rate card rather than estimated. The pilot puts field numbers on the same four pairs.
- **Impact Intelligence** for program sponsors (`impact_intelligence()`): funding deployed, reach, reporting, readiness, capital requested and mobilised, repayment and productive outcomes over the communities that run a program. Aggregates only, groups under five hidden, outcomes only with the impact consent, the evidence behind every figure on Solana, and a report to download or print.
- **A sponsored cohort.** A company pays for a cohort and gets two things: the measured impact above, and its name in front of the women it funds — once, on a card in her journey, below her next step and never above it, with nothing to click. The sponsor's side reports what that name reached — entrepreneurs, communities, months, placements — as arithmetic on the program's own configuration, with nothing tracked about her to produce it. There is no third thing: **brand lift is not measured, because measuring it means surveying her**, and a woman part-way through a credit assessment does not experience an optional question as optional. The sponsor is told so on its own screen. A sponsor is owed its name in front of the cohort it funds; it is not owed the cohort's attention or the cohort's opinion. This product measures impact, not marketing.
- **Investor mandates:** an impact fund sets target population, geography, purpose, sector, ticket, risk appetite and route; every opportunity is matched against it from what investors already see.
- **The funnel, end to end:** community → verification → enrollment → education → monthly check-ins → readiness → request → eligibility → qualified opportunity → P2P funding → formalisation → disbursement → instalments → productive outcome. Each step is a checked database function, and each fact is anchored on Solana in order.
- **Two engines**, readiness and eligibility. They are pure, versioned and integer-only, pinned by hand-reasoned scenario vectors, and run the same way on the server and in the auditor's browser.
- **The Anchor program** `empowerfi_audit`: 13 account types and 17 instructions, with 28 LiteSVM tests. The rules live on chain too: eligibility needs the same borrower's CreditReady attestation, loans follow a state machine, and payments and outcomes are only possible after disbursement. Those refusals are why this is a program and not an attestation on the [Solana Attestation Service](https://solana.com/news/solana-attestation-service), which validates a schema's layout but never reads another attestation — [the comparison, in full](docs/ARCHITECTURE.md#why-not-the-solana-attestation-service).
- **An anchoring pipeline** that uses the database as its queue, plus a reconciliation job that re-checks every proof against the chain and against the record as it stands.
- **Dashboards by role** with row-level security. The P2P desk sees pseudonyms and rounded indicators; investors see a decision snapshot, never identity; community leaders see capital totals, never investors.
- **Cost to serve**, counted from a community's first day at a pilot rate card, per participant, per ready participant, per opportunity, per loan and per R$ lent. The card has a version and a source, assumed or observed, and each cost keeps the card that priced it; a second reader models what a larger ticket would do, over the card rather than over the facts.
- **Productive outcomes:** what changed in a business after its loan, from the months it reported. EVC = extra profit − interest paid; EVM = EVC ÷ capital. These are observed, not caused, and labelled that way.
- **Investing, for real on devnet.** A global investor signs in with a Solana wallet and sends test USDC to the program's vault; the allocation is proven on chain. Shielded ZEC on Zcash testnet is a second way to pay, read by a viewing-key watcher and credited to the vault. A domestic investor makes a simulated allocation in reais.
- **The vault sees a batch, not a person.** A shielded payment is unreadable on Zcash, and then the operator credited the vault with that investor's exact amount a minute later: the envelope was sealed and its shadow gave away the contents, because a distinctive amount identifies someone even with no name attached. Credits are now carried in **one transfer per batch, rounded down to whole units**, with the remainder waiting for the next one — so the number on Solana is the sum of nobody. Rounding down is the direction that matters: the operator never moves money it has not received, and the shortfall it creates can never exceed one unit, because the remainder is carried forward. Rounding up would commit money that has not arrived and, applied per batch, accumulate without bound. The three rules of that arithmetic are database constraints rather than care in code, so a batch that breaks one cannot be written at all. Between batches the vault holds less than the book, by less than one unit, and `zcash_batch_queue` publishes that float openly — a privacy mechanism that hides its own float is bookkeeping with the lights off. Each batch reports how many positions **and** how many investors it carried, because the first blends the amounts and only the second blends the totals; a batch of one is told on screen that it hides nothing, since overstating an anonymity set is the first thing a reader who knows privacy checks.
- **Privacy without a Zcash wallet.** An investor who pays with her Solana wallet can ask to be repaid in shielded ZEC. The deposit stays public — a devnet transfer is public by construction, and no later choice undoes it — but each instalment's share and any refund then leave EmpowerFI's shielded treasury instead of the vault, so no public ledger shows the size of her position or how it performs. It hides her returns from the public, not from EmpowerFI, and the screen says so instead of saying "private".
- **The Zcash leg is a priced route, not a wallet we accept.** Both ways across are quoted live by [NEAR Intents' 1Click API](https://docs.near-intents.org/) — what a solver network will pay, the floor it commits to, and how long it takes — so the shielded leg has the two things a leg of a capital route needs: a price someone stands behind, and a clock. Three facts measured against that API on 30 September 2026 shaped the screens rather than being worked around. It has **no testnet** ("use small amounts for test swaps"), so the quote is mainnet and live while the movement beside it is ours on Zcash testnet and Solana devnet, and every panel says which is which; nothing is executed here, because every call is a dry quote, which returns no deposit address and needs no API key — a judge with no account sees the same prices we do. A **shielded recipient is refused**, only transparent `t1…` is accepted, so a swap lands ZEC in the open and the shielding is EmpowerFI's step rather than the market's. And **Solana is the one origin that market does not route into ZEC**: Ethereum, Base and Arbitrum USDC quote, Solana answers *"Quoting for this pair is not available"* unless the funds already sit inside NEAR Intents — so the way in is from those three chains, and the page says so instead of implying a round trip that does not exist. Which chains ZEC crosses *out* to is weather rather than fact: on one day ZEC → USDC on Solana quoted all morning and answered `NO_QUOTE` by evening while Base still priced, so the panel asks the destinations in order and names whichever answered.
- **Settlement.** The vault releases global capital to the off-ramp when the desk disburses, and pays investors their share of each instalment, as real devnet transfers. The conversion to reais is simulated, priced at the live market rate — USDC/BRL from Mercado Bitcoin every ten minutes, with the Banco Central's PTAX beside it as the reference — and with a live MoneyGram Ramps sandbox quote next to it, which in Brazil is cash pickup from $2 to $500, not Pix. Pix both ways is a labelled mock. When the rate feed stops, prices fall back to a stated assumption and the screen says so. A declined opportunity refunds its investors from the vault.
- **Consent by use.** She chooses what her data may be used for: assessment, the P2P desk, investors, impact totals. Every screen and function checks it, and each consent record is proven on Solana.
- **Shared audit reports.** An auditor freezes the console's view into a public page that anyone can open and re-check against Solana from their own browser.
- **A Capital Allocation Engine** with two routes only: Domestic P2P (a simulated BRL pool, Pix) and Global P2P (test USDC on Solana, a simulated regulated off-ramp, Pix). Feasibility first — liquidity, risk appetite, ticket, mandate — then her all-in cost; deterministic reason codes, the pool persisted on each opportunity, and the same engine re-run in the browser. Global capital earns its place by the availability, mandate or economics it adds, not by being on a blockchain.

Read more: [docs/DIARY.md](docs/DIARY.md) · [docs/MISSIONS.md](docs/MISSIONS.md) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/PRIVACY.md](docs/PRIVACY.md) · [docs/DEMO.md](docs/DEMO.md) (two numbered stories, the second in twenty steps) · [docs/I18N.md](docs/I18N.md) (English and Portuguese) · [platform/README.md](platform/README.md) (operations).

The work plan that sequences all of it is [PLAN.md](docs/PLAN.md). Behind it, four studies on what changes for real use: [STUDY-WHATSAPP.md](docs/STUDY-WHATSAPP.md) (WhatsApp as the entry interface), [STUDY-SPLIT.md](docs/STUDY-SPLIT.md) (what stays public when real data arrives), [STUDY-CONTRACTS.md](docs/STUDY-CONTRACTS.md) (the proof layer reviewed, and how much of it needs to be on a chain) and [STUDY-ACCESS.md](docs/STUDY-ACCESS.md) (entry without a login, the community partner whose terms differ, and the API an aggregate rule does not survive).

## What it earns, and from whom

One product, one ecosystem, one vision: three different relationships, and only the first is recurring revenue. None of it is contracted yet, and the README says so because the product's own screens do.

| | Horizon | What it is | Status |
|---|---|---|---|
| **Impact Marketing** | short term · recurring revenue | organizations sponsor 30-day financial engagement campaigns for at least 100 entrepreneurs, priced per entrepreneur; 50% to EmpowerFI and 50% to the entrepreneurs' rewards, unlocked by recording every day her business opens within the 30 days; unclaimed rewards go to EmpowerFI under the campaign terms | demonstrated on devnet |
| **Strategic partnerships** | ecosystem development | fintechs, payment providers, neobanks and Web3 protocols bringing relevant products to the entrepreneurs (product activations live here, not as a second sponsorship product) | complementary; not counted as recurring revenue |
| **Programmable financial reputation** | long term · infrastructure | verification services for institutions, financial intelligence, reputation infrastructure — what the credit platform in this repository demonstrates | in development and planned |

**No personal data is sold.** Aggregates go out through controlled APIs with groups under five suppressed, and anything specific to one business requires her consent, which is itself a record proven on Solana.

The long-term layer is the one the showroom demonstrates in full: *Impact Intelligence* is a working dashboard over real engine output, not a mock of a future product.

## Traction

- **The diary is live on the web** (since November 2026), replacing the store apps and the WhatsApp check-in that came before it ([docs/STUDY-WHATSAPP.md](docs/STUDY-WHATSAPP.md) is kept as history).
- **Campaign vaults on Solana**, built and tested, demonstrated on devnet with test tokens.
- **Built and refined with Sebrae** (Ginga Prototipa and PIER), and an *empresa-filha* of Unicamp, registered in Unicamp Ventures.
- **Zero PII on chain, measured rather than asserted.** Last run on 22 Sep 2026: 10,486 accounts across all thirteen types and 21 position mints, searched against 341 names, e-mails and places and 1,067 amounts from the database — no findings. `npx tsx scripts/platform/scan-chain-pii.mts` runs it again.
- **Next:** the first real Impact Marketing campaign.

## Who built it

| | | |
|---|---|---|
| **Daniele Santos** | Founder & CEO | Computer engineer, 20+ years |
| **Roberta Stock** | Advisor | Community and financial education |
| **Fernando Blanco** | Advisor | Banking and credit |
| **Daniel Branco** | Business partner | Payments infrastructure |

EmpowerFI is a Unicamp *empresa-filha*.

## Run it locally

Requires Node.js 20+.

```bash
npm install
npm run dev          # http://localhost:8080 — the site, and the platform at /app
```

The platform reads `VITE_PLATFORM_SUPABASE_URL` and `VITE_PLATFORM_SUPABASE_PUBLISHABLE_KEY` (the hackathon Supabase project; a publishable key is safe in a bundle), and optionally `VITE_SOLANA_RPC_URL` (defaults to public devnet). The public site's contact form uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` of the website project.

The backend (migrations, tests, Edge Functions, secrets, demo data) is documented in [platform/README.md](platform/README.md). The program builds with Anchor 1.0:

```bash
anchor build && cargo test -p empowerfi-audit      # LiteSVM tests
npm run audit-client:generate                       # after changing the program: IDL → TypeScript client
```

## Tests

| Command | What |
|---|---|
| `npm test` | Vitest: engines and their vectors, the Capital Allocation Engine's and the settlement route comparator's vectors, commitments and golden vectors, the on-chain privacy review of the IDL, settlement and ramp helpers, the cross-chain crossing's quote vectors, languages |
| `npx supabase test db --workdir platform` | pgTAP: every role's access, the thesis, the anchoring and reconciliation queues, cost to serve, capital, outcomes, catalog-wide RBAC rules (add `--linked` to run against the remote, rolled back) |
| `cargo test -p empowerfi-audit` | the program's rules in LiteSVM |
| `deno test --allow-read platform/supabase/functions/_shared/` | the vendored engines and commitments, in the runtime that uses them |
| `npm run test:deno-check` | every Edge Function type-checks in Deno — the tests above cover `_shared/` only, and the functions are where a new anchor kind is easiest to half-add |
| `UX_BASE=http://localhost:5173 npm run test:ux-paths` | in a browser, as each of the five demo personas: entering from a deep link, every tool its view lists, and every `/app` link it is shown — nothing refuses them, bounces them, or scrolls to an anchor that is not there. Needs `npm run dev` and a seeded database |
| `npx tsx scripts/verify-<name>.mts` | one screen each, in a browser, in both languages: what it says, whether every fold opens from the keyboard, whether anything overflows at 1440 / 1280 / 1024 / 768 / 390, and whether the console stayed quiet. Each reports `ok` or `MISS` per claim. `verify-crossing` asks NEAR Intents for all four directions before it reads a screen, because that claim is a fact about their network rather than about this code |
| `npx tsx scripts/platform/scan-chain-pii.mts` | every account on devnet: reviewed types only, none of the database's personal data |

CI runs the first, the Deno gate and the program's LiteSVM tests on every push and pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)). The pgTAP suite and the browser checks are not in it: they need a database and a dev server, and they move to the private repo's gate with `platform/`. Nothing in CI deploys anything.

## Repository

```
src/app/                     the platform (/app): pages by role, audit screen
src/app/diary/               the EmpowerFI diary (/app/diario), on the app's production database
src/app/missions/            EmpowerFI Missions (/app/missions), the platform's main page
src/app/seeker/              EmpowerFI on Seeker (/app/seeker), the hackathon's Android app, on the dev database
apps/seeker-shell/           its Android shell (solana-mobile webshell)
src/                         the public site (PT-BR at /, the main page; EN at /en)
packages/                    campaign-vault · readiness-engine · eligibility-engine · capital-allocation · settlement-route · audit-commitments · audit-client
programs/empowerfi-audit     the Anchor program and its tests
programs/empowerfi-rewards   the campaign-vault program (Missions) and its LiteSVM tests
platform/supabase            migrations, pgTAP tests, Edge Functions
services/zcash-watcher       Zcash viewing-key scanner (Rust → WebAssembly) for the zcash-watch function
scripts/                     browser checks (verify-*): each reads a screen and reports MISS
scripts/platform             demo accounts, demo scenario, zero-PII scan
scripts/diary                the tutorial's screenshots, push keys
scripts/rewards              the Missions program's keys
docs/                        architecture, privacy, demo script, languages
```

## The public site

Vite + React 18 + TypeScript, Tailwind and shadcn/ui, bilingual: Portuguese is the main page, at `/` (with `/pt/empreendedoras`, `/pt/patrocinadores`, `/pt/protocolo`, `/pt/sobre`; `/pt` redirects to `/`), and English at `/en` (with `/entrepreneurs`, `/sponsors`, `/protocol`, `/about`, `/sources`). The home page says what EmpowerFI offers now: financial tools for her (the diary), Impact Marketing campaigns for sponsors (Missions) and how their rewards work, the technology and its vision, and traction. `/sponsors` presents the one sponsorship product; strategic partnerships sit on `/about`, with the business model; `/protocol` is the long-term reputation layer (the old `/investors` redirects there). Every claim carries its maturity — available, devnet, in development or planned. A change to a page in one language is mirrored in the other. The header's **Platform** link opens Missions in the page's language; *Área do patrocinador* (menu, footer, Sponsors page) opens the sponsors' impact area, `/impacto`. Real campaigns are live with rewards paid by EmpowerFI directly; on-chain payment stays a devnet demo until mainnet. The contact form uses the `send-transactional-email` Edge Function of the website's Supabase project (root `supabase/`, kept separate from `platform/`).

Deployed on Vercel: [`vercel.json`](vercel.json) sets the Vite preset and a SPA rewrite so client-side routes (`/pt`, `/app/...`) resolve on direct load. Set the `VITE_*` variables above for Production and Preview.

| Command | |
|---|---|
| `npm run dev` | dev server, port 8080 |
| `npm run build` | production build to `dist/` |
| `npm run preview` | preview the build |
| `npm run lint` | ESLint |

## License

MIT, in [`LICENSE`](LICENSE). The frontend, the Anchor program and the product schema are open: a reader can run the platform, deploy the proof program to a cluster of their own, and recompute any commitment without asking us.

The **v1 allocation model is public on purpose**, not by oversight. `capital_fit_weights()`, `allocation_expected_loss_bps()`, `rate_card_at()` and the rest of the decision functions are in the migrations under `platform/supabase`, with their weights and thresholds, because a model that decides who gets capital should be auditable by the people it decides about — which is the same argument this product makes about impact reporting. A model nobody can read is the thing we are replacing.

What is not here is the calibration. v1 is an informed prior, set before the product had a single real repayment; the value is in what changes it, and that comes from data EmpowerFI will hold rather than from the formula. Later versions are calibrated in a separate private repository and reach this one as a `model_version` on an attestation, so a commitment made under one version stays checkable after the next one ships.
