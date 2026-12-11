import { Resvg } from '@resvg/resvg-js';
import { describe, expect, it } from 'vitest';
import { documentEnPdf, DocumentError } from '$lib/server/compta/documentEnPdf';

const png = Buffer.from(new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#ffd800"/></svg>').render().asPng());
// The smallest JPEG a reader accepts: 1×1 pixel, grey.
const jpeg = Buffer.from(
	'/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
	'base64'
);
const estPdf = (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-';

describe('documentEnPdf', () => {
	it('keeps a PDF as it is', async () => {
		const pdf = Buffer.from('%PDF-1.7\n…');
		expect(await documentEnPdf(pdf, 'facture.pdf')).toBe(pdf);
	});

	it('puts a PNG or a JPEG on a page of its own', async () => {
		for (const image of [png, jpeg]) {
			const pdf = await documentEnPdf(image, 'photo');
			expect(estPdf(pdf)).toBe(true);
			expect(pdf.toString('latin1')).toContain('/Subtype /Image');
		}
	});

	it('judges by the content, not the name', async () => {
		await expect(documentEnPdf(Buffer.from('GIF89a…'), 'facture.pdf')).rejects.toThrow(DocumentError);
	});

	it('refuses an image cut short', async () => {
		await expect(documentEnPdf(png.subarray(0, 30), 'photo.png')).rejects.toThrow(DocumentError);
	});
});
