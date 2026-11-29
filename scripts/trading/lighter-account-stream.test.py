import asyncio
import importlib.util
import json
import pathlib
import unittest
spec = importlib.util.spec_from_file_location('account_stream', pathlib.Path(__file__).with_name('lighter-account-stream.py'))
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

    async def test_update_without_snapshot_or_wrong_scope_is_rejected(self):
        for channel in ('account_all:123','account_all:999'):
            class Socket:
                async def recv(self): return json.dumps({'type':'update/account_all','channel':channel})
            with self.assertRaises(ValueError):
                await stream.consume_account(Socket(), 123, lambda event: self.fail(event))


if __name__ == '__main__': unittest.main()
