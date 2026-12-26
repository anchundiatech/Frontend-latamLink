extern crate std;
use super::*;
use soroban_sdk::{
    testutils::{storage::Temporary as _, Address as _, Events as _, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    Event as _, IntoVal,
};

const USDC: i128 = 1_0000000;

struct T {
    env: Env,
    pos: LatamLinkPosClient<'static>,
    usdc: TokenClient<'static>,
    shop: Address,
    supplier: Address,
    savings: Address,
    payer: Address,
    treasury: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let [shop, supplier, savings, payer, treasury] =
        core::array::from_fn(|_| Address::generate(&env));
    StellarAssetClient::new(&env, &asset).mint(&payer, &(100 * USDC));
    let id = env.register(LatamLinkPos, (&asset, &treasury, 80u32));
    T {
        pos: LatamLinkPosClient::new(&env, &id),
        usdc: TokenClient::new(&env, &asset),
        env,
        shop,
        supplier,
        savings,
        payer,
        treasury,
    }
}

impl T {
    fn charge(&self, amount: i128, shares: &[(&Address, u32)]) -> Charge {
        let mut list = Vec::new(&self.env);
        for (to, bps) in shares {
            list.push_back(Share { to: (*to).clone(), bps: *bps });
        }
        Charge {
            merchant: self.shop.clone(),
            amount,
            shares: list,
            expires_at: 1_900,
            nonce: BytesN::from_array(&self.env, &[7; 16]),
        }
    }
    fn split(&self, amount: i128) -> Charge {
        self.charge(amount, &[(&self.shop, 6000), (&self.supplier, 3000), (&self.savings, 1000)])
    }
    fn pay_error(&self, charge: &Charge) -> Error {
        self.pos.try_pay(&self.payer, charge).unwrap_err().unwrap()
    }
    /// shop, supplier, savings, treasury
    fn balances(&self) -> [i128; 4] {
        [&self.shop, &self.supplier, &self.savings, &self.treasury].map(|a| self.usdc.balance(a))
    }
}

#[test]
fn without_a_split_the_merchant_gets_everything() {
    let t = setup();
    t.pos.pay(&t.payer, &t.charge(2 * USDC, &[]));
    assert_eq!(t.balances(), [2 * USDC, 0, 0, 0]);
    assert_eq!(t.usdc.balance(&t.payer), 98 * USDC);
}

#[test]
fn splits_the_payment_and_only_third_parties_pay_the_fee() {
    let t = setup();
    t.pos.pay(&t.payer, &t.split(2_5000000));
    assert_eq!(t.balances(), [1_5000000, 7440000, 2480000, 80000]);
}

// Same case as backend/tests/stellarContract.test.ts: both must always agree.
#[test]
fn rounding_goes_to_the_first_share_and_nothing_is_lost() {
    let t = setup();
    t.pos.pay(&t.payer, &t.charge(1_0000001, &[(&t.supplier, 3300), (&t.savings, 3300), (&t.shop, 3400)]));
    assert_eq!(t.balances(), [3400000, 3273600, 3273600, 52801]);
    assert_eq!(t.usdc.balance(&t.payer), 100 * USDC - 1_0000001);
}

#[test]
fn a_charge_is_paid_only_once() {
    let t = setup();
    let id = t.pos.pay(&t.payer, &t.split(USDC));
    assert!(t.pos.is_paid(&id));
    let before = t.balances();
    assert_eq!(t.pay_error(&t.split(USDC)), Error::AlreadyPaid);
    assert_eq!(t.balances(), before);
}

#[test]
fn the_paid_mark_outlives_the_charge() {
    let t = setup();
    let id = t.pos.pay(&t.payer, &t.split(USDC));
    let ttl = t.env.as_contract(&t.pos.address, || {
        t.env.storage().temporary().get_ttl(&Key::Paid(id))
    });
    assert!(ttl >= 900);
}

#[test]
fn changing_anything_gives_another_charge() {
    let t = setup();
    let paid = t.pos.pay(&t.payer, &t.split(USDC));
    let mut other = std::vec![t.split(2 * USDC), t.charge(USDC, &[])];
    other.push(Charge { merchant: t.supplier.clone(), ..t.split(USDC) });
    other.push(Charge { expires_at: 1_901, ..t.split(USDC) });
    other.push(Charge { nonce: BytesN::from_array(&t.env, &[8; 16]), ..t.split(USDC) });
    for charge in other {
        let id = t.pos.charge_id(&charge);
        assert_ne!(id, paid);
        assert!(!t.pos.is_paid(&id));
    }
}

#[test]
fn an_expired_charge_cannot_be_paid() {
    let t = setup();
    t.env.ledger().set_timestamp(1_899);
    t.pos.pay(&t.payer, &t.charge(1, &[]));
    t.env.ledger().set_timestamp(1_900);
    assert_eq!(t.pay_error(&t.charge(2, &[])), Error::Expired);
    let far = Charge { expires_at: 1_900 + MAX_LIFETIME + 1, ..t.charge(3, &[]) };
    assert_eq!(t.pay_error(&far), Error::Expired);
}

#[test]
fn rejects_invalid_amounts_and_splits() {
    let t = setup();
    for amount in [0, -1] {
        assert_eq!(t.pay_error(&t.charge(amount, &[])), Error::InvalidAmount);
    }
    let many = [(&t.supplier, 1000); 10];
    let mut eleven = many.to_vec();
    eleven.push((&t.shop, 1));
    let cases: [&[(&Address, u32)]; 5] = [
        &[(&t.shop, 9_999)],
        &[(&t.shop, 10_001)],
        &[(&t.shop, 10_000), (&t.supplier, 0)],
        &[(&t.shop, u32::MAX), (&t.supplier, 10_001)],
        &eleven,
    ];
    for shares in cases {
        assert_eq!(t.pay_error(&t.charge(USDC, shares)), Error::InvalidShares);
    }
    t.pos.pay(&t.payer, &t.charge(USDC, &many));
}

#[test]
fn without_enough_balance_nobody_gets_paid_and_the_charge_stays_open() {
    let t = setup();
    // The first transfers fit in the balance and the last one does not.
    let charge = t.split(101 * USDC);
    assert!(t.pos.try_pay(&t.payer, &charge).is_err());
    assert_eq!(t.balances(), [0; 4]);
    assert!(!t.pos.is_paid(&t.pos.charge_id(&charge)));
}

#[test]
fn nobody_can_pay_with_someone_elses_money() {
    let t = setup();
    let charge = t.charge(USDC, &[]);
    t.env.mock_auths(&[MockAuth {
        address: &t.supplier,
        invoke: &MockAuthInvoke {
            contract: &t.pos.address,
            fn_name: "pay",
            args: (&t.payer, &charge).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.pos.try_pay(&t.payer, &charge).is_err());
    assert_eq!(t.balances(), [0; 4]);
}

#[test]
fn announces_which_charge_was_paid() {
    let t = setup();
    let charge = t.split(USDC);
    t.pos.pay(&t.payer, &charge);
    let events = t.env.events().all().filter_by_contract(&t.pos.address);
    let expected = ChargePaid {
        charge_id: LatamLinkPos::charge_id(t.env.clone(), charge),
        merchant: t.shop.clone(),
        payer: t.payer.clone(),
        amount: USDC,
        fee: 32000,
    };
    assert_eq!(events, std::vec![expected.to_xdr(&t.env, &t.pos.address)]);
}

#[test]
#[should_panic]
fn the_fee_has_a_limit() {
    let env = Env::default();
    let a = Address::generate(&env);
    env.register(LatamLinkPos, (&a, &a, 1_001u32));
}
