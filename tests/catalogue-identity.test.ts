import {afterEach,expect,it,vi} from 'vitest';
import {CatalogueService,type CatalogueUpdate} from '../src/feed/catalogue';
import {publicJSON} from '../src/feed/public-request';
vi.mock('../src/feed/public-request',()=>({publicJSON:vi.fn(),PublicDataError:class extends Error{retryAfter=0}}));
const metadata={order_books:[{market_id:0,market_type:'perp',symbol:'ETH',status:'active',supported_size_decimals:3,supported_price_decimals:2}]};
afterEach(()=>{vi.useRealTimers();vi.resetAllMocks();});
it('requires completed discovery and returns current precision without trusting saved display text',async()=>{
 let finish!:(value:unknown)=>void;vi.mocked(publicJSON).mockReturnValue(new Promise(resolve=>{finish=resolve}));
 const updates:CatalogueUpdate[]=[];const service=new CatalogueService(update=>updates.push(update));
 service.load('lighter:all');expect(publicJSON).toHaveBeenCalledTimes(1);
 finish(metadata);await vi.waitFor(()=>expect(updates.at(-1)?.state).toBe('ready'));
 const saved={...updates.at(-1)!.rows[0],name:'old display',tickSize:1};
 expect(service.resolve(saved)).toMatchObject({name:'ETH',tickSize:.01});
 expect(service.resolve({...saved,base:'BTC'})).toBeNull();
 expect(service.resolve({...saved,quote:'USDC'})).toBeNull();
 expect(service.resolve({...saved,quantityUnit:'contracts'})).toBeNull();
 expect(service.resolve({...saved,deployer:'other'})).toBeNull();
 expect(service.resolve({...saved,product:'spot'})).toBeNull();
 const resolved=service.resolve(saved)!;resolved.base='BTC';expect(service.resolve(saved)?.base).toBe('ETH');
});
it('does not authorize expired discovery or an inactive replacement',async()=>{
 vi.useFakeTimers();vi.setSystemTime(1_800_000_000_000);vi.mocked(publicJSON).mockResolvedValue(metadata);
 const updates:CatalogueUpdate[]=[];const service=new CatalogueService(update=>updates.push(update));service.load('lighter:all');
 await vi.advanceTimersByTimeAsync(0);const saved=updates.at(-1)!.rows[0];expect(service.resolve(saved)).not.toBeNull();
 vi.advanceTimersByTime(15*60_000+1);expect(service.resolve(saved)).toBeNull();
 vi.mocked(publicJSON).mockResolvedValue({order_books:[]});service.load('lighter:all');await vi.advanceTimersByTimeAsync(0);
 expect(service.resolve(saved)).toBeNull();
});

it('refreshes active source metadata before proof expiry without changing idle picker caching or overlapping jobs',async()=>{
 vi.useFakeTimers();vi.setSystemTime(1_800_000_000_000);vi.mocked(publicJSON).mockResolvedValue(metadata);const updates:CatalogueUpdate[]=[],service=new CatalogueService(update=>updates.push(update));service.load('lighter:all');await vi.advanceTimersByTimeAsync(0);const saved=updates.at(-1)!.rows[0];
 vi.advanceTimersByTime(10*60_000);service.load('lighter:all');expect(publicJSON).toHaveBeenCalledTimes(1);expect(service.resolve(saved)).not.toBeNull();
 service.load('lighter:all',true);for(let n=0;n<10;n++)service.load('lighter:all',true);expect(publicJSON).toHaveBeenCalledTimes(2);await vi.advanceTimersByTimeAsync(0);vi.advanceTimersByTime(5*60_000+1);expect(service.resolve(saved)).not.toBeNull();expect(vi.getTimerCount()).toBe(0);
});
