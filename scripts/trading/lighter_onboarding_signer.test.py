"""Genuine installed pinned signer, ephemeral generated keys, no venue mutations."""
import json
import unittest
from lighter_onboarding_signer import generate_key, registration_challenge, restriction_challenge


class OnboardingSignerTests(unittest.TestCase):
    def test_official_native_generation_and_public_private_separation(self):
        key = generate_key()
        prepared = registration_challenge(**{"private_key": key["privateKey"], "public_key": key["publicKey"], "environment": "testnet", "account_index": 123, "api_key_index": 4, "nonce": 0})
        self.assertNotIn(key["privateKey"], json.dumps(prepared))
        self.assertEqual(prepared["txType"], 8)
        self.assertEqual(prepared["signatureMethod"], "personal_sign")
        self.assertIn("api key index: 0x0000000000000004", prepared["message"])
        self.assertIn("account index: 0x000000000000007b", prepared["message"])
        self.assertIn(key["publicKey"], prepared["message"])
        self.assertFalse(json.loads(prepared["txInfo"])["L1Sig"])

    def test_native_l2_signature_is_environment_scoped_but_l1_registration_text_is_not(self):
        key = generate_key()
        a = registration_challenge(key["privateKey"], key["publicKey"], "mainnet", 123, 5, 0)
        b = registration_challenge(key["privateKey"], key["publicKey"], "testnet", 123, 5, 0)
        self.assertEqual((a["chainId"], b["chainId"]), (304, 300))
        self.assertEqual(a["message"], b["message"])
        self.assertNotEqual(json.loads(a["txInfo"])["Sig"], json.loads(b["txInfo"])["Sig"])

    def test_restriction_payload_reuses_exact_official_message_and_finite_expiration(self):
        public = generate_key()["publicKey"]
        p = restriction_challenge(public, "mainnet", 123, 4, [1], [], 1800003600, 1800000000)
        self.assertEqual(p["fields"]["market_ids"], "[1]")
        self.assertIn("chainId: 0x0000000000000130", p["message"])
        self.assertIn("market ids: [1]", p["message"])
        self.assertEqual(p["fields"]["public_key"], public[2:])
        with self.assertRaises(ValueError):
            restriction_challenge(public, "mainnet", 123, 4, [], [], 1800003600, 1800000000)
        with self.assertRaises(ValueError):
            restriction_challenge(public, "mainnet", 123, 4, [1], [], 0, 1800000000)

    def test_reserved_slots_implicit_nonces_and_unknown_environments_are_refused(self):
        key = generate_key()
        for environment, slot, nonce in [("mainnet", 3, 0), ("testnet", 255, 0), ("mainnet", 4, -1), ("unknown", 4, 0)]:
            with self.assertRaises(ValueError):
                registration_challenge(key["privateKey"], key["publicKey"], environment, 123, slot, nonce)

    def test_optional_individual_ip_restrictions_use_the_official_exact_json_message(self):
        public = generate_key()["publicKey"]
        p = restriction_challenge(public, "mainnet", 123, 4, [1], ["203.0.113.7", "2001:0db8::1"], 1800003600, 1800000000)
        self.assertEqual(json.loads(p["fields"]["allowed_ips"]), ["2001:db8::1", "203.0.113.7"])
        self.assertIn('allowed ips: ["2001:db8::1","203.0.113.7"]', p["message"])
        with self.assertRaises(ValueError):
            restriction_challenge(public, "mainnet", 123, 4, [1], ["192.0.2.0/24"], 1800003600, 1800000000)
        with self.assertRaises(ValueError):
            restriction_challenge(public, "mainnet", 123, 4, list(range(17)), [], 1800003600, 1800000000)


if __name__ == "__main__":
    unittest.main()
