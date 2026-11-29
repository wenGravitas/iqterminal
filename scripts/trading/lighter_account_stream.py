"""Private authenticated invalidations only; account authority remains with REST reconciliation."""
import asyncio
import json
import time


async def consume_account(socket, account, emit, now=time.monotonic, auth_token=None):
    subscribed = False
    dirty = False
    last = float('-inf')
    while True:
        try:
            raw = await asyncio.wait_for(socket.recv(), 1)
        except asyncio.TimeoutError:
            raw = None
        if raw is not None:
            if not isinstance(raw, str) or len(raw) > 2 * 1024 * 1024:
                raise ValueError('Account stream message bound')
            message = json.loads(raw)
            kind = message.get('type')
            if kind == 'connected':
                await socket.send(json.dumps({'type': 'subscribe', 'channel': f'account_all/{account}'}))
                if auth_token:
                    await socket.send(json.dumps({'type':'subscribe','channel':f'account_all_orders/{account}','auth':auth_token}))
            elif kind == 'ping':
                await socket.send(json.dumps({'type': 'pong'}))
            elif kind in ('error', 'shutdown'):
                raise ValueError('Account stream requires reconnect')
            elif kind in ('subscribed/account_all_orders','update/account_all_orders'):
                if not auth_token or message.get('channel') != f'account_all_orders:{account}':
                    raise ValueError('Private order stream identity mismatch')
                dirty = True
            elif kind in ('subscribed/account_all', 'update/account_all'):
                if message.get('channel') != f'account_all:{account}':
                    raise ValueError('Account stream identity mismatch')
                if kind == 'subscribed/account_all':
                    subscribed = True
                    emit('connected')
                elif not subscribed:
                    raise ValueError('Account stream requires snapshot')
                else:
                    dirty = True
        if dirty and now() - last >= 1:
            emit('changed')
            dirty = False
            last = now()


async def watch_account(signer, endpoint, account, key_index, emit, connect=None, sleep=asyncio.sleep):
    if connect is None:
        from websockets.asyncio.client import connect
    url = endpoint.replace('https://', 'wss://') + '/stream'
    failures = 0
    while True:
        started = time.monotonic()
        try:
            token, error = signer.create_auth_token_with_expiry(60, api_key_index=key_index)
            if error or not token:
                raise ValueError('Private stream authorization unavailable')
            async with connect(url, additional_headers={'Authorization': token}, max_size=2*1024*1024,
                               max_queue=16, open_timeout=10, close_timeout=5, ping_interval=20, ping_timeout=20) as socket:
                await consume_account(socket, account, emit, auth_token=token)
        except asyncio.CancelledError:
            raise
        except Exception:
            emit('disconnected')
        if time.monotonic() - started >= 30:
            failures = 0
        failures = min(failures + 1, 6)
        await sleep(min(30, 2 ** (failures - 1)))
