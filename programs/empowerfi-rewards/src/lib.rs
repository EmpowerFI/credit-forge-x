//! EmpowerFI campaign vaults.
//!
//! A sponsor funds a 30-day campaign, priced per entrepreneur (at least 100
//! seats). The money sits in a vault the campaign itself owns, and the terms
//! are written here, where anyone can read them: half for EmpowerFI, half for
//! the entrepreneurs, and a reward unlocks only after 30 days kept in the
//! diary. The diary proves who kept them: each attestation is a Merkle root
//! over opaque commitments, plus the counts -- never a name, an e-mail or a
//! figure of her business.
//!
//! Rewards go out one woman at a time: the operator proves her leaf is in the
//! attested root, and the program pays her share into her reward wallet -- an
//! address of this program, [RECIPIENT_SEED, her opaque reference], with no
//! private key anywhere. Only this program can ever move what it holds. A
//! receipt per campaign and wallet pays her once.
//!
//! What she has can go out to one place only: the destination written for her
//! wallet ([PAYOUT_SEED, her reference]), for instance her account at a
//! partner. The operator writes it when she asks, but a new destination waits
//! PAYOUT_DELAY before anything can be sent there, so a key that leaked could
//! not empty her wallet unseen. EmpowerFI's half leaves the vault only for the
//! campaign's own house account, and never more than half of what was funded.
//!
//! The sponsor pays for its seats, but only the seats taken are spent: once
//! the campaign is over and its attestations closed (SETTLE_AFTER past its
//! end), the seats nobody took go back to the sponsor, whole, and EmpowerFI's
//! half is half of the seats taken. A seat is taken by every woman the last
//! attestation counted as enrolled, whether or not she kept the days.

use anchor_lang::{
    prelude::*,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program::{invoke, invoke_signed},
    },
};

use solana_sha256_hasher::hashv;

declare_id!("5cWTf64kSqVQSKJW3DoSCs6uyrcXXWXppCMd15yrjAgT");

/// SPL Token, the program USDC lives under.
pub const TOKEN_PROGRAM_ID: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TRANSFER_CHECKED: u8 = 12;
/// Offset of `decimals` in an SPL mint: COption<Pubkey> (36) | supply (8).
const MINT_DECIMALS_OFFSET: usize = 44;
/// An SPL token account: mint (32) | owner (32) | amount (8) | ...
const TOKEN_ACCOUNT_LEN: usize = 165;

/// Frozen for the life of the program ID: changing it moves every campaign.
#[constant]
pub const CAMPAIGN_SEED: &[u8] = b"campaign";
/// The fewest entrepreneurs a campaign is sold for.
#[constant]
pub const MIN_SEATS: u32 = 100;
/// EmpowerFI's half, in basis points.
#[constant]
pub const HOUSE_SHARE_BPS: u16 = 5_000;
/// Days she keeps the diary before her reward unlocks.
#[constant]
pub const UNLOCK_DAYS: u16 = 30;
const DAY: i64 = 86_400;
/// Her reward wallet: [RECIPIENT_SEED, recipient_ref]. Frozen for the life of the program ID.
#[constant]
pub const RECIPIENT_SEED: &[u8] = b"recipient";
/// One receipt per campaign and wallet: [RECEIPT_SEED, campaign, recipient_ref].
#[constant]
pub const RECEIPT_SEED: &[u8] = b"paid";
/// What a leaf commits to: this prefix, the campaign, her wallet, her salt.
pub const LEAF_DOMAIN: &[u8] = b"EMPOWERFI:CAMPAIGN_LEAF:v2";
/// The longest inclusion proof accepted: a tree of up to 2^24 leaves.
const MAX_PROOF: usize = 24;
/// Where her wallet pays out: [PAYOUT_SEED, recipient_ref].
#[constant]
pub const PAYOUT_SEED: &[u8] = b"payout";
/// How long a new destination waits before anything is sent to it.
#[constant]
pub const PAYOUT_DELAY: i64 = 86_400;
/// What EmpowerFI has taken of a campaign's half: [HOUSE_LEDGER_SEED, campaign].
#[constant]
pub const HOUSE_LEDGER_SEED: &[u8] = b"house";
/// How long after a campaign's end its attestations stay open; from then on the
/// seats taken are final, the unfilled ones go back to the sponsor and
/// EmpowerFI's half of the taken ones can leave.
#[constant]
pub const SETTLE_AFTER: i64 = 3 * 86_400;
/// The unfilled seats' refund, once per campaign: [REFUND_SEED, campaign].
#[constant]
pub const REFUND_SEED: &[u8] = b"refund";

#[program]
pub mod empowerfi_rewards {
    use super::*;

    /// Writes a campaign's terms. The sponsor signs and pays; `operator` is
    /// the key that will attest engagement, `house` the account EmpowerFI's
    /// half (and, for an impact campaign, what is not claimed) belongs to.
    #[allow(clippy::too_many_arguments)]
    pub fn create_campaign(
        ctx: Context<CreateCampaign>,
        campaign_ref: [u8; 16],
        kind: RewardKind,
        price_per_seat: u64,
        seats: u32,
        starts_at: i64,
        ends_at: i64,
        terms_commitment: [u8; 32],
    ) -> Result<()> {
        require!(campaign_ref != [0u8; 16], RewardsError::ZeroReference);
        require!(terms_commitment != [0u8; 32], RewardsError::ZeroCommitment);
        // Activation needs a verified activation, which nothing can prove yet.
        require!(kind == RewardKind::Impact, RewardsError::ActivationNotYet);
        require!(seats >= MIN_SEATS, RewardsError::TooFewSeats);
        require!(price_per_seat > 0, RewardsError::ZeroAmount);
        price_per_seat.checked_mul(seats as u64).ok_or(RewardsError::Overflow)?;
        require!(ends_at - starts_at >= UNLOCK_DAYS as i64 * DAY, RewardsError::TooShort);
        let now = Clock::get()?.unix_timestamp;
        require!(ends_at > now, RewardsError::AlreadyOver);

        let c = &mut ctx.accounts.campaign;
        c.campaign_ref = campaign_ref;
        c.sponsor = ctx.accounts.sponsor.key();
        c.operator = ctx.accounts.operator.key();
        c.house = ctx.accounts.house.key();
        c.mint = ctx.accounts.mint.key();
        c.vault = Pubkey::default();
        c.kind = kind;
        c.price_per_seat = price_per_seat;
        c.seats = seats;
        c.house_share_bps = HOUSE_SHARE_BPS;
        c.unlock_days = UNLOCK_DAYS;
        c.starts_at = starts_at;
        c.ends_at = ends_at;
        c.terms_commitment = terms_commitment;
        c.status = CampaignStatus::Created;
        c.created_at = now;
        c.bump = ctx.bumps.campaign;
        emit!(CampaignCreated { campaign: c.key(), sponsor: c.sponsor, seats, price_per_seat });
        Ok(())
    }

    /// The sponsor pays the whole campaign, price times seats, into a token
    /// account the campaign owns. Once.
    pub fn fund_campaign(ctx: Context<FundCampaign>) -> Result<()> {
        let a = &ctx.accounts;
        let c = &a.campaign;
        require!(c.status == CampaignStatus::Created, RewardsError::AlreadyFunded);
        require!(Clock::get()?.unix_timestamp < c.ends_at, RewardsError::AlreadyOver);
        {
            let vault = a.vault.try_borrow_data()?;
            require!(vault.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotTheVault);
            require!(vault[0..32] == c.mint.to_bytes(), RewardsError::NotTheVault);
            require!(vault[32..64] == c.key().to_bytes(), RewardsError::NotTheVault);
        }
        let amount = c.total();
        let decimals = *a.mint.try_borrow_data()?.get(MINT_DECIMALS_OFFSET).ok_or(RewardsError::NotAMint)?;
        let mut data = Vec::with_capacity(10);
        data.push(TRANSFER_CHECKED);
        data.extend_from_slice(&amount.to_le_bytes());
        data.push(decimals);
        invoke(
            &Instruction {
                program_id: TOKEN_PROGRAM_ID,
                accounts: vec![
                    AccountMeta::new(a.sponsor_tokens.key(), false),
                    AccountMeta::new_readonly(a.mint.key(), false),
                    AccountMeta::new(a.vault.key(), false),
                    AccountMeta::new_readonly(a.sponsor.key(), true),
                ],
                data,
            },
            &[
                a.sponsor_tokens.to_account_info(),
                a.mint.to_account_info(),
                a.vault.to_account_info(),
                a.sponsor.to_account_info(),
            ],
        )?;

        let now = Clock::get()?.unix_timestamp;
        let c = &mut ctx.accounts.campaign;
        c.vault = ctx.accounts.vault.key();
        c.funded = amount;
        c.funded_at = now;
        c.status = CampaignStatus::Funded;
        emit!(CampaignFunded {
            campaign: c.key(),
            vault: c.vault,
            amount,
            house_share: c.full_house_share(),
            entrepreneurs_share: c.entrepreneurs_share(),
        });
        Ok(())
    }

    /// The diary's word on engagement: how many entrepreneurs are in the
    /// campaign, how many have kept it `unlock_days` days, and the Merkle root
    /// of those who have (opaque leaves; the database keeps the tree). Each
    /// attestation replaces the last; the history is in the events.
    pub fn attest_engagement(
        ctx: Context<AttestEngagement>,
        enrolled: u32,
        engaged: u32,
        engagement_root: [u8; 32],
    ) -> Result<()> {
        let c = &mut ctx.accounts.campaign;
        require!(c.status == CampaignStatus::Funded, RewardsError::NotFunded);
        require!(engaged <= enrolled, RewardsError::MoreEngagedThanEnrolled);
        require!(engaged <= c.seats, RewardsError::MoreEngagedThanSeats);
        require!((engaged == 0) == (engagement_root == [0u8; 32]), RewardsError::RootDoesNotFit);
        let now = Clock::get()?.unix_timestamp;
        require!(now >= c.starts_at, RewardsError::NotStarted);
        // The seats taken become final, and settle the refund and EmpowerFI's half.
        require!(now < c.settles_at(), RewardsError::AttestationsClosed);
        c.enrolled = enrolled;
        c.engaged = engaged;
        c.engagement_root = engagement_root;
        c.attested_at = now;
        c.attestations = c.attestations.checked_add(1).ok_or(RewardsError::Overflow)?;
        emit!(EngagementAttested { campaign: c.key(), enrolled, engaged, engagement_root, attestation: c.attestations });
        Ok(())
    }

    /// Pays one woman who kept the days: her leaf -- the campaign, her wallet's
    /// reference and her salt -- must sit at `index` of the root attested
    /// last, a tree of exactly `engaged` leaves. Her share goes to a token
    /// account her reward wallet owns; the receipt makes it once. What
    /// EmpowerFI is owed stays: a payment that would dig into it fails.
    pub fn pay_reward(
        ctx: Context<PayReward>,
        recipient_ref: [u8; 16],
        salt: [u8; 32],
        index: u32,
        proof: Vec<[u8; 32]>,
    ) -> Result<()> {
        let a = &ctx.accounts;
        let c = &a.campaign;
        require!(c.status == CampaignStatus::Funded, RewardsError::NotFunded);
        require!(c.engaged > 0, RewardsError::NobodyEngaged);
        require!(proof.len() <= MAX_PROOF, RewardsError::NotInTheRoot);
        let commitment = leaf_commitment(&c.campaign_ref, &recipient_ref, &salt);
        let leaf = hashv(&[&[0u8][..], &commitment[..]]).to_bytes();
        require!(
            verify_inclusion(leaf, index as u64, c.engaged as u64, &proof, c.engagement_root),
            RewardsError::NotInTheRoot
        );
        {
            let t = a.recipient_tokens.try_borrow_data()?;
            require!(t.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotHerTokenAccount);
            require!(t[0..32] == c.mint.to_bytes(), RewardsError::NotHerTokenAccount);
            require!(t[32..64] == a.recipient.key().to_bytes(), RewardsError::NotHerTokenAccount);
        }
        let amount = c.reward_per_seat();
        require!(amount > 0, RewardsError::ZeroAmount);
        let in_vault = {
            let v = a.vault.try_borrow_data()?;
            require!(v.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotTheVault);
            u64::from_le_bytes(v[64..72].try_into().unwrap())
        };
        // What EmpowerFI is still owed stays in the vault; what it already took is gone from it.
        let house_owed = c.house_share().saturating_sub(house_withdrawn(&a.house_ledger)?);
        require!(in_vault >= amount && in_vault - amount >= house_owed, RewardsError::EntrepreneursShareSpent);

        let decimals = *a.mint.try_borrow_data()?.get(MINT_DECIMALS_OFFSET).ok_or(RewardsError::NotAMint)?;
        let mut data = Vec::with_capacity(10);
        data.push(TRANSFER_CHECKED);
        data.extend_from_slice(&amount.to_le_bytes());
        data.push(decimals);
        let bump = [c.bump];
        let seeds: &[&[u8]] = &[CAMPAIGN_SEED, c.campaign_ref.as_ref(), &bump];
        invoke_signed(
            &Instruction {
                program_id: TOKEN_PROGRAM_ID,
                accounts: vec![
                    AccountMeta::new(a.vault.key(), false),
                    AccountMeta::new_readonly(a.mint.key(), false),
                    AccountMeta::new(a.recipient_tokens.key(), false),
                    AccountMeta::new_readonly(c.key(), true),
                ],
                data,
            },
            &[
                a.vault.to_account_info(),
                a.mint.to_account_info(),
                a.recipient_tokens.to_account_info(),
                c.to_account_info(),
            ],
            &[seeds],
        )?;

        let now = Clock::get()?.unix_timestamp;
        let campaign = c.key();
        let recipient = a.recipient.key();
        let r = &mut ctx.accounts.receipt;
        r.campaign = campaign;
        r.recipient = recipient;
        r.amount = amount;
        r.paid_at = now;
        r.bump = ctx.bumps.receipt;
        emit!(RewardPaid { campaign, recipient, amount, leaf: commitment });
        Ok(())
    }

    /// Writes where her wallet pays out. The operator of a campaign that paid
    /// her (its receipt is the proof) writes it when she asks. A destination
    /// that changes waits PAYOUT_DELAY again; writing the same one is a no-op.
    pub fn set_payout(ctx: Context<SetPayout>, recipient_ref: [u8; 16], destination: Pubkey) -> Result<()> {
        require!(destination != Pubkey::default(), RewardsError::NoDestination);
        require!(destination != ctx.accounts.recipient.key(), RewardsError::NoDestination);
        let now = Clock::get()?.unix_timestamp;
        let recipient = ctx.accounts.recipient.key();
        let p = &mut ctx.accounts.payout;
        if p.recipient_ref == recipient_ref && p.destination == destination {
            return Ok(());
        }
        p.recipient_ref = recipient_ref;
        p.destination = destination;
        p.active_from = now.checked_add(PAYOUT_DELAY).ok_or(RewardsError::Overflow)?;
        p.bump = ctx.bumps.payout;
        emit!(PayoutSet { recipient, destination, active_from: p.active_from });
        Ok(())
    }

    /// Sends everything her wallet holds of the campaign's mint to a token
    /// account her destination owns, once that destination is active.
    pub fn withdraw_reward(ctx: Context<WithdrawReward>, recipient_ref: [u8; 16]) -> Result<()> {
        let a = &ctx.accounts;
        let mint = a.campaign.mint;
        require!(Clock::get()?.unix_timestamp >= a.payout.active_from, RewardsError::DestinationNotActiveYet);
        let amount = {
            let t = a.recipient_tokens.try_borrow_data()?;
            require!(t.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotHerTokenAccount);
            require!(t[0..32] == mint.to_bytes(), RewardsError::NotHerTokenAccount);
            require!(t[32..64] == a.recipient.key().to_bytes(), RewardsError::NotHerTokenAccount);
            u64::from_le_bytes(t[64..72].try_into().unwrap())
        };
        require!(amount > 0, RewardsError::NothingToWithdraw);
        {
            let t = a.destination_tokens.try_borrow_data()?;
            require!(t.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotTheDestination);
            require!(t[0..32] == mint.to_bytes(), RewardsError::NotTheDestination);
            require!(t[32..64] == a.payout.destination.to_bytes(), RewardsError::NotTheDestination);
        }
        let decimals = *a.mint.try_borrow_data()?.get(MINT_DECIMALS_OFFSET).ok_or(RewardsError::NotAMint)?;
        let mut data = Vec::with_capacity(10);
        data.push(TRANSFER_CHECKED);
        data.extend_from_slice(&amount.to_le_bytes());
        data.push(decimals);
        let bump = [ctx.bumps.recipient];
        let seeds: &[&[u8]] = &[RECIPIENT_SEED, recipient_ref.as_ref(), &bump];
        invoke_signed(
            &Instruction {
                program_id: TOKEN_PROGRAM_ID,
                accounts: vec![
                    AccountMeta::new(a.recipient_tokens.key(), false),
                    AccountMeta::new_readonly(a.mint.key(), false),
                    AccountMeta::new(a.destination_tokens.key(), false),
                    AccountMeta::new_readonly(a.recipient.key(), true),
                ],
                data,
            },
            &[
                a.recipient_tokens.to_account_info(),
                a.mint.to_account_info(),
                a.destination_tokens.to_account_info(),
                a.recipient.to_account_info(),
            ],
            &[seeds],
        )?;
        emit!(RewardWithdrawn { recipient: a.recipient.key(), destination: a.payout.destination, amount });
        Ok(())
    }

    /// Sends EmpowerFI what is left of its half of a campaign to a token
    /// account the campaign's house owns. The operator or the house signs;
    /// nothing else can be the destination, and never more than the half.
    pub fn withdraw_house(ctx: Context<WithdrawHouse>) -> Result<()> {
        let a = &ctx.accounts;
        let c = &a.campaign;
        require!(c.status == CampaignStatus::Funded, RewardsError::NotFunded);
        let signer = a.authority.key();
        require!(signer == c.operator || signer == c.house, RewardsError::NotTheOperator);
        // Only once the seats taken are final: until then EmpowerFI's half is not known.
        require!(Clock::get()?.unix_timestamp >= c.settles_at(), RewardsError::NotSettledYet);
        let owed = c.house_share().saturating_sub(a.ledger.withdrawn);
        require!(owed > 0, RewardsError::NothingToWithdraw);
        {
            let t = a.house_tokens.try_borrow_data()?;
            require!(t.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotTheDestination);
            require!(t[0..32] == c.mint.to_bytes(), RewardsError::NotTheDestination);
            require!(t[32..64] == c.house.to_bytes(), RewardsError::NotTheDestination);
        }
        let in_vault = {
            let v = a.vault.try_borrow_data()?;
            require!(v.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotTheVault);
            u64::from_le_bytes(v[64..72].try_into().unwrap())
        };
        require!(in_vault >= owed, RewardsError::NothingToWithdraw);
        let decimals = *a.mint.try_borrow_data()?.get(MINT_DECIMALS_OFFSET).ok_or(RewardsError::NotAMint)?;
        let mut data = Vec::with_capacity(10);
        data.push(TRANSFER_CHECKED);
        data.extend_from_slice(&owed.to_le_bytes());
        data.push(decimals);
        let bump = [c.bump];
        let seeds: &[&[u8]] = &[CAMPAIGN_SEED, c.campaign_ref.as_ref(), &bump];
        invoke_signed(
            &Instruction {
                program_id: TOKEN_PROGRAM_ID,
                accounts: vec![
                    AccountMeta::new(a.vault.key(), false),
                    AccountMeta::new_readonly(a.mint.key(), false),
                    AccountMeta::new(a.house_tokens.key(), false),
                    AccountMeta::new_readonly(c.key(), true),
                ],
                data,
            },
            &[
                a.vault.to_account_info(),
                a.mint.to_account_info(),
                a.house_tokens.to_account_info(),
                c.to_account_info(),
            ],
            &[seeds],
        )?;
        let campaign = c.key();
        let house = c.house;
        let l = &mut ctx.accounts.ledger;
        l.campaign = campaign;
        l.withdrawn = l.withdrawn.checked_add(owed).ok_or(RewardsError::Overflow)?;
        l.bump = ctx.bumps.ledger;
        emit!(HouseWithdrawn { campaign, house, amount: owed });
        Ok(())
    }

    /// Sends the seats nobody took back to the sponsor, whole, once the seats
    /// taken are final. Once. The operator or the sponsor asks; it goes only
    /// to a token account of the campaign's mint the sponsor owns. If
    /// EmpowerFI took more than its half of the seats taken (a campaign whose
    /// half left before this rule), the excess is kept from the refund, so the
    /// women's rewards are never touched.
    pub fn refund_unfilled(ctx: Context<RefundUnfilled>) -> Result<()> {
        let a = &ctx.accounts;
        let c = &a.campaign;
        require!(c.status == CampaignStatus::Funded, RewardsError::NotFunded);
        let signer = a.authority.key();
        require!(signer == c.operator || signer == c.sponsor, RewardsError::NotTheOperator);
        let now = Clock::get()?.unix_timestamp;
        require!(now >= c.settles_at(), RewardsError::NotSettledYet);
        {
            let t = a.sponsor_tokens.try_borrow_data()?;
            require!(t.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotTheDestination);
            require!(t[0..32] == c.mint.to_bytes(), RewardsError::NotTheDestination);
            require!(t[32..64] == c.sponsor.to_bytes(), RewardsError::NotTheDestination);
        }
        let excess = house_withdrawn(&a.house_ledger)?.saturating_sub(c.house_share());
        let amount = c.unfilled_value().saturating_sub(excess);
        require!(amount > 0, RewardsError::NothingToRefund);
        let in_vault = {
            let v = a.vault.try_borrow_data()?;
            require!(v.len() == TOKEN_ACCOUNT_LEN, RewardsError::NotTheVault);
            u64::from_le_bytes(v[64..72].try_into().unwrap())
        };
        require!(in_vault >= amount, RewardsError::NothingToRefund);

        let decimals = *a.mint.try_borrow_data()?.get(MINT_DECIMALS_OFFSET).ok_or(RewardsError::NotAMint)?;
        let mut data = Vec::with_capacity(10);
        data.push(TRANSFER_CHECKED);
        data.extend_from_slice(&amount.to_le_bytes());
        data.push(decimals);
        let bump = [c.bump];
        let seeds: &[&[u8]] = &[CAMPAIGN_SEED, c.campaign_ref.as_ref(), &bump];
        invoke_signed(
            &Instruction {
                program_id: TOKEN_PROGRAM_ID,
                accounts: vec![
                    AccountMeta::new(a.vault.key(), false),
                    AccountMeta::new_readonly(a.mint.key(), false),
                    AccountMeta::new(a.sponsor_tokens.key(), false),
                    AccountMeta::new_readonly(c.key(), true),
                ],
                data,
            },
            &[
                a.vault.to_account_info(),
                a.mint.to_account_info(),
                a.sponsor_tokens.to_account_info(),
                c.to_account_info(),
            ],
            &[seeds],
        )?;

        let campaign = c.key();
        let sponsor = c.sponsor;
        let unfilled_seats = c.seats - c.filled();
        let r = &mut ctx.accounts.refund;
        r.campaign = campaign;
        r.sponsor = sponsor;
        r.unfilled_seats = unfilled_seats;
        r.amount = amount;
        r.refunded_at = now;
        r.bump = ctx.bumps.refund;
        emit!(UnfilledRefunded { campaign, sponsor, unfilled_seats, amount });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct RefundUnfilled<'info> {
    /// The operator or the sponsor (checked in the handler); pays the refund's record.
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        seeds = [CAMPAIGN_SEED, campaign.campaign_ref.as_ref()],
        bump = campaign.bump,
        has_one = mint @ RewardsError::NotAMint,
        has_one = vault @ RewardsError::NotTheVault,
    )]
    pub campaign: Account<'info, Campaign>,
    /// CHECK: the campaign's mint (has_one above).
    #[account(owner = TOKEN_PROGRAM_ID)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: the campaign's vault (has_one above).
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: a token account of the mint the sponsor owns, checked in the handler.
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub sponsor_tokens: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + SponsorRefund::INIT_SPACE,
        seeds = [REFUND_SEED, campaign.key().as_ref()],
        bump,
    )]
    pub refund: Account<'info, SponsorRefund>,
    /// CHECK: EmpowerFI's ledger of this campaign, read if it was written.
    #[account(seeds = [HOUSE_LEDGER_SEED, campaign.key().as_ref()], bump)]
    pub house_ledger: UncheckedAccount<'info>,
    /// CHECK: SPL Token, checked by address.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// What EmpowerFI has taken of a campaign's half: the ledger's figure, or
/// nothing while the ledger has not been written.
fn house_withdrawn(ledger: &UncheckedAccount) -> Result<u64> {
    if ledger.owner != &crate::ID || ledger.data_is_empty() {
        return Ok(0);
    }
    let data = ledger.try_borrow_data()?;
    Ok(HouseLedger::try_deserialize(&mut &data[..])?.withdrawn)
}

/// sha256(LEAF_DOMAIN | campaign_ref | recipient_ref | salt): what the
/// database puts in the tree for her (20261226).
pub fn leaf_commitment(campaign_ref: &[u8; 16], recipient_ref: &[u8; 16], salt: &[u8; 32]) -> [u8; 32] {
    hashv(&[LEAF_DOMAIN, &campaign_ref[..], &recipient_ref[..], &salt[..]]).to_bytes()
}

fn node(left: &[u8; 32], right: &[u8; 32]) -> [u8; 32] {
    hashv(&[&[1u8][..], &left[..], &right[..]]).to_bytes()
}

/// RFC 9162 section 2.1.3.2: whether the (already hashed) leaf at `index`
/// sits in a tree of `size` leaves with this root. The same algorithm the
/// database's trees are built for (_shared/passport verifyInclusion).
pub fn verify_inclusion(leaf: [u8; 32], index: u64, size: u64, proof: &[[u8; 32]], root: [u8; 32]) -> bool {
    if index >= size {
        return false;
    }
    let (mut fnode, mut snode) = (index, size - 1);
    let mut r = leaf;
    for p in proof {
        if snode == 0 {
            return false;
        }
        if fnode & 1 == 1 || fnode == snode {
            r = node(p, &r);
            if fnode & 1 == 0 {
                while fnode & 1 == 0 && fnode != 0 {
                    fnode >>= 1;
                    snode >>= 1;
                }
            }
        } else {
            r = node(&r, p);
        }
        fnode >>= 1;
        snode >>= 1;
    }
    snode == 0 && r == root
}

// ------------------------------------------------------------------ accounts

#[derive(Accounts)]
#[instruction(campaign_ref: [u8; 16])]
pub struct CreateCampaign<'info> {
    #[account(mut)]
    pub sponsor: Signer<'info>,
    /// CHECK: only its key is stored: the signer of later attestations.
    pub operator: UncheckedAccount<'info>,
    /// CHECK: only its key is stored: who EmpowerFI's half belongs to.
    pub house: UncheckedAccount<'info>,
    /// CHECK: an SPL mint; fund_campaign reads its decimals and SPL Token checks it.
    #[account(owner = TOKEN_PROGRAM_ID)]
    pub mint: UncheckedAccount<'info>,
    #[account(
        init,
        payer = sponsor,
        space = 8 + Campaign::INIT_SPACE,
        seeds = [CAMPAIGN_SEED, campaign_ref.as_ref()],
        bump,
    )]
    pub campaign: Account<'info, Campaign>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct FundCampaign<'info> {
    pub sponsor: Signer<'info>,
    #[account(
        mut,
        seeds = [CAMPAIGN_SEED, campaign.campaign_ref.as_ref()],
        bump = campaign.bump,
        has_one = sponsor @ RewardsError::NotTheSponsor,
        has_one = mint @ RewardsError::NotAMint,
    )]
    pub campaign: Account<'info, Campaign>,
    /// CHECK: the campaign's mint (has_one above).
    #[account(owner = TOKEN_PROGRAM_ID)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: SPL Token debits it only if the sponsor owns it.
    #[account(mut)]
    pub sponsor_tokens: UncheckedAccount<'info>,
    /// CHECK: a token account of the campaign's mint owned by the campaign,
    /// checked in the handler; that ownership is what makes it the vault.
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: pinned to SPL Token.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct AttestEngagement<'info> {
    pub operator: Signer<'info>,
    #[account(
        mut,
        seeds = [CAMPAIGN_SEED, campaign.campaign_ref.as_ref()],
        bump = campaign.bump,
        has_one = operator @ RewardsError::NotTheOperator,
    )]
    pub campaign: Account<'info, Campaign>,
}

#[derive(Accounts)]
#[instruction(recipient_ref: [u8; 16])]
pub struct PayReward<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(
        seeds = [CAMPAIGN_SEED, campaign.campaign_ref.as_ref()],
        bump = campaign.bump,
        has_one = operator @ RewardsError::NotTheOperator,
        has_one = mint @ RewardsError::NotAMint,
        has_one = vault @ RewardsError::NotTheVault,
    )]
    pub campaign: Account<'info, Campaign>,
    /// CHECK: the campaign's mint (has_one above).
    #[account(owner = TOKEN_PROGRAM_ID)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: the campaign's vault (has_one above); SPL Token debits it on the campaign's signature.
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: her reward wallet: an address of this program, never an account it writes.
    #[account(seeds = [RECIPIENT_SEED, recipient_ref.as_ref()], bump)]
    pub recipient: UncheckedAccount<'info>,
    /// CHECK: a token account of the campaign's mint owned by her wallet, checked in the handler.
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub recipient_tokens: UncheckedAccount<'info>,
    #[account(
        init,
        payer = operator,
        space = 8 + Receipt::INIT_SPACE,
        seeds = [RECEIPT_SEED, campaign.key().as_ref(), recipient_ref.as_ref()],
        bump,
    )]
    pub receipt: Account<'info, Receipt>,
    /// CHECK: pinned to SPL Token.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    /// CHECK: the campaign's house ledger, read in the handler (empty until EmpowerFI first takes its half).
    #[account(seeds = [HOUSE_LEDGER_SEED, campaign.key().as_ref()], bump)]
    pub house_ledger: UncheckedAccount<'info>,
}

#[derive(Accounts)]
#[instruction(recipient_ref: [u8; 16])]
pub struct SetPayout<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(
        seeds = [CAMPAIGN_SEED, campaign.campaign_ref.as_ref()],
        bump = campaign.bump,
        has_one = operator @ RewardsError::NotTheOperator,
    )]
    pub campaign: Account<'info, Campaign>,
    /// That this campaign paid her: only its operator may write where she is paid out.
    #[account(seeds = [RECEIPT_SEED, campaign.key().as_ref(), recipient_ref.as_ref()], bump = receipt.bump)]
    pub receipt: Account<'info, Receipt>,
    /// CHECK: her reward wallet, an address of this program.
    #[account(seeds = [RECIPIENT_SEED, recipient_ref.as_ref()], bump)]
    pub recipient: UncheckedAccount<'info>,
    #[account(
        init_if_needed,
        payer = operator,
        space = 8 + Payout::INIT_SPACE,
        seeds = [PAYOUT_SEED, recipient_ref.as_ref()],
        bump,
    )]
    pub payout: Account<'info, Payout>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(recipient_ref: [u8; 16])]
pub struct WithdrawReward<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(
        seeds = [CAMPAIGN_SEED, campaign.campaign_ref.as_ref()],
        bump = campaign.bump,
        has_one = operator @ RewardsError::NotTheOperator,
        has_one = mint @ RewardsError::NotAMint,
    )]
    pub campaign: Account<'info, Campaign>,
    /// That this campaign paid her.
    #[account(seeds = [RECEIPT_SEED, campaign.key().as_ref(), recipient_ref.as_ref()], bump = receipt.bump)]
    pub receipt: Account<'info, Receipt>,
    /// CHECK: the campaign's mint (has_one above).
    #[account(owner = TOKEN_PROGRAM_ID)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: her reward wallet; the program signs for it with its seeds.
    #[account(seeds = [RECIPIENT_SEED, recipient_ref.as_ref()], bump)]
    pub recipient: UncheckedAccount<'info>,
    /// CHECK: a token account of the mint her wallet owns, checked in the handler.
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub recipient_tokens: UncheckedAccount<'info>,
    #[account(seeds = [PAYOUT_SEED, recipient_ref.as_ref()], bump = payout.bump)]
    pub payout: Account<'info, Payout>,
    /// CHECK: a token account of the mint her destination owns, checked in the handler.
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub destination_tokens: UncheckedAccount<'info>,
    /// CHECK: pinned to SPL Token.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct WithdrawHouse<'info> {
    /// The campaign's operator or its house, checked in the handler.
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        seeds = [CAMPAIGN_SEED, campaign.campaign_ref.as_ref()],
        bump = campaign.bump,
        has_one = mint @ RewardsError::NotAMint,
        has_one = vault @ RewardsError::NotTheVault,
    )]
    pub campaign: Account<'info, Campaign>,
    /// CHECK: the campaign's mint (has_one above).
    #[account(owner = TOKEN_PROGRAM_ID)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: the campaign's vault (has_one above).
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: a token account of the mint the campaign's house owns, checked in the handler.
    #[account(mut, owner = TOKEN_PROGRAM_ID)]
    pub house_tokens: UncheckedAccount<'info>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + HouseLedger::INIT_SPACE,
        seeds = [HOUSE_LEDGER_SEED, campaign.key().as_ref()],
        bump,
    )]
    pub ledger: Account<'info, HouseLedger>,
    /// CHECK: pinned to SPL Token.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

// ------------------------------------------------------------------ state

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum RewardKind {
    /// Unlocks after the days kept; what is not claimed goes to EmpowerFI.
    Impact,
    /// Unlocks after the days kept and a verified activation; what is not
    /// claimed goes back to the sponsor. Not accepted yet.
    Activation,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum CampaignStatus {
    Created,
    Funded,
}

/// One per campaign, at [CAMPAIGN_SEED, campaign_ref]. `campaign_ref` is the
/// campaign's id in the database; nothing here names a person.
#[account]
#[derive(InitSpace)]
pub struct Campaign {
    pub campaign_ref: [u8; 16],
    pub sponsor: Pubkey,
    pub operator: Pubkey,
    pub house: Pubkey,
    pub mint: Pubkey,
    /// The token account holding the money; default until funded.
    pub vault: Pubkey,
    pub kind: RewardKind,
    /// In the mint's base units.
    pub price_per_seat: u64,
    pub seats: u32,
    pub house_share_bps: u16,
    pub unlock_days: u16,
    pub starts_at: i64,
    pub ends_at: i64,
    /// Commitment to the campaign's full terms as the database keeps them.
    pub terms_commitment: [u8; 32],
    pub status: CampaignStatus,
    pub funded: u64,
    pub funded_at: i64,
    pub enrolled: u32,
    pub engaged: u32,
    pub engagement_root: [u8; 32],
    pub attested_at: i64,
    pub attestations: u32,
    pub created_at: i64,
    pub bump: u8,
}

/// That one wallet was paid by one campaign, and how much.
#[account]
#[derive(InitSpace)]
pub struct Receipt {
    pub campaign: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub paid_at: i64,
    pub bump: u8,
}

/// Where one reward wallet pays out, and from when.
#[account]
#[derive(InitSpace)]
pub struct Payout {
    pub recipient_ref: [u8; 16],
    pub destination: Pubkey,
    pub active_from: i64,
    pub bump: u8,
}

/// What EmpowerFI has taken of one campaign's half.
#[account]
#[derive(InitSpace)]
pub struct HouseLedger {
    pub campaign: Pubkey,
    pub withdrawn: u64,
    pub bump: u8,
}

/// The refund of a campaign's unfilled seats to its sponsor: written once.
#[account]
#[derive(InitSpace)]
pub struct SponsorRefund {
    pub campaign: Pubkey,
    pub sponsor: Pubkey,
    pub unfilled_seats: u32,
    pub amount: u64,
    pub refunded_at: i64,
    pub bump: u8,
}

impl Campaign {
    /// What the sponsor pays: price times seats (checked at creation).
    pub fn total(&self) -> u64 {
        self.price_per_seat * self.seats as u64
    }
    /// EmpowerFI's half of everything funded, every seat taken.
    pub fn full_house_share(&self) -> u64 {
        (self.funded as u128 * self.house_share_bps as u128 / 10_000) as u64
    }
    /// The entrepreneurs' half of everything funded: the rest, so no unit is lost to rounding.
    pub fn entrepreneurs_share(&self) -> u64 {
        self.funded - self.full_house_share()
    }
    /// When the attestations close and the seats taken are final.
    pub fn settles_at(&self) -> i64 {
        self.ends_at.saturating_add(SETTLE_AFTER)
    }
    /// The seats taken: the women enrolled at the last attestation, never more than the seats.
    pub fn filled(&self) -> u32 {
        self.enrolled.min(self.seats)
    }
    /// EmpowerFI's half of the seats taken.
    pub fn house_share(&self) -> u64 {
        let taken = self.price_per_seat as u128 * self.filled() as u128;
        (taken * self.house_share_bps as u128 / 10_000).min(self.full_house_share() as u128) as u64
    }
    /// What the seats nobody took cost the sponsor, the whole seat.
    pub fn unfilled_value(&self) -> u64 {
        self.price_per_seat.saturating_mul((self.seats - self.filled()) as u64)
    }
    /// One entrepreneur's reward, once she has kept the days.
    pub fn reward_per_seat(&self) -> u64 {
        self.entrepreneurs_share() / self.seats as u64
    }
}

// ------------------------------------------------------------------ events

#[event]
pub struct CampaignCreated {
    pub campaign: Pubkey,
    pub sponsor: Pubkey,
    pub seats: u32,
    pub price_per_seat: u64,
}

#[event]
pub struct CampaignFunded {
    pub campaign: Pubkey,
    pub vault: Pubkey,
    pub amount: u64,
    pub house_share: u64,
    pub entrepreneurs_share: u64,
}

#[event]
pub struct EngagementAttested {
    pub campaign: Pubkey,
    pub enrolled: u32,
    pub engaged: u32,
    pub engagement_root: [u8; 32],
    pub attestation: u32,
}

#[event]
pub struct RewardPaid {
    pub campaign: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub leaf: [u8; 32],
}

#[event]
pub struct PayoutSet {
    pub recipient: Pubkey,
    pub destination: Pubkey,
    pub active_from: i64,
}

#[event]
pub struct RewardWithdrawn {
    pub recipient: Pubkey,
    pub destination: Pubkey,
    pub amount: u64,
}

#[event]
pub struct HouseWithdrawn {
    pub campaign: Pubkey,
    pub house: Pubkey,
    pub amount: u64,
}

#[event]
pub struct UnfilledRefunded {
    pub campaign: Pubkey,
    pub sponsor: Pubkey,
    pub unfilled_seats: u32,
    pub amount: u64,
}

// ------------------------------------------------------------------ errors

#[error_code]
pub enum RewardsError {
    #[msg("A reference of all zero bytes is not a reference")]
    ZeroReference,
    #[msg("A commitment of all zero bytes is not a commitment")]
    ZeroCommitment,
    #[msg("Activation campaigns are not accepted yet")]
    ActivationNotYet,
    #[msg("A campaign is sold for at least 100 entrepreneurs")]
    TooFewSeats,
    #[msg("An amount of zero")]
    ZeroAmount,
    #[msg("Amount overflows")]
    Overflow,
    #[msg("A campaign runs at least the days that unlock a reward")]
    TooShort,
    #[msg("The campaign is already over")]
    AlreadyOver,
    #[msg("The campaign is already funded")]
    AlreadyFunded,
    #[msg("The campaign is not funded")]
    NotFunded,
    #[msg("The campaign has not started")]
    NotStarted,
    #[msg("Not a token account of the campaign's mint owned by the campaign")]
    NotTheVault,
    #[msg("Not an SPL mint, or not the campaign's")]
    NotAMint,
    #[msg("Signer is not the campaign's sponsor")]
    NotTheSponsor,
    #[msg("Signer is not the campaign's operator")]
    NotTheOperator,
    #[msg("More engaged than enrolled")]
    MoreEngagedThanEnrolled,
    #[msg("More engaged than the seats paid for")]
    MoreEngagedThanSeats,
    #[msg("A root is given exactly when someone is engaged")]
    RootDoesNotFit,
    #[msg("No one has kept the days yet")]
    NobodyEngaged,
    #[msg("This leaf is not in the root attested last")]
    NotInTheRoot,
    #[msg("Not a token account of the campaign's mint owned by her reward wallet")]
    NotHerTokenAccount,
    #[msg("The entrepreneurs' half is spent")]
    EntrepreneursShareSpent,
    #[msg("Not a destination")]
    NoDestination,
    #[msg("The destination is new and not active yet")]
    DestinationNotActiveYet,
    #[msg("Nothing to withdraw")]
    NothingToWithdraw,
    #[msg("Not a token account of the mint owned by the destination")]
    NotTheDestination,
    #[msg("The campaign's attestations are closed")]
    AttestationsClosed,
    #[msg("The campaign's seats are not final yet")]
    NotSettledYet,
    #[msg("No seat is unfilled, or nothing of it is left")]
    NothingToRefund,
}
