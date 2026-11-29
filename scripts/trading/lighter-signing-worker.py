"""Restricted JSON-lines bridge for the official testnet signer. Never prints credentials or signed payloads."""
import asyncio
import importlib.metadata
import json
import logging
import os
import platform
import sys
import time

PIN = "daf237b7e181b600c2a5fc2743c3a14731b5f2d9"
PROFILES = {"testnet": ("https://api.testnet.lighter.xyz", 300, False),
            "mainnet-read-only": ("https://mainnet.zklighter.elliot.ai", 304, True)}
logging.disable(logging.CRITICAL)


def verify_install():
    distribution = importlib.metadata.distribution("lighter-sdk")
    source = json.loads(distribution.read_text("direct_url.json") or "{}")
    if source.get("vcs_info", {}).get("commit_id") != PIN:
        raise RuntimeError("Install the pinned official Lighter SDK from lighter-requirements.txt")
    from lighter.signer_client import get_signer
    get_signer()  # Prove native library/platform compatibility before any key is loaded.


def exact_ids(row, names):
    # Python owns exact SDK integers; do not let JSON consumers round uint64 IDs.
    result = dict(row)
    for name in names:
        if name not in result:
            continue
        value = result[name]
        if type(value) is not int or value < 0 or value > 18446744073709551615:
            raise RuntimeError("Invalid native identifier")
        result[name] = str(value)
    return result


async def verify_key(signer, api, account, key_index):
    # Native CheckClient compares the configured private key's public key with
    # the exact venue account/key slot. Never return an auth token or key.
    if signer.check_client() is not None:
        raise RuntimeError("Dedicated key does not match venue account")
    token, error = signer.create_auth_token_with_expiry(60, api_key_index=key_index)
    if error or not token:
        raise RuntimeError("Read authorization failed")
    response = await api.apikeys(account_index=account, api_key_index=key_index,
                                authorization=token, _request_timeout=10.0)
    keys = response.api_keys
    if response.code != 200 or not isinstance(keys, list) or len(keys) != 1:
        raise RuntimeError("Exact authenticated key identity unavailable")
    key = keys[0]
    if key.account_index != account or key.api_key_index != key_index or key.restrictions is None:
        raise RuntimeError("Authenticated key restrictions unavailable")
    restrictions = key.restrictions.to_dict()
    markets, series, ips, expiry = (restrictions.get(name) for name in ("market_ids", "series", "allowed_ips", "valid_until"))
    if (not isinstance(markets, list) or len(markets) > 4096
            or any(type(value) is not int or value < 0 for value in markets)
            or not isinstance(series, list) or len(series) > 256
            or not isinstance(ips, list) or len(ips) > 256
            or any(not isinstance(value, str) or len(value) > 128 for value in ips)
            or type(expiry) is not int or expiry < 0 or expiry and expiry <= int(time.time())):
        raise RuntimeError("Invalid or expired dedicated key restrictions")
    for item in series:
        if (not isinstance(item, dict) or type(item.get("creator_account_index")) is not int
                or item["creator_account_index"] < 0 or not isinstance(item.get("tag"), str) or len(item["tag"]) > 128):
            raise RuntimeError("Invalid market series restriction")
    return {"accountIndex": account, "apiKeyIndex": key_index, "verifiedAt": int(time.time() * 1000),
            "marketIds": markets, "series": series, "allowedIps": ips, "validUntil": expiry}


async def run():
    verify_install()
    if "--check-install" in sys.argv:
        print(json.dumps({"sdk_commit": PIN, "platform": platform.system(), "architecture": platform.machine(), "native_signer_loaded": True}))
        return
    import lighter
    profile = os.environ.get("IQ_LIGHTER_PROFILE", "testnet")
    if profile not in PROFILES:
        raise RuntimeError("Unknown execution profile")
    endpoint, chain_id, read_only = PROFILES[profile]
    account = int(os.environ["IQ_LIGHTER_ACCOUNT_INDEX"])
    key_index = int(os.environ["IQ_LIGHTER_API_KEY_INDEX"])
    if account < 0 or key_index < 2 or key_index > 254:
        raise RuntimeError("Invalid dedicated testnet key scope")
    # The endpoint and chain ID are deliberately inseparable; do not infer from hostname.
    signer = lighter.SignerClient(url=endpoint, account_index=account,
                                  api_private_keys={key_index: os.environ["IQ_LIGHTER_API_PRIVATE_KEY"]}, chain_id=chain_id)
    os.environ.pop("IQ_LIGHTER_API_PRIVATE_KEY", None)
    try:
        while True:
            line = await asyncio.to_thread(sys.stdin.readline)
            if not line:
                break
            try:
                command = json.loads(line)
                if command.get("accountIndex") != account or command.get("apiKeyIndex") != key_index:
                    raise ValueError("Signer account scope mismatch")
                operation = command.get("operation")
                if read_only and operation not in ("verify", "orders", "history", "activity"):
                    print(json.dumps({"code": 403, "message": "Mainnet profile permits authenticated reads only"}), flush=True)
                    continue
                if operation == "verify":
                    result = await verify_key(signer, lighter.AccountApi(signer.api_client), account, key_index)
                    print(json.dumps({"code": 200, "verification": result}), flush=True)
                    continue
                if operation == "activity":
                    token, error = signer.create_auth_token_with_expiry(60, api_key_index=key_index)
                    if error:
                        raise RuntimeError("Read authorization failed")
                    history, trades = await asyncio.gather(
                        signer.order_api.account_inactive_orders(authorization=token, account_index=account, limit=100, _request_timeout=8.0),
                        signer.order_api.trades(authorization=token, account_index=account, sort_by="timestamp", sort_dir="desc", limit=100, aggregate=False, _request_timeout=8.0))
                    if history.code != 200 or trades.code != 200:
                        raise RuntimeError("Recent activity unavailable")
                    print(json.dumps({"code": 200, "orders": [exact_ids(order.to_dict(), ("order_index", "client_order_index")) for order in history.orders],
                        "trades": [exact_ids(trade.to_dict(), ("trade_id", "ask_id", "bid_id")) for trade in trades.trades],
                        "nextCursor": history.next_cursor, "fillsCursor": trades.next_cursor}), flush=True)
                    continue
                if operation in ("orders", "history"):
                    token, error = signer.create_auth_token_with_expiry(60, api_key_index=key_index)
                    if error:
                        raise RuntimeError("Read authorization failed")
                    result = await signer.order_api.account_active_orders(authorization=token, account_index=account) if operation == "orders" else await signer.order_api.account_inactive_orders(authorization=token, account_index=account, limit=100)
                    limits = await lighter.AccountApi(signer.api_client).account_limits(authorization=token, account_index=account) if operation == "orders" else None
                    print(json.dumps({"code": result.code, "nextCursor": getattr(result, "next_cursor", None), "orders": [exact_ids(order.to_dict(), ("order_index", "client_order_index")) for order in result.orders], "limits": {"user_tier_name": limits.user_tier_name,
                        "current_maker_fee_tick": limits.current_maker_fee_tick, "current_taker_fee_tick": limits.current_taker_fee_tick} if limits else None}), flush=True)
                    continue
                if operation not in ("place", "modify", "cancel"):
                    raise ValueError("Only order placement, modification, cancellation and scoped reads are allowed")
                if operation != "cancel" and (not isinstance(command.get("expiresAt"), (int, float)) or command["expiresAt"] <= time.time() * 1000):
                    print(json.dumps({"code": 400, "message": "Plan expired before native signing"}), flush=True)
                    continue
                if operation in ("modify", "cancel"):
                    order_index = command.get("orderIndex")
                    if (not isinstance(order_index, str) or not order_index.isascii() or not order_index.isdecimal()
                            or len(order_index) > 19 or int(order_index) > 9223372036854775807):
                        print(json.dumps({"code": 400, "message": "Native order ID exceeds verified signer range"}), flush=True)
                        continue
                market = int(command["marketId"])
                if operation == "cancel":
                    _, response, error = await signer.cancel_order(market_index=market, order_index=int(command["orderIndex"]))
                elif operation == "modify":
                    _, response, error = await signer.modify_order(market_index=market, order_index=int(command["orderIndex"]),
                        base_amount=int(command["baseAmount"]), price=int(command["price"]), trigger_price=int(command.get("triggerPrice", "0")))
                else:
                    kind = command["kind"]
                    types = {"limit": signer.ORDER_TYPE_LIMIT, "post-only": signer.ORDER_TYPE_LIMIT,
                             "ioc": signer.ORDER_TYPE_MARKET, "stop-loss": signer.ORDER_TYPE_STOP_LOSS, "take-profit": signer.ORDER_TYPE_TAKE_PROFIT}
                    tif = signer.ORDER_TIME_IN_FORCE_POST_ONLY if kind == "post-only" else signer.ORDER_TIME_IN_FORCE_IMMEDIATE_OR_CANCEL if kind == "ioc" else signer.ORDER_TIME_IN_FORCE_GOOD_TILL_TIME
                    _, response, error = await signer.create_order(market_index=market, client_order_index=int(command["clientOrderIndex"]),
                        base_amount=int(command["baseAmount"]), price=int(command["price"]), is_ask=command["isAsk"],
                        order_type=types[kind], time_in_force=tif, reduce_only=command["reduceOnly"], trigger_price=int(command.get("triggerPrice", "0")),
                        order_expiry=signer.DEFAULT_IOC_EXPIRY if kind == "ioc" else signer.DEFAULT_28_DAY_ORDER_EXPIRY)
                # The SDK serializes nonces under the sole configured key. Never retry here.
                # Missing/contradictory SDK results and server failures do not prove
                # rejection. Keep the durable reservation until reconciliation.
                code = getattr(response, "code", None)
                if error or not isinstance(code, int) or code >= 500 or code < 200:
                    print(json.dumps({"unknown": True, "message": "Signer outcome uncertain; reconcile before another entry"}), flush=True)
                elif code == 200:
                    transaction_id = getattr(response, "tx_hash", None)
                    if not isinstance(transaction_id, str) or not transaction_id:
                        print(json.dumps({"unknown": True, "message": "Submission acknowledgment missing; reconcile before another entry"}), flush=True)
                    else:
                        print(json.dumps({"code": code, "transactionId": transaction_id,
                                          "message": "Transaction submitted; execution not confirmed"}), flush=True)
                else:
                    print(json.dumps({"code": code, "message": "Venue rejected transaction"}), flush=True)
            except Exception:
                # A transport failure may follow venue acceptance. The caller persists unknown.
                print(json.dumps({"unknown": True, "message": "Signer operation uncertain; reconcile before any further entry"}), flush=True)
    finally:
        await signer.close()


if __name__ == "__main__":
    try:
        asyncio.run(run())
    except Exception:
        print(json.dumps({"unknown": True, "message": "Pinned native signer unavailable or invalid testnet credential scope"}), flush=True)
        sys.exit(1)
