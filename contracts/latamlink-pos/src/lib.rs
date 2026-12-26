#![no_std]
//! One call pays a POS charge: it splits the USDC between the shop's accounts,
//! refuses to be paid twice and says which charge it was, so no memo is needed.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, xdr::ToXdr, Address, BytesN, Env, Vec,
};

const BPS: i128 = 10_000;
const MAX_SHARES: u32 = 10;
const DAY: u32 = 17_280; // ledgers

#[contracttype]
#[derive(Clone)]
pub struct Share {
    pub to: Address,
    pub bps: u32,
}

/// Everything the customer agrees to. Its hash is the charge id, so changing
/// the amount, the shop or the expiration gives a different charge.
#[contracttype]
#[derive(Clone)]
pub struct Charge {
    pub merchant: Address,
    pub amount: i128,
    pub expires_at: u64,
    pub nonce: BytesN<16>,
}

#[contracttype]
enum Key {
    Usdc,
    Treasury,
    FeeBps,
    Shares(Address),
    Closed(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidShares = 2,
    Expired = 3,
    AlreadyClosed = 4,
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
            panic_with_error!(&env, Error::InvalidShares);
        }
        let store = env.storage().instance();
        store.set(&Key::Usdc, &usdc);
        store.set(&Key::Treasury, &treasury);
        store.set(&Key::FeeBps, &fee_bps);
    }

    /// Who gets what on every sale. Only the shop can change it. Empty: no split.
    pub fn set_shares(env: Env, merchant: Address, shares: Vec<Share>) -> Result<(), Error> {
        merchant.require_auth();
        let mut total = 0u32;
        for s in shares.iter() {
            if s.bps == 0 || s.bps > BPS as u32 {
                return Err(Error::InvalidShares);
            }
            total += s.bps;
        }
        if shares.len() > MAX_SHARES || (!shares.is_empty() && total != BPS as u32) {
            return Err(Error::InvalidShares);
        }
        let key = Key::Shares(merchant);
        env.storage().persistent().set(&key, &shares);
        env.storage().persistent().extend_ttl(&key, 30 * DAY, 90 * DAY);
        Ok(())
    }

    pub fn charge_id(env: Env, charge: Charge) -> BytesN<32> {
        env.crypto().sha256(&charge.to_xdr(&env)).to_bytes()
    }

    pub fn is_closed(env: Env, charge_id: BytesN<32>) -> bool {
        env.storage().temporary().has(&Key::Closed(charge_id))
    }

    /// The shop cancels the charge: its QR stops working on the network too.
    pub fn cancel(env: Env, charge: Charge) -> Result<(), Error> {
        charge.merchant.require_auth();
        close(&env, &charge)?;
        Ok(())
    }

    pub fn pay(env: Env, payer: Address, charge: Charge) -> Result<BytesN<32>, Error> {
        payer.require_auth();
        if charge.amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let charge_id = close(&env, &charge)?;

        let store = env.storage().instance();
        let usdc = TokenClient::new(&env, &store.get::<_, Address>(&Key::Usdc).unwrap());
        let treasury: Address = store.get(&Key::Treasury).unwrap();
        let fee_bps: u32 = store.get(&Key::FeeBps).unwrap();
        let shares: Vec<Share> =
            env.storage().persistent().get(&Key::Shares(charge.merchant.clone())).unwrap_or(Vec::new(&env));

        // Only third parties pay the fee here. The shop pays its own on withdrawal,
        // and also receives what is lost to rounding.
        let (mut fee, mut left) = (0i128, charge.amount);
        for s in shares.iter() {
            if s.to == charge.merchant {
                continue;
            }
            let gross = charge.amount * s.bps as i128 / BPS;
            let cut = gross * fee_bps as i128 / BPS;
            if gross - cut > 0 {
                usdc.transfer(&payer, &s.to, &(gross - cut));
            }
            fee += cut;
            left -= gross;
        }
        if left > 0 {
            usdc.transfer(&payer, &charge.merchant, &left);
        }
        if fee > 0 {
            usdc.transfer(&payer, &treasury, &fee);
        }
        ChargePaid { charge_id: charge_id.clone(), merchant: charge.merchant, payer, amount: charge.amount, fee }
            .publish(&env);
        Ok(charge_id)
    }
}

/// A charge can be closed once, by a payment or by the shop. The mark only has to
/// outlive the charge: after it expires, nobody can pay it.
fn close(env: &Env, charge: &Charge) -> Result<BytesN<32>, Error> {
    let now = env.ledger().timestamp();
    if now >= charge.expires_at || charge.expires_at - now > 86_400 {
        return Err(Error::Expired);
    }
    let id = LatamLinkPos::charge_id(env.clone(), charge.clone());
    let key = Key::Closed(id.clone());
    let store = env.storage().temporary();
    if store.has(&key) {
        return Err(Error::AlreadyClosed);
    }
    store.set(&key, &true);
    // Ledgers close every 5 seconds or so. Doubled, in case they go faster.
    let ledgers = ((charge.expires_at - now) / 5 * 2) as u32;
    store.extend_ttl(&key, ledgers, ledgers);
    Ok(id)
}

#[cfg(test)]
mod test;
