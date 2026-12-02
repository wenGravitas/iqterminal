import type { TpoIndicatorSettings } from './tpo-settings';
type Field = { key: keyof TpoIndicatorSettings; label: string; kind: 'number' | 'checkbox' | 'color' | 'select' | 'text'; min?: number; max?: number; step?: string; options?: [string, string][] };
export const tpoSettingGroups: Array<{ title: string; fields: Field[] }> = [
  { title: 'Profile', fields: [
    { key: 'period', label: 'Profile period', kind: 'select', options: [['daily','Daily · UTC'],['weekly','Weekly · Monday UTC'],['monthly','Monthly · UTC'],['asian','Asian · Tokyo / TSE'],['london','London · LSE'],['ny','New York · NYSE']] },
    { key: 'bracketMinutes', label: 'Bracket duration (minutes)', kind: 'select', options: [['15','15'],['30','30'],['60','60']] },
    { key: 'rowTicks', label: 'Row ticks (auto or integer)', kind: 'text' },
    { key: 'tickSize', label: 'Price tick size', kind: 'number', min: .00000001, max: 1000000, step: 'any' },
    { key: 'valueAreaPercent', label: 'Value area (%)', kind: 'number', min: 1, max: 100, step: '1' },
    { key: 'showProfile', label: 'Show daily profile', kind: 'checkbox' },
  ] },
  { title: 'Appearance', fields: [
    { key: 'profileMode', label: 'Profile labels', kind: 'select', options: [['adaptive','Adaptive'],['letters','Letters'],['blocks','Blocks']] },
    { key: 'profileWidthPercent', label: 'Profile width (%)', kind: 'number', min: 5, max: 100, step: '1' },
    { key: 'profileOpacity', label: 'Profile opacity (%)', kind: 'number', min: 0, max: 100, step: '1' },
    { key: 'profileColor', label: 'Profile color', kind: 'color' },
    { key: 'profileLevelsExtend', label: 'Extend POC / VAH / VAL across the day', kind: 'checkbox' },
    { key: 'levelLineThickness', label: 'Profile level thickness', kind: 'number', min: 1, max: 4, step: '1' },
    { key: 'theme', label: 'Color theme', kind: 'select', options: [['chart','Chart'],['dark','Dark'],['light','Light']] },
  ] },
  { title: 'POC and value area', fields: [
    { key: 'highlightPoc', label: 'Highlight POC', kind: 'checkbox' }, { key: 'pocColor', label: 'POC color', kind: 'color' },
    { key: 'pocLineVisible', label: 'POC line', kind: 'checkbox' }, { key: 'pocLineStyle', label: 'POC line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'vahLineVisible', label: 'VAH line', kind: 'checkbox' }, { key: 'vahLineStyle', label: 'VAH line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'valLineVisible', label: 'VAL line', kind: 'checkbox' }, { key: 'valLineStyle', label: 'VAL line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'shadeValueArea', label: 'Shade value area', kind: 'checkbox' }, { key: 'valueAreaColor', label: 'Value area color', kind: 'color' },
  ] },
  { title: 'Opening range', fields: [
    { key: 'openingRangeEnabled', label: 'Show opening range', kind: 'checkbox' }, { key: 'openingRangeMinutes', label: 'Opening range minutes', kind: 'number', min: 1, max: 1440, step: '1' },
    { key: 'openingRangeMidpoint', label: 'Opening range midpoint', kind: 'checkbox' }, { key: 'openingRangeShade', label: 'Shade opening range', kind: 'checkbox' },
    { key: 'openingRangeHighVisible', label: 'Opening range high', kind: 'checkbox' }, { key: 'openingRangeLowVisible', label: 'Opening range low', kind: 'checkbox' },
    { key: 'openingRangeExtend', label: 'Extend opening range to day end', kind: 'checkbox' }, { key: 'openingRangeColor', label: 'Opening range color', kind: 'color' },
    { key: 'openingRangeLineStyle', label: 'Opening range line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'openingRangeThickness', label: 'Opening range thickness', kind: 'number', min: 1, max: 4, step: '1' }, { key: 'openingRangeOpacity', label: 'Opening range opacity (%)', kind: 'number', min: 0, max: 100, step: '1' },
  ] },
  { title: 'Initial balance', fields: [
    { key: 'initialBalanceEnabled', label: 'Show initial balance', kind: 'checkbox' }, { key: 'initialBalanceMinutes', label: 'Initial balance minutes', kind: 'number', min: 1, max: 1440, step: '1' },
    { key: 'initialBalanceHighVisible', label: 'Initial balance high', kind: 'checkbox' }, { key: 'initialBalanceLowVisible', label: 'Initial balance low', kind: 'checkbox' },
    { key: 'initialBalanceMidpoint', label: 'Initial balance midpoint', kind: 'checkbox' }, { key: 'initialBalanceShade', label: 'Shade initial balance', kind: 'checkbox' },
    { key: 'initialBalanceCompletedOnly', label: 'Only show completed initial balance', kind: 'checkbox' }, { key: 'initialBalanceExtend', label: 'Extend initial balance to day end', kind: 'checkbox' },
    { key: 'initialBalanceColor', label: 'Initial balance color', kind: 'color' }, { key: 'initialBalanceLineStyle', label: 'Initial balance line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'initialBalanceThickness', label: 'Initial balance thickness', kind: 'number', min: 1, max: 4, step: '1' },
    { key: 'initialBalanceOpacity', label: 'Initial balance opacity (%)', kind: 'number', min: 0, max: 100, step: '1' },
    { key: 'projectionHalf', label: 'Project +50% initial balance', kind: 'checkbox' }, { key: 'projectionFull', label: 'Project +100% initial balance', kind: 'checkbox' },
  ] },
  { title: 'Naked levels', fields: [
    { key: 'nakedEnabled', label: 'Show naked levels', kind: 'checkbox' }, { key: 'nakedDays', label: 'Lookback days', kind: 'number', min: 1, max: 90, step: '1' },
    { key: 'nakedPoc', label: 'Naked POC', kind: 'checkbox' }, { key: 'nakedPocColor', label: 'POC line color', kind: 'color' },
    { key: 'nakedPocLineStyle', label: 'POC line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'nakedVah', label: 'Naked VAH', kind: 'checkbox' }, { key: 'nakedVahColor', label: 'VAH line color', kind: 'color' },
    { key: 'nakedVahLineStyle', label: 'VAH line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'nakedVal', label: 'Naked VAL', kind: 'checkbox' }, { key: 'nakedValColor', label: 'VAL line color', kind: 'color' },
    { key: 'nakedValLineStyle', label: 'VAL line style', kind: 'select', options: [['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']] },
    { key: 'nakedLineThickness', label: 'Naked line thickness', kind: 'number', min: 1, max: 4, step: '1' },
    { key: 'nakedActiveOnly', label: 'Active levels only', kind: 'checkbox' }, { key: 'testedLevels', label: 'Tested levels', kind: 'select', options: [['show','Stop at first touch'],['fade','Continue faded'],['hide','Hide']] },
    { key: 'nakedLabels', label: 'Level labels', kind: 'select', options: [['off','Off'],['age','Age'],['price','Price'],['age-price','Age and price']] },
  ] },
];

