import {expect,it} from 'vitest';
import {format} from '../src/trading/panel';
it('shows zero balances and negative PnL rather than treating them as unavailable',()=>{
 expect(format('0')).toBe('0');expect(format('-12.5')).toBe('-12.5');expect(format(null)).toBe('—');expect(format('NaN')).toBe('—');
});
