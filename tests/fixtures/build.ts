import { PDFDocument, StandardFonts } from 'pdf-lib';
import { Document, Packer, Paragraph } from 'docx';

export const KNOWN_PHRASE = 'Ingenieur logiciel senior chez Acme Corporation';
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export async function textPdf(pages = 1): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage();
    page.drawText(`${KNOWN_PHRASE} - page ${i + 1}`, { x: 40, y: 700, size: 12, font });
  }
  return pdf.save();
}

export async function scannedPdf(pages = 1): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const img = await pdf.embedPng(Buffer.from(PNG_1X1, 'base64'));
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage();
    page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  return pdf.save();
}

export async function docxBytes(): Promise<Uint8Array> {
  const doc = new Document({
    sections: [{ children: [new Paragraph(KNOWN_PHRASE), new Paragraph('Experience: dix ans de developpement web.')] }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}

export async function positionedPdf(items: { text: string; x: number; y: number }[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage();
  for (const it of items) page.drawText(it.text, { x: it.x, y: it.y, size: 12, font });
  return pdf.save();
}
