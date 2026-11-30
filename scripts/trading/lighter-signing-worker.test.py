"""Bridge conformance without credentials, network or native signing."""
import asyncio
import importlib.util
import io
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("iq_lighter_bridge", Path(__file__).with_name("lighter-signing-worker.py"))
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


class BridgeConformance(unittest.TestCase):
    def execute(self, command, response_code=200, sdk_error=None, missing_response=False, profile="testnet"):
        calls = []

        class Signer:
            ORDER_TYPE_LIMIT = 0
            ORDER_TYPE_MARKET = 1
            ORDER_TYPE_STOP_LOSS = 2
            ORDER_TYPE_TAKE_PROFIT = 4
            ORDER_TYPE_STOP_LOSS_LIMIT = 3
            ORDER_TYPE_TAKE_PROFIT_LIMIT = 5
            GROUPING_TYPE_ONE_TRIGGERS_THE_OTHER = 1
            GROUPING_TYPE_ONE_TRIGGERS_A_ONE_CANCELS_THE_OTHER = 3
            ORDER_TIME_IN_FORCE_POST_ONLY = 2
            ORDER_TIME_IN_FORCE_IMMEDIATE_OR_CANCEL = 0
            ORDER_TIME_IN_FORCE_GOOD_TILL_TIME = 1
            DEFAULT_IOC_EXPIRY = 0
            DEFAULT_28_DAY_ORDER_EXPIRY = -1

            def __init__(self, **values):
                calls.append(("configure", {key: value for key, value in values.items() if key != "api_private_keys"}))

            async def create_order(self, **values):
                calls.append(("create", values))
                return None, None if missing_response else SimpleNamespace(code=response_code, tx_hash="fixture-transaction"), sdk_error

            async def create_grouped_orders(self, **values):
                calls.append(("group", {**values, "orders": [vars(order) for order in values["orders"]]}))
                return None, None if missing_response else SimpleNamespace(code=response_code, tx_hash="fixture-transaction"), sdk_error

            async def modify_order(self, **values):
                calls.append(("modify", values))
                return None, SimpleNamespace(code=response_code, tx_hash="fixture-transaction"), sdk_error

            async def close(self):
                calls.append(("close", {}))

        output = io.StringIO()
        with patch.object(bridge, "verify_install"), patch.object(bridge.time, "time", return_value=1_000), \
             patch.dict("sys.modules", {"lighter": SimpleNamespace(SignerClient=Signer), "lighter.signer_client": SimpleNamespace(CreateOrderTxReq=SimpleNamespace)}), \
             patch.dict(bridge.os.environ, {"IQ_LIGHTER_ACCOUNT_INDEX": "123", "IQ_LIGHTER_API_KEY_INDEX": "2", "IQ_LIGHTER_API_PRIVATE_KEY": "fixture-only-credential", "IQ_LIGHTER_PROFILE": profile}, clear=True), \
             patch.object(bridge.sys, "stdin", io.StringIO(json.dumps(command) + "\n")), \
             patch.object(bridge.sys, "stdout", output), patch.object(bridge.sys, "argv", ["bridge"]):
            asyncio.run(bridge.run())
        self.assertNotIn("fixture-only-credential", output.getvalue())
        return calls, json.loads(output.getvalue())

    def test_verified_stream_starts_once_and_drains_before_sdk_close(self):
        for profile in ("testnet", "mainnet-read-only"):
            with self.subTest(profile=profile):
                calls = []
                class Signer:
                    api_client = None
                    def __init__(self, **values): pass
                    async def close(self):
                        calls.append("sdk-close")
                async def verify(*args):
                    await asyncio.sleep(0)
                    return {"accountIndex":123,"apiKeyIndex":2}
                async def watch(signer, endpoint, account, key, emit):
                    calls.append("stream-start")
                    self.assertEqual((account,key), (123,2))
                    emit("connected")
                    try:
                        await asyncio.Event().wait()
                    finally:
                        await asyncio.sleep(0)
                        calls.append("stream-drained")
                commands = [{"operation":"verify","accountIndex":123,"apiKeyIndex":2}] * 2
                output = io.StringIO()
                with patch.object(bridge,"verify_install"), patch.object(bridge,"verify_key",verify), \
                     patch.dict("sys.modules", {"lighter":SimpleNamespace(SignerClient=Signer,AccountApi=lambda _:None),"lighter_account_stream":SimpleNamespace(watch_account=watch)}), \
                     patch.dict(bridge.os.environ,{"IQ_LIGHTER_PROFILE":profile,"IQ_LIGHTER_ACCOUNT_INDEX":"123","IQ_LIGHTER_API_KEY_INDEX":"2","IQ_LIGHTER_API_PRIVATE_KEY":"fixture-secret"},clear=True), \
                     patch.object(bridge.sys,"stdin",io.StringIO("".join(json.dumps(c)+"\n" for c in commands))), patch.object(bridge.sys,"stdout",output):
                    asyncio.run(bridge.run())
                self.assertEqual(calls,["stream-start","stream-drained","sdk-close"])
                rows=[json.loads(line) for line in output.getvalue().splitlines()]
                self.assertEqual(sum(row.get("code")==200 for row in rows),2)
                self.assertEqual([row for row in rows if "event" in row],[{"event":"account-invalidation","accountIndex":123,"apiKeyIndex":2,"reason":"connected"}])
                self.assertNotIn("fixture-secret",output.getvalue())

    def command(self, **changes):
        return {"operation": "place", "accountIndex": 123, "apiKeyIndex": 2, "marketId": 1, "clientOrderIndex": "123456789",
                "baseAmount": "1000", "price": "1000000", "isAsk": False, "kind": "limit", "reduceOnly": False,
                "triggerPrice": "0", "expiresAt": 2_000_000, **changes}

    def test_target_only_uses_one_native_oto_group_for_each_entry_kind_and_side(self):
        for short in (False, True):
            for kind in ("ioc", "limit", "post-only"):
                with self.subTest(short=short, kind=kind):
                    target = {"clientOrderIndex": "23", "triggerPrice": "900000" if short else "1100000", "price": "910000" if short else "1090000"}
                    calls, result = self.execute(self.command(kind=kind, isAsk=short, protection={"target": target}))
                    self.assertEqual([name for name, _ in calls], ["configure", "group", "close"])
                    group = calls[1][1]
                    self.assertEqual(group["grouping_type"], 1)
                    self.assertEqual(len(group["orders"]), 2)
                    parent, child = group["orders"]
                    self.assertEqual(child["Type"], 5)
                    self.assertEqual(child["BaseAmount"], 0)
                    self.assertEqual(child["ReduceOnly"], 1)
                    self.assertEqual(child["IsAsk"], int(not short))
                    self.assertGreater(child["OrderExpiry"], 0)
                    self.assertEqual(parent["OrderExpiry"], 0 if kind == "ioc" else child["OrderExpiry"])

    def test_attached_entry_uses_one_native_group_with_reduce_only_children(self):
        protection = {"stop": {"clientOrderIndex": "22", "triggerPrice": "990000", "price": "980000"},
                      "target": {"clientOrderIndex": "23", "triggerPrice": "1100000", "price": "1090000"}}
        calls, result = self.execute(self.command(kind="ioc", protection=protection))
        self.assertEqual([kind for kind, _ in calls], ["configure", "group", "close"])
        group = calls[1][1]
        self.assertEqual(group["grouping_type"], 3)
        self.assertEqual(group["api_key_index"], 2)
        parent, target, stop = group["orders"]
        self.assertEqual(parent["BaseAmount"], 1000)
        self.assertEqual(parent["TimeInForce"], 0)
        for child in (target, stop):
            self.assertEqual(child["BaseAmount"], 0)
            self.assertEqual(child["ReduceOnly"], 1)
            self.assertEqual(child["IsAsk"], 1)
            self.assertEqual(child["MarketIndex"], 1)
        self.assertEqual(target["ClientOrderIndex"], 23)
        self.assertEqual(stop["Type"], 3)
        self.assertEqual(result["code"], 200)
        calls, _ = self.execute(self.command(kind="ioc", protection={"stop": protection["stop"]}))
        self.assertEqual(calls[1][1]["grouping_type"], 1)
        calls, result = self.execute(self.command(kind="ioc", protection=protection), profile="mainnet-read-only")
        self.assertEqual([kind for kind, _ in calls], ["configure", "close"])
        self.assertEqual(result["code"], 403)

    def test_grouped_children_share_one_explicit_expiry_even_when_clock_advances(self):
        signer = SimpleNamespace(ORDER_TYPE_LIMIT=0, ORDER_TIME_IN_FORCE_IMMEDIATE_OR_CANCEL=0,
            ORDER_TIME_IN_FORCE_GOOD_TILL_TIME=1, ORDER_TYPE_TAKE_PROFIT_LIMIT=5,
            ORDER_TYPE_STOP_LOSS_LIMIT=3, GROUPING_TYPE_ONE_TRIGGERS_A_ONE_CANCELS_THE_OTHER=3,
            GROUPING_TYPE_ONE_TRIGGERS_THE_OTHER=1)
        protection = {"stop": {"clientOrderIndex": "22", "triggerPrice": "990000", "price": "980000"},
                      "target": {"clientOrderIndex": "23", "triggerPrice": "1100000", "price": "1090000"}}
        for children in (protection, {"stop": protection["stop"]}):
            with self.subTest(children=list(children)), patch.object(bridge.time, "time", side_effect=[1000, 1001, 1002]) as clock:
                _, orders = bridge.grouped_entry(self.command(kind="ioc", protection=children), signer, SimpleNamespace)
                self.assertEqual(orders[0].OrderExpiry, 0)
                for child in orders[1:]:
                    self.assertEqual(child.OrderExpiry, 1_000_000 + 28 * 24 * 60 * 60 * 1000)
                self.assertEqual(clock.call_count, 1)

    def test_resting_attached_parent_preserves_tif_and_matches_child_expiry(self):
        protection = {"stop": {"clientOrderIndex": "22", "triggerPrice": "990000", "price": "980000"},
                      "target": {"clientOrderIndex": "23", "triggerPrice": "1100000", "price": "1090000"}}
        for kind, tif in (("limit", 1), ("post-only", 2)):
            for children in (protection, {"stop": protection["stop"]}):
                with self.subTest(kind=kind, children=list(children)):
                    calls, result = self.execute(self.command(kind=kind, protection=children))
                    self.assertEqual([name for name, _ in calls], ["configure", "group", "close"])
                    orders = calls[1][1]["orders"]
                    self.assertEqual(orders[0]["TimeInForce"], tif)
                    self.assertEqual(orders[0]["BaseAmount"], 1000)
                    for order in orders:
                        self.assertEqual(order["OrderExpiry"], 2420200000)
                    for child in orders[1:]:
                        self.assertEqual(child["BaseAmount"], 0)
                        self.assertEqual(child["ReduceOnly"], 1)
                    self.assertEqual(result["code"], 200)

    def test_malformed_or_ambiguous_attached_entry_never_falls_back_to_unprotected_entry(self):
        stop = {"clientOrderIndex": "22", "triggerPrice": "990000", "price": "980000"}
        for changes in ({"kind": "stop-loss"}, {"reduceOnly": True}, {"protection": {}},
                        {"protection": {"stop": {**stop, "clientOrderIndex": "123456789"}}},
                        {"protection": {"stop": {**stop, "price": "4294967296"}}}):
            command = self.command(kind="ioc", protection={"stop": stop})
            command.update(changes)
            calls, result = self.execute(command)
            self.assertEqual([kind for kind, _ in calls], ["configure", "close"])
            self.assertEqual(result["code"], 400)
        calls, result = self.execute(self.command(kind="ioc", protection={"stop": stop}), missing_response=True)
        self.assertEqual([kind for kind, _ in calls], ["configure", "group", "close"])
        self.assertTrue(result["unknown"])

    def test_explicit_endpoint_chain_and_exact_integer_arguments(self):
        calls, result = self.execute(self.command())
        self.assertEqual(calls[0][1], {"url": "https://api.testnet.lighter.xyz", "account_index": 123, "chain_id": 300})
        self.assertEqual(calls[1][1]["base_amount"], 1000)
        self.assertEqual(calls[1][1]["price"], 1000000)
        self.assertEqual(result["code"], 200)

    def test_ambiguous_sdk_results_remain_unknown(self):
        for options in ({"missing_response": True}, {"sdk_error": "unclassified SDK failure"}, {"response_code": 503}):
            _, result = self.execute(self.command(), **options)
            self.assertTrue(result.get("unknown"), result)
            self.assertNotIn("transactionId", result)

    def test_explicit_venue_rejection(self):
        _, result = self.execute(self.command(), response_code=400)
        self.assertEqual(result["code"], 400)
        self.assertNotIn("transactionId", result)

    def test_expired_plan_never_calls_signer(self):
        calls, result = self.execute(self.command(expiresAt=999_999))
        self.assertEqual([kind for kind, _ in calls], ["configure", "close"])
        self.assertEqual(result["code"], 400)

    def test_other_account_or_key_never_calls_signer(self):
        for changes in ({"accountIndex": 124}, {"apiKeyIndex": 3}, {"operation": "withdraw"}):
            calls, result = self.execute(self.command(**changes))
            self.assertEqual([kind for kind, _ in calls], ["configure", "close"])
            self.assertTrue(result["unknown"])

    def test_json_preserves_exact_native_uint64_identifiers(self):
        result = bridge.exact_ids({"order_index": 18446744073709551615, "client_order_index": 123}, ("order_index", "client_order_index"))
        self.assertEqual(result["order_index"], "18446744073709551615")
        self.assertEqual(result["client_order_index"], "123")
        with self.assertRaises(RuntimeError):
            bridge.exact_ids({"order_index": 1.5}, ("order_index",))

    def test_unsupported_order_index_never_reaches_signed_native_integer(self):
        for operation in ("modify", "cancel"):
            calls, result = self.execute(self.command(operation=operation, orderIndex="18446744073709551615"))
            self.assertEqual(result["code"], 400)
            self.assertEqual([kind for kind, _ in calls], ["configure", "close"])

    def test_modification_forwards_exact_total_and_version_to_the_configured_key(self):
        calls, result = self.execute(self.command(operation="modify", orderIndex="12", baseAmount="1766", orderVersion=8))
        self.assertEqual(calls[1], ("modify", {"market_index": 1, "order_index": 12, "base_amount": 1766,
                         "price": 1000000, "trigger_price": 0, "order_version": 8, "api_key_index": 2}))
        self.assertEqual(result["code"], 200)
        for version in (None, 0, -1, True, 281474976710656):
            calls, result = self.execute(self.command(operation="modify", orderIndex="12", orderVersion=version))
            self.assertEqual(result["code"], 400)
            self.assertEqual([kind for kind, _ in calls], ["configure", "close"])

    def test_mainnet_read_only_profile_cannot_dispatch_mutations(self):
        for operation in ("place", "modify", "cancel", "withdraw", "set_api_key_restrictions"):
            calls, result = self.execute(self.command(operation=operation), profile="mainnet-read-only")
            self.assertEqual(calls[0][1], {"url": "https://mainnet.zklighter.elliot.ai", "account_index": 123, "chain_id": 304})
            self.assertEqual([kind for kind, _ in calls], ["configure", "close"])
            self.assertEqual(result["code"], 403)

    def test_unknown_profile_is_not_inferred_as_testnet_or_mainnet(self):
        with self.assertRaisesRegex(RuntimeError, "Unknown execution profile"):
            self.execute(self.command(), profile="mainnet")


class KeyVerification(unittest.IsolatedAsyncioTestCase):
    async def check(self, **changes):
        restrictions = {"market_ids": [0, 1], "series": [], "allowed_ips": [], "valid_until": 0}
        restrictions.update(changes.pop("restrictions", {}))
        key = SimpleNamespace(account_index=123, api_key_index=2, restrictions=SimpleNamespace(to_dict=lambda: restrictions))
        for name, value in changes.items():
            setattr(key, name, value)
        calls = []
        class Api:
            async def apikeys(self, **values):
                calls.append(values)
                return SimpleNamespace(code=200, api_keys=[key])
        signer = SimpleNamespace(check_client=lambda: None, create_auth_token_with_expiry=lambda *args, **kwargs: ("private-auth-token", None))
        with patch.object(bridge.time, "time", return_value=1_000):
            result = await bridge.verify_key(signer, Api(), 123, 2)
        self.assertNotIn("private-auth-token", json.dumps(result))
        self.assertEqual(calls[0]["account_index"], 123)
        self.assertEqual(calls[0]["api_key_index"], 2)
        self.assertEqual(calls[0]["authorization"], "private-auth-token")
        return result

    async def test_verifies_exact_slot_and_returns_only_public_restrictions(self):
        result = await self.check()
        self.assertEqual(result["marketIds"], [0, 1])
        self.assertEqual(result["verifiedAt"], 1_000_000)
        self.assertEqual(result["validUntil"], 0)

    async def test_rejects_wrong_slot_missing_auth_restrictions_and_expiry(self):
        for changes in ({"account_index": 124}, {"api_key_index": 3}, {"restrictions": {"valid_until": 999}}, {"restrictions": {"market_ids": [-1]}}):
            with self.assertRaises(RuntimeError):
                await self.check(**changes)
        with self.assertRaises(RuntimeError):
            await bridge.verify_key(SimpleNamespace(check_client=lambda: "mismatch"), None, 123, 2)


class ImportedCredentialProof(unittest.TestCase):
    def test_exact_owner_and_public_key_are_required_for_import_metadata(self):
        public = "a" * 80
        restrictions = SimpleNamespace(to_dict=lambda: {"market_ids": [1], "series": [], "allowed_ips": [], "valid_until": 0})
        key = SimpleNamespace(account_index=123, api_key_index=4, public_key=public, restrictions=restrictions)
        class Signer:
            def check_client(self): return None
            def create_auth_token_with_expiry(self, *args, **kwargs): return "private-auth-token", None
        class Api:
            async def apikeys(self, **kwargs): return SimpleNamespace(code=200, api_keys=[key])
            async def account(self, **kwargs): return SimpleNamespace(code=200, accounts=[SimpleNamespace(index=123,l1_address="0x" + "1" * 40)])
        proof = asyncio.run(bridge.verify_key(Signer(),Api(),123,4,expected_owner="0x" + "1" * 40,expected_public_key="0x" + public))
        self.assertEqual(proof["publicKey"], "0x" + public)
        self.assertEqual(proof["owner"], "0x" + "1" * 40)
        self.assertNotIn("private-auth-token", json.dumps(proof))
        for owner, pub in [("0x" + "2" * 40, "0x" + public),("0x" + "1" * 40,"0x" + "b" * 80)]:
            with self.assertRaises(RuntimeError):
                asyncio.run(bridge.verify_key(Signer(),Api(),123,4,expected_owner=owner,expected_public_key=pub))

    def test_import_profile_refuses_nonverification_operations_even_on_testnet(self):
        class Signer:
            api_client = None
            def __init__(self, **kwargs): pass
            async def close(self): pass
        for operation in ("place","cancel","modify","orders","activity"):
            output = io.StringIO()
            command = {"operation": operation,"accountIndex":123,"apiKeyIndex":4}
            with patch.object(bridge,"verify_install"), patch.dict("sys.modules",{"lighter":SimpleNamespace(SignerClient=Signer)}), patch.dict(bridge.os.environ,{"IQ_LIGHTER_ACCOUNT_INDEX":"123","IQ_LIGHTER_API_KEY_INDEX":"4","IQ_LIGHTER_API_PRIVATE_KEY":"fixture-only","IQ_LIGHTER_PROFILE":"testnet","IQ_LIGHTER_VERIFY_ONLY":"1"},clear=True), patch.object(bridge.sys,"stdin",io.StringIO(json.dumps(command)+"\n")), patch.object(bridge.sys,"stdout",output):
                asyncio.run(bridge.run())
            self.assertEqual(json.loads(output.getvalue())["code"],403)


if __name__ == "__main__":
    unittest.main()
