import {readPrivateConfiguration} from './private-configuration.mjs';
/** Explicit mainnet authenticated reads. No order or account-setting mutation route. */
import {createLighterReadOnlyService} from './testnet-service.mjs';
const configuration=await readPrivateConfiguration(process.env.IQ_TRADING_LIGHTER_READ_ONLY_CONFIG);
const service=await createLighterReadOnlyService({configuration,
 token:process.env.IQ_TRADING_LIGHTER_READ_ONLY_TOKEN,
 origin:process.env.IQ_TRADING_LIGHTER_READ_ONLY_ORIGIN,
 port:Number(process.env.IQ_TRADING_LIGHTER_READ_ONLY_PORT??8790),
 ledgerPath:process.env.IQ_TRADING_LIGHTER_READ_ONLY_LEDGER});
process.stdout.write('Lighter mainnet authenticated read-only service listening on loopback. Order execution is disabled.\n');
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{void service.close().then(()=>process.exit(0));});
