import * as z from 'zod/v4';
const address=z.string().regex(/^[A-Z]{1,3}[1-9][0-9]{0,6}$/).refine(value=>{const match=value.match(/^([A-Z]+)([0-9]+)$/);if(!match)return false;const [,letters,row]=match;return [...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)<=16384&&Number(row)<=1048576;});
const literal=z.union([z.string().max(2000),z.number().finite(),z.boolean(),z.null()]);
const cell=z.union([
 z.strictObject({address,value:literal,format:z.string().max(60).optional()}),
 z.strictObject({address,formula:z.string().startsWith('=').max(600),format:z.string().max(60).optional()})
]);
const sheet=z.strictObject({name:z.string().min(1).max(31).regex(/^[^\\/*?:\[\]]+$/),cells:z.array(cell).max(4000),preview:z.string().regex(/^[A-Z]+[1-9][0-9]*:[A-Z]+[1-9][0-9]*$/),widths:z.array(z.number().min(1).max(70)).max(24),chart:z.strictObject({range:z.string(),position:z.tuple([z.string(),z.string()]),title:z.string().max(100)}).optional()});
const field=z.string().min(1).max(100),pivot=z.strictObject({name:z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/),source:z.strictObject({sheet:field,range:z.string().regex(/^[A-Z]+[1-9][0-9]*:[A-Z]+[1-9][0-9]*$/)}),target:z.strictObject({sheet:field,cell:address}),rows:z.array(field).max(4),columns:z.array(field).max(3).default([]),values:z.array(z.strictObject({field,function:z.enum(['sum','count','average','min','max']),caption:field})).min(1).max(8),filters:z.array(z.strictObject({field,include:z.array(literal).min(1).max(100)})).max(4).default([])});
const patchCell=z.union([z.strictObject({value:literal}),z.strictObject({formula:z.string().startsWith('=').min(2).max(2000)})]);
const part=z.string().regex(/^word\/(document|header\d+|footer\d+)\.xml$/),index=z.number().int().min(0).max(10000);
const paragraphTarget={part,index,expectedText:z.string().max(20000)};
const wordOperation=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('replace_paragraph'),...paragraphTarget,text:z.string().max(20000)}),
 z.strictObject({action:z.literal('insert_before'),...paragraphTarget,text:z.string().max(20000),styleId:z.string().min(1).max(253).optional(),inheritStyle:z.boolean().optional()}),
 z.strictObject({action:z.literal('insert_after'),...paragraphTarget,text:z.string().max(20000),styleId:z.string().min(1).max(253).optional(),inheritStyle:z.boolean().optional()}),
 z.strictObject({action:z.literal('delete_paragraph'),...paragraphTarget}),
 z.strictObject({action:z.literal('set_table_cell'),part,table:index,row:index,column:index,expectedText:z.string().max(20000),text:z.string().max(20000)})
]);
export const officeSpec=z.discriminatedUnion('kind',[
 z.strictObject({version:z.literal(1),kind:z.literal('workbook'),sheets:z.array(sheet).min(1).max(12),pivots:z.array(pivot).min(1).max(12).optional()}),
 z.strictObject({version:z.literal(1),kind:z.literal('word'),title:z.string().min(1),sections:z.array(z.strictObject({heading:z.string(),paragraphs:z.array(z.string().min(1)).min(1)})).min(1),table:z.array(z.array(z.string()).min(1)).min(1).optional(),footer:z.string().optional()}),
 z.strictObject({version:z.literal(1),kind:z.literal('word_edit'),template:z.string().min(1).max(200),edits:z.array(z.strictObject({part:z.string(),find:z.string().min(1),replace:z.string(),occurrences:z.number().int().positive()})).min(1)}),
 z.strictObject({version:z.literal(1),kind:z.literal('word_patch'),template:z.string().min(1).max(300),operations:z.array(wordOperation).min(1).max(100)}),
 z.strictObject({version:z.literal(1),kind:z.literal('workbook_edit'),template:z.string().min(1).max(300),pdfSheets:z.array(field).min(1).max(30).optional(),ranges:z.array(z.strictObject({sheet:field,range:z.string().regex(/^[A-Z]+[1-9][0-9]*:[A-Z]+[1-9][0-9]*$/),cells:z.array(z.array(patchCell).min(1).max(256)).min(1).max(1000)})).min(1).max(50)}),
 z.strictObject({version:z.literal(1),kind:z.literal('pdf_pages'),template:z.string().min(1).max(300),additionalTemplates:z.array(z.string().min(1).max(300)).max(10).default([]),pages:z.array(z.strictObject({source:z.number().int().min(0).max(10).default(0),page:z.number().int().min(0).max(9999),clockwise:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]).default(0),crop:z.tuple([z.number().finite(),z.number().finite(),z.number().finite(),z.number().finite()]).optional()})).min(1).max(100)}),
 z.strictObject({version:z.literal(1),kind:z.literal('workbook_refresh'),template:z.string().min(1).max(200),edits:z.array(z.strictObject({sheet:z.string(),address,value:z.number().finite()})),pdfSheets:z.array(z.string().min(1)).min(1),pdfDecimals:z.number().int().min(0).max(15).optional()}),
 z.strictObject({version:z.literal(1),kind:z.literal('pdf_form'),template:z.string().min(1).max(200),values:z.record(z.string(),z.string().max(1000)),flatten:z.boolean().default(false)}),
 z.strictObject({version:z.literal(1),kind:z.literal('pdf_ocr'),template:z.string().min(1).max(300),language:z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/).default('en-US'),dpi:z.number().int().min(72).max(300).default(150),pageRotations:z.array(z.strictObject({page:z.number().int().min(0).max(19),clockwise:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)])})).max(20).default([])})
]);
