"""Offline-only helpers around the pinned official native signer.

These functions are internal local-service IPC building blocks, never HTTP
handlers. Generated private keys must go straight into the encrypted vault.
No L1 private key is accepted. No transaction or restriction is submitted here.
"""
import base64
import importlib
import ipaddress
import json
import re

PROFILES = {"mainnet": (304, "https://mainnet.zklighter.elliot.ai"),
            "testnet": (300, "https://api.testnet.lighter.xyz")}


def checked_scope(environment, account_index, api_key_index):
    if environment not in PROFILES or type(account_index) is not int or not 0 <= account_index <= 9007199254740991:
        raise ValueError("Unsupported Lighter authorization account or environment")
    if type(api_key_index) is not int or not 4 <= api_key_index <= 254:
        raise ValueError("Use a dedicated Lighter API-key slot 4–254")
    return PROFILES[environment]


def native():
    importlib.import_module("lighter-signing-worker").verify_install()
    from lighter.signer_client import get_signer
    return get_signer()


def generate_key():
    native()
    from lighter.signer_client import create_api_key
    private_key, public_key, error = create_api_key()
    if error:
        raise RuntimeError("Official Lighter key generation failed")
    if not all(isinstance(k, str) and re.fullmatch(r"0x[0-9a-fA-F]{80}", k) for k in (private_key, public_key)):
        raise RuntimeError("Invalid official native keypair")
    return {"privateKey": private_key, "publicKey": public_key.lower()}


def registration_challenge(private_key, public_key, environment, account_index, api_key_index, nonce):
    chain_id, _ = checked_scope(environment, account_index, api_key_index)
    if type(nonce) is not int or not 0 <= nonce <= 9007199254740991:
        raise ValueError("Registration requires an explicit authoritative nonce")
    if not all(isinstance(k, str) and re.fullmatch(r"0x[0-9a-fA-F]{80}", k) for k in (private_key, public_key)):
        raise ValueError("Invalid native API keypair")
    from lighter.signer_client import decode_and_free
    signer = native()
    # Empty URL plus explicit nonce: the native signer must perform no RPC.
    error = decode_and_free(signer.CreateClient(b"", private_key.encode(), chain_id, api_key_index, account_index))
    if error:
        raise RuntimeError("Unable to initialize the scoped official signer")
    result = signer.SignChangePubKey(public_key.encode(), 0, nonce, api_key_index, account_index)
    error = decode_and_free(result.err)
    info = decode_and_free(result.txInfo)
    message = decode_and_free(result.messageToSign)
    tx_hash = decode_and_free(result.txHash)
    if error:
        raise RuntimeError("Unable to prepare Lighter key registration")
    tx = json.loads(info)
    if result.txType != 8 or tx.get("AccountIndex") != account_index or tx.get("ApiKeyIndex") != api_key_index or tx.get("Nonce") != nonce or base64.b64decode(tx.get("PubKey", ""), validate=True).hex() != public_key[2:].lower():
        raise RuntimeError("Official registration transaction scope mismatch")
    if not isinstance(message, str) or not message.startswith("Register Lighter Account\n\n") or len(message) > 4096:
        raise RuntimeError("Official registration authorization unavailable")
    return {"environment": environment, "chainId": chain_id, "accountIndex": account_index,
            "apiKeyIndex": api_key_index, "publicKey": public_key.lower(),
            "txType": result.txType, "txInfo": info, "txHash": tx_hash,
            "message": message, "signatureMethod": "personal_sign"}


def restriction_challenge(public_key, environment, account_index, api_key_index, market_ids, allowed_ips, valid_until, timestamp):
    chain_id, _ = checked_scope(environment, account_index, api_key_index)
    if not isinstance(public_key, str) or not re.fullmatch(r"0x[0-9a-fA-F]{80}", public_key):
        raise ValueError("Invalid native public key")
    if not isinstance(market_ids, list) or not 1 <= len(market_ids) <= 16 or any(type(m) is not int or not 0 <= m < 2048 for m in market_ids) or len(set(market_ids)) != len(market_ids):
        raise ValueError("Choose an explicit supported perpetual market whitelist")
    if not isinstance(allowed_ips, list) or len(allowed_ips) > 16 or any(not isinstance(ip, str) or len(ip) > 45 or '%' in ip for ip in allowed_ips):
        raise ValueError('Choose at most 16 individual IP addresses')
    ips = sorted(str(ipaddress.ip_address(ip)) for ip in allowed_ips)
    if len(set(ips)) != len(ips):
        raise ValueError('Duplicate IP restrictions are ambiguous')
    if type(timestamp) is not int or timestamp < 1 or type(valid_until) is not int or not timestamp < valid_until <= timestamp + 180 * 86400:
        raise ValueError("Choose a finite expiration no later than 180 days")
    native()
    from lighter.signer_client import api_key_restrictions_json, build_api_key_restrictions_message
    markets = api_key_restrictions_json(market_ids)
    ip_json = api_key_restrictions_json(ips)
    fields = {"account_index": account_index, "api_key_index": api_key_index,
              "public_key": public_key[2:].lower(), "market_ids": markets, "series": "[]",
              "allowed_ips": ip_json, "valid_until": valid_until, "timestamp": timestamp}
    message = build_api_key_restrictions_message(account_index, api_key_index, fields["public_key"], markets, "[]", ip_json, valid_until, timestamp, chain_id)
    return {"environment": environment, "chainId": chain_id, "fields": fields,
            "message": message, "signatureMethod": "personal_sign"}


def offline_command(command):
    if not isinstance(command, dict) or set(command) != {"operation", "params"} or not isinstance(command["params"], dict):
        raise ValueError("Invalid offline authorization request")
    operation, params = command["operation"], command["params"]
    fields = {"generate": set(),
              "registration": {"private_key", "public_key", "environment", "account_index", "api_key_index", "nonce"},
              "restrictions": {"public_key", "environment", "account_index", "api_key_index", "market_ids", "allowed_ips", "valid_until", "timestamp"}}
    if operation not in fields or set(params) != fields[operation]:
        raise ValueError("Unsupported offline authorization operation")
    return {"generate": generate_key, "registration": registration_challenge,
            "restrictions": restriction_challenge}[operation](**params)


if __name__ == "__main__":
    import sys
    try:
        if sys.argv[1:] != ["--offline-onboarding"]:
            raise ValueError("Internal offline authorization profile required")
        raw = sys.stdin.buffer.read(16385)
        if len(raw) > 16384:
            raise ValueError("Authorization request exceeds bound")
        result = offline_command(json.loads(raw))
        sys.stdout.write(json.dumps({"ok": True, "result": result}) + "\n")
    except Exception:
        # No exception text, request body, key material or SDK diagnostics escape.
        sys.stdout.write('{"ok":false,"error":"Native authorization preparation failed"}\n')
        sys.exit(1)
