import asyncio
import importlib.util
import json
import pathlib
import unittest
spec = importlib.util.spec_from_file_location('account_stream', pathlib.Path(__file__).with_name('lighter_account_stream.py'))
stream = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stream)


class StreamTests(unittest.IsolatedAsyncioTestCase):
    async def test_scoped_snapshot_updates_and_heartbeat_emit_no_financial_or_auth_data(self):
        class Socket:
            sent = []
            messages = [{'type':'connected'}, {'type':'ping'}, {'type':'subscribed/account_all','channel':'account_all:123','positions':{'private':'value'}}, {'type':'update/account_all','channel':'account_all:123','token':'never-forward'}]
            async def recv(self):
                if not self.messages:
                    raise asyncio.CancelledError()
                return json.dumps(self.messages.pop(0))
            async def send(self, value): self.sent.append(json.loads(value))
        socket = Socket()
        events = []
        with self.assertRaises(asyncio.CancelledError):
            await stream.consume_account(socket, 123, events.append)
        self.assertEqual(events, ['connected','changed'])
        self.assertEqual(socket.sent, [{'type':'subscribe','channel':'account_all/123'},{'type':'pong'}])

    async def test_order_channel_uses_private_subscription_auth_and_only_invalidates(self):
        class Socket:
            sent = []
            messages = [{'type':'connected'}, {'type':'update/account_all_orders','channel':'account_all_orders:123','orders':{'1':[{'private':'order'}]}}]
            async def recv(self):
                if not self.messages: raise asyncio.CancelledError()
                return json.dumps(self.messages.pop(0))
            async def send(self, value): self.sent.append(json.loads(value))
        socket = Socket()
        events = []
        with self.assertRaises(asyncio.CancelledError):
            await stream.consume_account(socket,123,events.append,auth_token='private-token')
        self.assertEqual(socket.sent[-1], {'type':'subscribe','channel':'account_all_orders/123','auth':'private-token'})
        self.assertEqual(events,['changed'])
        class Wrong:
            async def recv(self): return json.dumps({'type':'update/account_all_orders','channel':'account_all_orders:999'})
        with self.assertRaises(ValueError):
            await stream.consume_account(Wrong(),123,events.append,auth_token='private-token')

    async def test_update_without_snapshot_or_wrong_scope_is_rejected(self):
        for channel in ('account_all:123','account_all:999'):
            class Socket:
                async def recv(self): return json.dumps({'type':'update/account_all','channel':channel})
            with self.assertRaises(ValueError):
                await stream.consume_account(Socket(), 123, lambda event: self.fail(event))

    async def test_reconnect_uses_private_auth_backoff_and_drains_socket_on_cancel(self):
        events, delays, configs, exits = [], [], [], []
        class Signer:
            def create_auth_token_with_expiry(self, ttl, api_key_index):
                self_args = (ttl, api_key_index)
                assert self_args == (60, 2)
                return 'private-token', None
        class Socket:
            messages = [{'type':'connected'}, {'type':'subscribed/account_all','channel':'account_all:123'}]
            async def recv(self):
                if not self.messages: raise asyncio.CancelledError()
                return json.dumps(self.messages.pop(0))
            async def send(self, value): pass
        class Context:
            def __init__(self, fail): self.fail = fail
            async def __aenter__(self):
                if self.fail: raise OSError('must-not-be-emitted')
                return Socket()
            async def __aexit__(self, *args): exits.append(True)
        def connect(url, **options):
            configs.append((url, options))
            return Context(len(configs) == 1)
        async def sleep(delay): delays.append(delay)
        with self.assertRaises(asyncio.CancelledError):
            await stream.watch_account(Signer(), 'https://api.testnet.lighter.xyz', 123, 2, events.append, connect, sleep)
        self.assertEqual(events, ['disconnected','connected'])
        self.assertEqual(delays, [1])
        self.assertEqual(exits, [True])
        self.assertEqual(configs[0][0], 'wss://api.testnet.lighter.xyz/stream')
        self.assertEqual(configs[0][1]['additional_headers'], {'Authorization':'private-token'})
        self.assertEqual(configs[0][1]['max_queue'], 16)

    async def test_burst_coalesces_but_final_dirty_event_is_flushed_on_idle(self):
        clock = [0]
        events = []
        class Socket:
            rows = [(0, {'type':'subscribed/account_all','channel':'account_all:123'}),
                    (0, {'type':'update/account_all','channel':'account_all:123'}),
                    (.1, {'type':'update/account_all','channel':'account_all:123'}), (1.2, None)]
            async def recv(self):
                if not self.rows: raise asyncio.CancelledError()
                clock[0], message = self.rows.pop(0)
                if message is None: raise asyncio.TimeoutError()
                return json.dumps(message)
        with self.assertRaises(asyncio.CancelledError):
            await stream.consume_account(Socket(), 123, events.append, lambda:clock[0])
        self.assertEqual(events, ['connected','changed','changed'])


if __name__ == '__main__': unittest.main()
