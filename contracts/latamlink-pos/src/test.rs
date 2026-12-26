extern crate std;
use super::*;
use soroban_sdk::{testutils::{Address as _, Ledger}, token::StellarAssetClient, vec};

struct T { env: Env, pos: LatamLinkPosClient<'static>, usdc: TokenClient<'static>, shop: Address, payer: Address, treasury: Address }

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let (shop, payer, treasury) = (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    StellarAssetClient::new(&env, &asset).mint(&payer, &100_0000000);
    let id = env.register(LatamLinkPos, (&asset, &treasury, 80u32));
    T { pos: LatamLinkPosClient::new(&env, &id), usdc: TokenClient::new(&env, &asset), env, shop, payer, treasury }
}
impl T {
    fn charge(&self, amount: i128) -> Charge {
        Charge { merchant: self.shop.clone(), amount, expires_at: 1_900, nonce: BytesN::from_array(&self.env, &[7; 16]) }
    }
}

#[test]
fn splits_like_the_current_service() {
    let t = setup();
    let (supplier, savings) = (Address::generate(&t.env), Address::generate(&t.env));
    t.pos.set_shares(&t.shop, &vec![&t.env,
        Share { to: t.shop.clone(), bps: 6000 }, Share { to: supplier.clone(), bps: 3000 }, Share { to: savings.clone(), bps: 1000 }]);
    t.pos.pay(&t.payer, &t.charge(2_5000000));
    let b = |a: &Address| t.usdc.balance(a);
    assert_eq!((b(&t.shop), b(&supplier), b(&savings), b(&t.treasury)), (1_5000000, 7440000, 2480000, 80000));
    assert_eq!(b(&t.payer), 97_5000000);
}

#[test]
fn is_paid_only_once() {
    let t = setup();
    t.pos.pay(&t.payer, &t.charge(1));
    assert_eq!(t.pos.try_pay(&t.payer, &t.charge(1)), Err(Ok(Error::AlreadyClosed)));
    assert_eq!(t.usdc.balance(&t.shop), 1);
}

#[test]
fn a_changed_amount_is_another_charge() {
    let t = setup();
    let paid = t.pos.pay(&t.payer, &t.charge(1));
    assert_ne!(paid, t.pos.charge_id(&t.charge(5_0000000)));
    assert!(!t.pos.is_closed(&t.pos.charge_id(&t.charge(5_0000000))));
}

#[test]
fn a_canceled_or_expired_charge_cannot_be_paid() {
    let t = setup();
    t.pos.cancel(&t.charge(5));
    assert_eq!(t.pos.try_pay(&t.payer, &t.charge(5)), Err(Ok(Error::AlreadyClosed)));
    t.env.ledger().set_timestamp(1_900);
    assert_eq!(t.pos.try_pay(&t.payer, &t.charge(6)), Err(Ok(Error::Expired)));
}

#[test]
fn rejects_shares_that_do_not_add_up() {
    let t = setup();
    let s = |bps| vec![&t.env, Share { to: t.shop.clone(), bps }];
    assert_eq!(t.pos.try_set_shares(&t.shop, &s(9999)), Err(Ok(Error::InvalidShares)));
    assert_eq!(t.pos.try_pay(&t.payer, &t.charge(0)), Err(Ok(Error::InvalidAmount)));
}
