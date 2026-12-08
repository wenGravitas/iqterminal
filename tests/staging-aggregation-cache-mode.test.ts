import {describe,expect,it} from 'vitest';
import {stagingAggregationCacheModeBlockReason} from './staging-aggregation-cache-mode';

describe('staging TRev cache-mode preflight',()=>{
 it('refuses to call a preset cold when that preset is cached at another row price',()=>{
  const reason=stagingAggregationCacheModeBlockReason('cold','TR 400–250','0.05',{
   matchingSpecJobs:[{rowPrice:'0.1'}],matchingIdentityJobs:[],
  });
  expect(reason).toContain('row price(s) 0.1');
  expect(reason).toContain('refusing to call the preset cold');
 });

 it('allows a cold preset only when no row-price identity exists for its spec',()=>{
  expect(stagingAggregationCacheModeBlockReason('cold','TR 250–150','0.1',{
   matchingSpecJobs:[],matchingIdentityJobs:[],
  })).toBeNull();
 });

 it('requires the exact spec and row-price identity for a warm run',()=>{
  expect(stagingAggregationCacheModeBlockReason('warm','TR 400–250','0.05',{
   matchingSpecJobs:[{rowPrice:'0.1'}],matchingIdentityJobs:[],
  })).toContain('no persisted TR 400–250 descriptor at row price 0.05');
  expect(stagingAggregationCacheModeBlockReason('warm','TR 400–250','0.1',{
   matchingSpecJobs:[{rowPrice:'0.1'}],matchingIdentityJobs:[{rowPrice:'0.1'}],
  })).toBeNull();
 });
});
