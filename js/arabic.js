// Arabic normalisation + vocabulary. Add new words here; the parser itself does not need to change.

export const toAsciiDigits = (s) =>
  s.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));

/** Folds spelling variants so that سبحة / سبحه / سُبحة compare equal. For matching only, never for display. */
export function normalize(s) {
  return toAsciiDigits(String(s ?? ''))
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/[ىیئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه').replace(/ک/g, 'ك')
    .trim();
}

const table = (obj) => {
  const m = new Map();
  for (const [value, words] of Object.entries(obj)) for (const w of words.split(' ')) m.set(normalize(w), Number(value));
  return m;
};

export const ONES = table({
  1: 'واحد واحدة وحدة احد', 2: 'اثنين ثنتين اثنان اثنتين ثنين اتنين اثنا', 3: 'ثلاثة ثلاث تلاتة تلات',
  4: 'أربعة أربع', 5: 'خمسة خمس', 6: 'ستة ست', 7: 'سبعة سبع', 8: 'ثمانية ثمان ثماني تمانية تمان', 9: 'تسعة تسع',
});
export const TEENS = table({
  10: 'عشرة عشر', 11: 'احدعش احدعشر حداعش', 12: 'اثنعش اثنعشر اطنعش اثناعشر', 13: 'ثلطعش ثلاثطعش ثلطعشر ثلاثطعشر ثلاثتعش',
  14: 'اربعطعش اربعطعشر اربعتعش', 15: 'خمسطعش خمسطعشر خمستعش', 16: 'ستطعش سطعش ستطعشر ستعش', 17: 'سبعطعش سبعطعشر سبعتعش',
  18: 'ثمنطعش ثمانطعش ثمنطعشر ثمنتعش', 19: 'تسعطعش تسعطعشر تسعتعش',
});
export const TENS = table({
  20: 'عشرين عشرون', 30: 'ثلاثين ثلاثون تلاتين', 40: 'أربعين أربعون', 50: 'خمسين خمسون', 60: 'ستين ستون',
  70: 'سبعين سبعون', 80: 'ثمانين ثمانون تمانين', 90: 'تسعين تسعون',
});
export const HUNDREDS = table({
  100: 'مية مئة مائة', 200: 'ميتين مئتين مائتين مئتان مائتان', 300: 'ثلاثمية ثلاثمئة ثلاثمائة ثلثمية تلتمية',
  400: 'اربعمية اربعمئة اربعمائة', 500: 'خمسمية خمسمئة خمسمائة', 600: 'ستمية ستمئة ستمائة', 700: 'سبعمية سبعمئة سبعمائة',
  800: 'ثمانمية ثمانمئة ثمانمائة ثمنمية ثمانيمية', 900: 'تسعمية تسعمئة تسعمائة',
});
export const THOUSANDS = table({ 1000: 'ألف آلاف الاف', 2000: 'ألفين' });
export const FRACTIONS = table({ 500: 'نص نصف', 250: 'ربع' }); // thousandths

// canonical name: [singular, dual, plural]
const UNIT_WORDS = {
  'حبة': ['حبة حبه', 'حبتين', 'حبات حبوب'],
  'درزن': ['درزن دزينة درزينة دزن درزون', 'درزنين دزينتين درزينتين', 'درازن دزينات درزنات'],
  'كرتون': ['كرتون كرتونة كارتون', 'كرتونين كرتونتين كارتونين', 'كراتين كرتونات'],
  'علبة': ['علبة', 'علبتين', 'علب'],
  'كيس': ['كيس', 'كيسين', 'أكياس'],
  'باكيت': ['باكيت باكت بكت بكيت', 'باكيتين باكتين بكتين', 'بواكيت باكيتات بكتات'],
  'قطعة': ['قطعة', 'قطعتين', 'قطع'],
  'طقم': ['طقم', 'طقمين', 'أطقم اطقم'],
  'شدة': ['شدة', 'شدتين', 'شدات'],
  'ربطة': ['ربطة', 'ربطتين', 'ربطات'],
  'زوج': ['زوج', 'زوجين', 'أزواج'],
  'صندوق': ['صندوق', 'صندوقين', 'صناديق'],
  'رول': ['رول', 'رولين', 'رولات'],
  'كيلو': ['كيلو', 'كيلوين', 'كيلوات'],
  'متر': ['متر', 'مترين', 'أمتار'],
};
export const UNIT_NAMES = Object.keys(UNIT_WORDS);
export const UNITS = new Map();
for (const [name, forms] of Object.entries(UNIT_WORDS))
  forms.forEach((f, i) => f.split(' ').forEach((w) => UNITS.set(normalize(w), { name, form: ['one', 'two', 'many'][i] })));

export const CURRENCY = new Set(['ريال', 'ريالات', 'ريالا', 'ريالين', 'رس', 'sar', 'sr', '﷼', '\u20C1'].map(normalize));
export const HALALA = new Set(['هللة', 'هللات', 'هلل'].map(normalize));
export const PRICE_MARKERS = new Set(['سعر', 'السعر', 'سعره', 'سعرها'].map(normalize));
export const TOTAL_MARKERS = new Set(['إجمالي', 'الإجمالي', 'المجموع', 'مجموع', 'مجموعها', 'كلها', 'كلهم', 'الكل'].map(normalize));
// Ignored only at the start of an item; still shown in the item's source text.
export const FILLERS = new Set(['ثم', 'كمان', 'وكمان', 'وبعدين', 'بعدين', 'وبعدها', 'بعدها', 'أيضا', 'وأيضا', 'برضو', 'أضف', 'ضيف'].map(normalize));
// The speaker is correcting himself, or a word we cannot represent exactly: must be looked at.
export const SUSPICIOUS = new Set(['لا', 'لالا', 'قصدي', 'أقصد', 'غلط', 'امسح', 'احذف', 'بدل', 'عفوا', 'خليها', 'خصم', 'ناقص', 'ثلث', 'ثلثين', 'وثلث', 'إلا', 'ثمن'].map(normalize));
// Ordinary words that merely begin with the letter و (so it is not "and").
export const WAW_WORDS = new Set(('ورد وردة وردي وردية ورود ورق ورقة ورقي ورقية ورقات وسادة وسائد وسايد واقي واقية ولادي ولاد ولد وجه وزن وزير وسط وشاح وصلة وصلات ' +
  'واير وايرلس وايت واتر واحد وحدة وحدات وطني وطنية وقود وسام وسيط وعاء وثائق وثيقة وافل وكالة').split(' ').map(normalize));

/** 3 + حبة -> "حبات"; other units are invariant, as shopkeepers write them ("2 درزن"). */
export function unitLabel(unit, qty) {
  return unit === 'حبة' && /^([3-9]|10)$/.test(String(qty)) ? 'حبات' : unit;
}
