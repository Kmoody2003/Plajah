// Adds a column chart, a pie chart, an EMF picture and (optionally) SmartArt to a Word file made
// by Word, so the import path is exercised on a real package. Inserting charts through Word's own
// automation needs Excel and can hang a hidden session; Word re-saving this file
// (verifyWithWord.ps1 opens it) proves the parts are valid and rewrites them as Word's own.
// node node_modules/tsx/dist/cli.mjs scripts/tela/formats/injectGraphics.ts <in.docx> <shapes.emf> <out.docx> [--smartart]
import { readFileSync, writeFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { SAMPLE_COLUMN_CHART, SAMPLE_PIE_CHART, SAMPLE_SMARTART } from './graphicsSamples';

const [inPath, emfPath, outPath, flag] = process.argv.slice(2);
const files = unzipSync(new Uint8Array(readFileSync(inPath)));
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const noData = (x: string) => x.replace(/<c:externalData[\s\S]*?<\/c:externalData>/, '');
files['word/charts/chart101.xml'] = strToU8(noData(SAMPLE_COLUMN_CHART));
files['word/charts/chart102.xml'] = strToU8(noData(SAMPLE_PIE_CHART));
files['word/media/shapes101.emf'] = new Uint8Array(readFileSync(emfPath));
let rels = strFromU8(files['word/_rels/document.xml.rels']);
rels = rels.replace('</Relationships>', `<Relationship Id="rIdG1" Type="${R}/chart" Target="charts/chart101.xml"/><Relationship Id="rIdG2" Type="${R}/chart" Target="charts/chart102.xml"/><Relationship Id="rIdG3" Type="${R}/image" Target="media/shapes101.emf"/>${flag === '--smartart' ? `<Relationship Id="rIdG4" Type="${R}/diagramData" Target="diagrams/data101.xml"/><Relationship Id="rIdG5" Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing" Target="diagrams/drawing101.xml"/>` : ''}</Relationships>`);
files['word/_rels/document.xml.rels'] = strToU8(rels);
let ct = strFromU8(files['[Content_Types].xml']);
ct = ct.replace('</Types>', `<Override PartName="/word/charts/chart101.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/><Override PartName="/word/charts/chart102.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>${/Extension="emf"/i.test(ct) ? '' : '<Default Extension="emf" ContentType="image/x-emf"/>'}</Types>`);
files['[Content_Types].xml'] = strToU8(ct);
if (flag === '--smartart') {
  files['word/diagrams/data101.xml'] = strToU8('<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"><dgm:ptLst/><dgm:extLst><a:ext uri="x"><dsp:dataModelExt relId="rIdG5" minVer="x"/></a:ext></dgm:extLst></dgm:dataModel>');
  files['word/diagrams/drawing101.xml'] = strToU8(SAMPLE_SMARTART);
}
let id = 900;
const drawing = (cx: number, cy: number, graphic: string) => `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${++id}" name="Graphic ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${graphic}</a:graphic></wp:inline></w:drawing></w:r></w:p>`;
const chart = (rid: string) => `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rid}"/></a:graphicData>`;
const pic = `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id + 50}" name="shapes.emf"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdG3"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2857500" cy="1524000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData>`;
const smart = `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rIdG4" r:lo="rIdG4" r:qs="rIdG4" r:cs="rIdG4"/></a:graphicData>`;
const para = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const block = para('Column chart:') + drawing(4572000, 2743200, chart('rIdG1')) + para('Pie chart:') + drawing(3810000, 2743200, chart('rIdG2')) + para('EMF picture:') + drawing(2857500, 1524000, pic) + (flag === '--smartart' ? para('SmartArt:') + drawing(4572000, 1905000, smart) : '');
let doc = strFromU8(files['word/document.xml']);
// After the first paragraph (the title).
const firstEnd = doc.indexOf('</w:p>') + 6;
doc = doc.slice(0, firstEnd) + block + doc.slice(firstEnd);
if (!/xmlns:wp=/.test(doc.slice(0, 2000))) doc = doc.replace('<w:document ', '<w:document xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ');
files['word/document.xml'] = strToU8(doc);
writeFileSync(outPath, zipSync(files));
console.log('wrote', outPath);
