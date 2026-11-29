# EmpowerFI Missions — campaign vaults on Solana

A sponsor buys a 30-day campaign, priced per entrepreneur, for at least 100 entrepreneurs. The money goes into a vault on Solana devnet that the campaign's own account owns. The terms are written on chain:

- 50% goes to EmpowerFI and 50% to the entrepreneurs.
- An entrepreneur's reward unlocks once she has recorded, in the diary, every day her business opens within the campaign's 30 calendar days. Days it does not open (her `open_days`, set in the diary) need nothing; a business open every day records all 30. Since 10 November 2026, migration `20261230000000`; before, every one of the 30 days had to be recorded.
- **Impact Marketing** is the only sponsorship product. What is not claimed goes to EmpowerFI, under the campaign terms.
- Product activations are not a campaign type: since 9 November 2026 they are handled as strategic partnerships, outside Missions. The program still has an `Activation` reward kind and refuses it; nothing on the site, the page or the dashboard offers it.

**Paying real campaigns** (since 12 November 2026): the vault stays on devnet until it is ready for mainnet. In a real campaign, EmpowerFI pays each reward to the entrepreneur by hand, outside the chain; the devnet simulation (Missions, its vault, attestation and on-chain payment) stays open to test and improve the implementation. The site says so in its footer notice and on the Entrepreneurs and Sponsors pages.

**Real or devnet** (since 9 November 2026, migration `20261229000000`): every campaign carries `programs.is_real`. Campaigns made in the dashboard start real; Missions campaigns start devnet (a trigger on `campaign_vaults`), since their money is test USDC. EmpowerFI changes it in the dashboard (Campaigns → *Real or devnet*, `campaign_set_real`); the house campaign has no such choice. Only real campaigns show in the diary's **Sponsors** tab.

**Rejecting** (since 17 November 2026, migration `20270106000000`): a vault campaign still waiting can be rejected from the dashboard with a reason (`campaign_vault_reject`). It leaves the review queue, is never published until the rejection is taken back, and nothing is attested or paid for it. Its money stays in the vault on devnet: the program has no refund.

**Rewards of a sponsor's campaign, set by EmpowerFI** (since 17 November 2026, migration `20270108000000`): the dashboard's owners may publish a sponsor's campaign rewards and turn them on or off, as its people can in the impact area (`private.can_edit_rewards`). They are still gifts only, each saying how to redeem it, with an optional https link: a live is one, earned by the days kept since she joined (for example 10 and 20 days), its day and time in *how to redeem* and its link shown once she has earned it. The money for completing the campaign is separate (`programs.reward_cents`, below).

**Correcting a published reward** (since 17 November 2026, migration `20270111000000`): editing and publishing again makes a new version, as always; a woman who already earned a milestone now reads its latest words (title, how to redeem, link) for the same code, through `private.reward_words`. A milestone taken out keeps, for whoever earned it, the words she earned it with.

**Her reward's link by e-mail** (since 17 November 2026, migration `20270112000000`): when she earns a milestone whose words have a link (a live's, say), one e-mail is queued for the address she signed up with (`private.reward_emails`), with the latest title, how to redeem and link. From the dashboard EmpowerFI can e-mail a milestone's link again to everyone who earned it (`reward_email_resend`), after a correction. Every five minutes pg_cron calls the `reward-email` function (`private.dispatch_reward_email`, Vault secrets `reward_email_url` and `reward_email_secret`), which claims up to 50, sends them through Resend and records its id; a failure is retried, three attempts in all. Nothing goes to a simulated woman or campaign or without an address; erasing her diary removes her e-mails. Logs carry counts only.

**Campaigns made in the dashboard** can also have more than one sponsor since 17 November 2026 (`program_cosponsors`, `campaign_cosponsor_save`): the lead stays `programs.sponsor_id`, each co-sponsor has its logo, link and its own readers in the impact area. That is separate from the on-chain co-sponsoring below.

**Seats and a reward per woman** (since 17 November 2026, migration `20270107000000`): a dashboard campaign may cap its seats (`programs.seats`; every way in stops once they are taken, a participation being a seat even if she leaves) and pay each woman who completes it (`programs.reward_cents`, in reais, set with `campaign_terms_set`). She completes when she has recorded every day she opens from the day she started to the campaign's last, without leaving (`private.campaign_progress`). The diary shows the amount and her progress on Today (`diary_campaign_reward`); the dashboard lists who completed and what is owed (`campaign_rewards_due`) and marks each one paid (`campaign_reward_mark_paid`, `program_reward_payments`). EmpowerFI pays by hand, into her conta.vc account.

**Her Conta.vc user, and a reward in dollars** (since 24 November 2026, migration `20270115000000`):
- **Her Conta.vc user.** She opens a personal Conta.vc account herself (subject to Conta.vc's approval) and gives the diary her Conta.vc user, the "@" under her name in the app. It goes in the campaign reward card on Today, "Receber no Conta.vc", with the steps to find it (`diary_contavc_get`, `diary_contavc_set`). It is kept in `private.contavc_handles`, normalised (lowercase, no "@", letters, digits, "_" and ".", 2–30), and erased with her diary.
- **Rewards to pay.** `campaign_rewards_due` gives each woman's user (`contavc`) and how many who completed have not given one (`without_handle`). The dashboard's *Rewards to pay* shows both.
- **Currency.** A campaign's reward may be in dollars: `programs.reward_currency` (`BRL` by default, or `USD`, set with `campaign_reward_currency_set`). `reward_cents` stays the amount in that currency's cents. For dollars, `reward_brl_approx_cents` is the approximate value in reais that staff type, shown as "≈ R$". The diary shows "US$ 1,50 (≈ R$ 8,00)".

**Unfilled seats go back to the sponsor** (since 29 November 2026, migration `20270118000000`): a sponsor funds a campaign for its seats. When the campaign is over, the money of the seats nobody took goes back to the sponsor: the whole seat, her reward and EmpowerFI's half together. A seat is taken by a participation, as for the seats themselves: a woman who joined holds hers even if she left or did not complete, and what she did not earn stays EmpowerFI's under the campaign terms. In a dashboard campaign a seat's price is twice the reward per woman, in the reward's currency. A campaign without seats owes no refund. `campaign_sponsor_refund` gives the seats, how many were taken, the amount and whether the campaign is over. EmpowerFI returns the money by hand and marks it with `campaign_sponsor_refund_mark`, which is refused before the end and freezes the amount. Vault campaigns settle the same rule on chain.

**A real campaign mirrored on devnet** (since 17 November 2026, migration `20270109000000`, Edge Function `campaign-mirror-devnet`): to test the vault with campaigns that are really running, EmpowerFI can mirror a real dashboard campaign in a vault on devnet. In the dashboard: Campaigns, then *Devnet mirror*, pick a rate of test USDC per R$ 1 (1, 0.01 or 0.001), *Check cost*, then *Create and fund*. The operator wallet signs as the sponsor. One transaction creates the campaign at the real campaign's own id and days, with at least 100 seats on chain (more if the campaign has more), and pays seats × price in test USDC. The price is twice the reward per woman at that rate, so each woman's half equals her reward. The operator must hold that much devnet USDC: the card shows what it holds, and it is funded by hand from Circle's faucet. The mirror is a `campaign_vaults` row with `mirror = true` on the real campaign. It is listed from the start and can't be unlisted or rejected. It is not in the review queue or on the open Missions page, and no co-sponsor vault can join it. The campaign stays real. The daily attestation and the devnet payouts then run as for any vault, but the cohort is the real campaign's own participants who share their impact figures (`private.campaign_progress`). The five-woman floor still applies. What a mirror pays into her reward wallet is test money and is not counted in her diary's *Suas recompensas* (`private.reward_balance`). Her real reward is still paid by hand, in reais (`campaign_rewards_due`). Requirements: a real campaign with a reward per woman, at least 30 days long, not over yet. The rate must give a price of at least 0.01 USDC per seat.

**Co-sponsors** (since 9 November 2026, migration `20261228000000`): a published campaign that is still running can be joined by other sponsors. Each co-sponsor creates its own on-chain campaign and vault with the lead's exact days; the database links it (`campaign_vaults.joins`) and `campaign-register` checks the lead is published, running, with the same dates, and that the wallet is not in it already. The page shows one campaign with every sponsor and the sums; each vault is attested and pays on its own, so an entrepreneur who keeps the days is paid once by each sponsor. Each co-sponsorship is reviewed in the dashboard like any vault, and shows only while its lead is published. The program is unchanged.

The page at **`/app/missions`** is the platform's main page: `/app` opens it for anyone not signed in, and the site's **Platform** link goes straight to it. It is open to anyone without a sign-in. It reads the app's production database (`campaign_vaults_public()`) and checks it against the chain's own account.

## What is where

| Piece | Where |
|---|---|
| Program `empowerfi_rewards` | `programs/empowerfi-rewards`: `create_campaign`, `fund_campaign`, `attest_engagement`, `pay_reward`. LiteSVM tests in `tests/rewards.rs`. |
| Database | Migrations `20261222000000_a_campaign_paid_into_a_vault_on_solana.sql` (`campaign_vaults`, `campaign_attestations`, `private.campaign_leaf_salts`) and `20261226000000_her_reward_wallet_and_the_campaigns_she_is_in.sql` (`private.reward_wallets`, `campaign_payments`, `private.vault_cohort`). |
| Daily proof and payments | Edge Function `campaign-attest`, called by the `campaign-attest` cron at 23:40 São Paulo: it attests, writes new wallets' addresses, then pays. |
| Registration | Edge Function `campaign-register`, called by the page after the sponsor's transaction. |
| Review, publish, real or devnet | The `empowerfi-dashboard` repository, Campaigns page: `campaign_vault_review()`, `campaign_vault_list()`, `campaign_set_real()`. |
| Open page | `src/app/missions/` (route `/app/missions`, the platform's main page). `money.ts` groups a lead and its co-sponsors (`groupCampaigns`) and adds their money (`groupMoney`); `?join=<lead id>` opens the wizard to co-sponsor that campaign. |
| Her sponsors in the diary | `diary_sponsors()` and `src/app/diary/Sponsors.tsx` (route `/app/diario/patrocinadores`). |
| Scripts | `scripts/rewards/generate-keys.mts`. |

## Who takes part

Every entrepreneur of the diary whose latest consent says yes to the impact figures takes part in every listed campaign. She does not join one from the diary. Her days are the ones she really recorded in the diary within the campaign's window, which may start up to 29 days ago, so the diary's history counts.

The page shows, for each campaign:

- **Participants:** everyone who shares her impact figures.
- **Active:** those who recorded at least one day in the window.
- **Completed:** those who recorded every day they open within the campaign's 30 days.
- **Mean days:** the average of days recorded by those who recorded.
- **Paid:** the rewards confirmed on chain.

At the top, the page adds up what the sponsors sent to the vaults and the rewards paid.

## Her reward wallet

Every entrepreneur gets a reward wallet: the program's address at `["recipient", her wallet ref]`.

- **No key exists.** Nothing anywhere holds a key for it, and only the program moves what it holds.
- **Opaque.** The ref is a random uuid in `private.reward_wallets`, created when she enters the diary (a trigger on `entrepreneurs`), so the address says nothing of who she is.
- **On-chain accounts.** Her token account is created by the first reward paid into it.
- **Paying out** (since 12 November 2026, migration `20270104000000`). See below.

## Paying out: her rewards and EmpowerFI's half

On Today the diary shows **Suas recompensas** once something was paid into her wallet: the balance (devnet USDC), what was received and transferred, and **Transferir para o conta.vc**. EmpowerFI takes its half of each vault from the dashboard's Campaigns page.

- **`set_payout`.** Where her wallet pays out, at `["payout", her wallet ref]`. The operator writes it when she asks, and only the operator of a campaign that paid her (its receipt is the proof). **A new destination waits a day** (`PAYOUT_DELAY`, 24 h) before anything can be sent there; writing the same one again changes nothing. So a key that leaked could not empty her wallet unseen.
- **`withdraw_reward`.** Everything her wallet holds of the mint, to a token account her destination owns, once the destination is active. The program signs for her wallet with its seeds.
- **`withdraw_house`.** What is left of EmpowerFI's half of a campaign, only to a token account the campaign's house wallet owns, and never more than half of what was funded. The operator or the house signs. `["house", campaign]` keeps what was taken, and `pay_reward` now reads it so the women's share is still checked after the house took its half.
- **Unfilled seats go back to the sponsor** (since 29 November 2026, migration `20270119000000`). A sponsor pays for its seats, but only the seats taken are spent. The seats taken are the women the last attestation counted as enrolled, never more than the seats. They are final `SETTLE_AFTER` (three days) after the campaign's end: the program refuses an attestation after that. Then `refund_unfilled` sends the seats nobody took back to the sponsor, whole, once, to a token account of the mint the sponsor owns. It is recorded at `["refund", campaign]`, and the operator or the sponsor signs. EmpowerFI's half is half of the seats taken, and `withdraw_house` refuses before the seats are final (`NotSettledYet`). If EmpowerFI took more than that before this rule, the excess is kept from the refund, so the women's rewards are never touched. In the database, `private.vault_settlement` reads all of it the program's way. `reward-payout` queues the refund itself at the start of each run (`vault_refunds_due`) and sends it as a `refund_unfilled` payout operation. A campaign's terms say so from `v: 2` (`unfilled_to: "sponsor"`).
- **The last leg is pending.** The partner (conta.vc) giving the address of her account there is not connected yet. On devnet she pastes the address of a devnet wallet. EmpowerFI's half lands in the house wallet; moving it on to EmpowerFI's conta.vc account is the same pending link.
- **How it runs.** Each request is a row of `payout_ops` (`diary_payout_set`, `diary_reward_withdraw`, `house_withdraw`). The Edge Function `reward-payout` works through them one transaction at a time, right after the request and every ten minutes by pg_cron (`reward-payout`), with campaign-attest's operator key and secret. Her balance is what was paid in, less what went out or is on its way. Rewards of real campaigns, paid by EmpowerFI by hand, are not in it.

## Privacy

Every count obeys the five-woman floor that sponsors already have. Below five women in a campaign, the page shows no count, and nothing is attested or paid on chain.

What does go on chain:

- the counts: how many women are in the campaign, and how many completed it;
- a Merkle root over salted leaves (`sha256("EMPOWERFI:CAMPAIGN_LEAF:v2" || campaign uuid || wallet ref || salt)`), one leaf per woman who completed it;
- each reward paid: her wallet's address, the amount, and her leaf.

No name, e-mail or business figure goes on chain. The database keeps the salts, the leaves, and which wallet is whose.

## Money

- The vault is the associated USDC account of the campaign PDA (`["campaign", campaign uuid]`), so only the program can sign for it.
- **`pay_reward` pays one woman at a time.** The operator, whose key sits in the Edge Function, gives her wallet ref, her salt and her leaf's RFC 9162 inclusion proof against the root attested last.
  - The program rebuilds her leaf and checks the proof.
  - It pays her share (the entrepreneurs' half split by seats) into a token account her wallet owns.
  - It writes a receipt at `["paid", campaign, wallet ref]`, so she is paid once.
  - It refuses any payment that would dig into EmpowerFI's half.
- **The operator cannot pay anyone else.** It cannot pay a leaf outside the root, send money to a wallet other than the leaf's own, or touch the house's half.

## Who sponsors

The sponsor is whoever connects a wallet on `/app/missions`. The steps:

1. **Sign one transaction.** Under *Sponsor a campaign* the sponsor fills in its name, the campaign's name, the start date (30 days from it), the seats (at least 100) and the price per entrepreneur (at least 0.01 USDC). It then signs one transaction. That transaction creates the campaign with `create_campaign`, creates the campaign's own USDC account, and pays price × seats into it with `fund_campaign`. The connected wallet is the sponsor on chain.
2. **The chain is checked.** The page then calls `campaign-register`, which is open and has no sign-in. It trusts only the chain:
   - the transaction landed and touched the campaign;
   - the account belongs to the program;
   - the account carries EmpowerFI's terms: its operator, its house wallet, devnet USDC, at least 100 seats, 30 days, funded in full;
   - the terms commitment matches;
   - the vault holds the funds.
3. **It is recorded, unlisted.** `campaign_register` writes the sponsor, the campaign and its vault. The campaign starts **unlisted and invited**: the names a wallet typed show nowhere until EmpowerFI reviews them. A wallet can reuse only a sponsor name it registered itself, never the house's or a dashboard sponsor's.
4. **EmpowerFI approves it.** Someone who manages campaigns publishes it in the dashboard (Campaigns → the sponsor's campaign, waiting campaigns first). Publishing shows it on the page, and from then on it is attested and paid. The diary no longer offers it to join, because everyone who shares her figures is already in it. The SQL editor does the same:

   ```sql
   select public.campaign_vault_list('<campaign id>', true);   -- false takes it back
   ```

   A Missions sponsor has no logo until one is uploaded in the dashboard's campaign form; until then the diary's Sponsors tab shows its name.

Shared code lives in `packages/campaign-vault`: addresses, terms, instruction bytes and the account layout. The Edge Functions use a copy in `_shared/campaign-vault`, kept in sync with `npm run platform:sync-shared`.

## Setting it up, once

All keys go to `~/.config/empowerfi/rewards/`, outside the repo. Nothing secret is printed.

1. **Generate the keys.** This also writes the program id into `lib.rs` and `Anchor.toml`.

   ```
   npx tsx scripts/rewards/generate-keys.mts ~/.config/empowerfi/rewards <prod-ref>
   ```

   The script also writes a sponsor key, which is EmpowerFI's own wallet. Its address is `HOUSE_WALLET` in the package: EmpowerFI's half belongs to it, and it never sponsors by default.
2. **Build and deploy** the program, with the Helius RPC and the fixed buffer:

   ```
   cargo-build-sbf --manifest-path programs/empowerfi-rewards/Cargo.toml --sbf-out-dir target/deploy
   solana program deploy target/deploy/empowerfi_rewards.so --program-id <keys>/program-keypair.json \
     --buffer <keys>/buffer-keypair.json -u "$RPC" --use-rpc --with-compute-unit-price 50000 --max-sign-attempts 300
   ```

3. **Apply the migrations and deploy the functions.** Migrations are `20261222…` to `20261229…`; functions are `campaign-attest` and `campaign-register`.
4. **Set the operator secrets.** Then run `operator-vault.sql` once and delete it.

   ```
   npx supabase secrets set --env-file <keys>/operator.env --project-ref <prod-ref> --workdir platform
   ```

### Upgrading the program (paying out, 12 November 2026)

The program id stays; `solana program deploy` with the existing `--program-id` upgrades it in place, and every campaign, receipt and wallet keeps working. **`pay_reward` gained an account** (the campaign's house ledger), so `campaign-attest` must be deployed in the same sitting as the upgrade, or its next payment is refused.

1. Build (`cargo-build-sbf …`, as above) and run `cargo test -p empowerfi-rewards`.
2. Deploy over the existing id, with the Helius RPC and the fixed buffer (the command above).
3. Apply migration `20270104000000_her_rewards_paid_out.sql`.
4. Deploy `campaign-attest` and `reward-payout`. No new secret: `reward-payout` uses campaign-attest's.

## Tested

- **Program:** 14 LiteSVM tests covering the terms, the 100-seat floor, the 30-day minimum, Activation refused, funding once, only the sponsor funds, the vault owned by the campaign, only the operator attests, and the counts adding up.
- **On a local validator, with a test mint at the devnet USDC address:**
  - the sponsor transaction, built as the page builds it from `packages/campaign-vault`, created and funded a campaign with 10 USDC in the vault;
  - every check `campaign-register` runs passed;
  - an attestation encoded by `_shared/campaign.ts` landed and was read back.
- **Registration on a fresh database:**
  - a campaign registers unlisted and invited, and registering it again is a no-op;
  - the same wallet may reuse its sponsor name, but another wallet, or the house name, is refused;
  - only staff can list, and listing opens it and puts it on the page;
  - anon cannot register.
- **Database:** on a fresh database, four women produce no attestation and no counts. Six women, two of whom kept 31 days, produce counts of 6 and 2 and two leaves. The anon role reads only the public function.
- **Co-sponsors, on a fresh database:** a co-sponsorship of an unlisted lead, of another co-sponsorship, of a lead that has ended, with other dates, or from a wallet already in the campaign is refused; a valid one takes the lead's name, shows under it only once both are published, and the review lists which campaign it joins.
- **Real or devnet, on a fresh database:** her Sponsors tab lists only the sponsor of the real campaign running today that she is in; another woman's campaign and an ended one stay out; a Missions campaign appears only after it is marked real; marking the house campaign, a non-staff caller and an anonymous call are refused; `campaign_list()` carries the flag.
