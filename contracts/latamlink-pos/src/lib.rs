#![no_std]
//! One call pays a POS charge: it splits the USDC between the shop's accounts,
//! refuses to be paid twice and says which charge it was, so no memo is needed.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, xdr::ToXdr, Address, BytesN, Env, Vec,
};

const BPS: i128 = 10_000;
const MAX_SHARES: u32 = 10;
const MAX_LIFETIME: u64 = 86_400; // seconds

#[contracttype]
#[derive(Clone)]
pub struct Share {
    pub to: Address,
    pub bps: u32,
}

/// Everything the customer agrees to. Its hash is the charge id, so changing the
/// amount, the shop, the split or the expiration gives a different charge.
#[contracttype]
#[derive(Clone)]
pub struct Charge {
    pub merchant: Address,
    pub amount: i128,
    /// Who gets what. Empty: everything goes to the merchant.
    pub shares: Vec<Share>,
    pub expires_at: u64,
    pub nonce: BytesN<16>,
}

#[contracttype]
enum Key {
    Usdc,
    Treasury,
    FeeBps,
    Paid(BytesN<32>),
}

// The token contract has its own errors, numbered from 1. These start higher so
// a failed payment tells which of the two rejected it.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 101,
    InvalidShares = 102,
    Expired = 103,
    AlreadyPaid = 104,
    InvalidFee = 105,
}

#[contractevent]
pub struct ChargePaid {
    #[topic]
    pub charge_id: BytesN<32>,
    #[topic]
    pub merchant: Address,
    pub payer: Address,
    pub amount: i128,
    pub fee: i128,
}

#[contract]
pub struct LatamLinkPos;

#[contractimpl]
impl LatamLinkPos {
    pub fn __constructor(env: Env, usdc: Address, treasury: Address, fee_bps: u32) {
        if fee_bps > 1_000 {
            panic_with_error!(&env, Error::InvalidFee);
        }
        let store = env.storage().instance();
        store.set(&Key::Usdc, &usdc);
        store.set(&Key::Treasury, &treasury);
        store.set(&Key::FeeBps, &fee_bps);
    }

    pub fn charge_id(env: Env, charge: Charge) -> BytesN<32> {
        env.crypto().sha256(&charge.to_xdr(&env)).to_bytes()
    }

    pub fn is_paid(env: Env, charge_id: BytesN<32>) -> bool {
        env.storage().temporary().has(&Key::Paid(charge_id))
    }

    pub fn pay(env: Env, payer: Address, charge: Charge) -> Result<BytesN<32>, Error> {
        payer.require_auth();
        if charge.amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let rounding = rounding_left(&charge)?;
        let charge_id = mark_paid(&env, &charge)?;

        let store = env.storage().instance();
        let usdc = TokenClient::new(&env, &store.get::<_, Address>(&Key::Usdc).unwrap());
        let treasury: Address = store.get(&Key::Treasury).unwrap();
        let fee_bps: u32 = store.get(&Key::FeeBps).unwrap();
        let send = |to: &Address, amount: i128| {
            if amount > 0 {
                usdc.transfer(&payer, to, &amount);
            }
        };

        let mut fee = 0i128;
        if charge.shares.is_empty() {
            send(&charge.merchant, charge.amount);
        }
        for (i, share) in charge.shares.iter().enumerate() {
            let extra = if i == 0 { rounding } else { 0 };
            let part = part_of(charge.amount, share.bps) + extra;
            // Only third parties pay the fee here: the merchant pays its own on
            // withdrawal, so every dollar pays it once.
            let cut = if share.to == charge.merchant {
                0
            } else {
                (part * fee_bps as i128 + BPS - 1) / BPS
            };
            send(&share.to, part - cut);
            fee += cut;
        }
        send(&treasury, fee);

        ChargePaid {
            charge_id: charge_id.clone(),
            merchant: charge.merchant,
            payer,
            amount: charge.amount,
            fee,
        }
        .publish(&env);
        Ok(charge_id)
    }
}

fn part_of(amount: i128, bps: u32) -> i128 {
    amount * bps as i128 / BPS
}

/// Checks the split and returns what rounding leaves out. The first share gets it.
fn rounding_left(charge: &Charge) -> Result<i128, Error> {
    if charge.shares.is_empty() {
        return Ok(0);
    }
    if charge.shares.len() > MAX_SHARES {
        return Err(Error::InvalidShares);
    }
    let (mut bps, mut left) = (0u64, charge.amount);
    for share in charge.shares.iter() {
        if share.bps == 0 {
            return Err(Error::InvalidShares);
        }
        bps += share.bps as u64;
        left -= part_of(charge.amount, share.bps);
    }
    if bps != BPS as u64 {
        return Err(Error::InvalidShares);
    }
    Ok(left)
}

/// The mark only has to outlive the charge: once it expires, nobody can pay it.
fn mark_paid(env: &Env, charge: &Charge) -> Result<BytesN<32>, Error> {
    let now = env.ledger().timestamp();
    if now >= charge.expires_at || charge.expires_at - now > MAX_LIFETIME {
        return Err(Error::Expired);
    }
    let id = LatamLinkPos::charge_id(env.clone(), charge.clone());
    let key = Key::Paid(id.clone());
    let store = env.storage().temporary();
    if store.has(&key) {
        return Err(Error::AlreadyPaid);
    }
    store.set(&key, &true);
    // One ledger per second is far faster than the network goes today.
    let ledgers = (charge.expires_at - now) as u32;
    store.extend_ttl(&key, ledgers, ledgers);
    Ok(id)
}

#[cfg(test)]
mod test;
