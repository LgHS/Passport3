import PDFDocument from 'pdfkit';

// A supplier's invoice is often a photo or a scan. Stored invoices are always PDFs (downloaded,
// attached to mails, checked as such), so a JPEG or PNG becomes a one-page PDF on upload, the image
// fitted to an A4 page. Those are the two image formats pdfkit embeds; anything else is refused.

export class DocumentError extends Error {}

export const FORMATS_ACCEPTES = 'application/pdf,image/jpeg,image/png';
const REFUS = 'Le fichier doit être un PDF, un JPEG ou un PNG.';

type Format = 'pdf' | 'jpeg' | 'png';

// By the file's first bytes, not its name or the type the browser declared.
function format(bytes: Buffer): Format | null {
	if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
	if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
	return null;
}

// The file as a PDF: a PDF as it is, an image on its own page. `nom` becomes the page's title.
export async function documentEnPdf(bytes: Buffer, nom: string): Promise<Buffer> {
	const f = format(bytes);
	if (f === null) throw new DocumentError(REFUS);
	if (f === 'pdf') return bytes;

	const marge = 28;
	const doc = new PDFDocument({ size: 'A4', margin: marge, info: { Title: nom } });
	const fini = new Promise<Buffer>((resolve, reject) => {
		const chunks: Buffer[] = [];
		doc.on('data', (chunk: Buffer) => chunks.push(chunk));
		doc.on('end', () => resolve(Buffer.concat(chunks)));
		doc.on('error', reject);
	});
	try {
		doc.image(bytes, marge, marge, {
			fit: [doc.page.width - 2 * marge, doc.page.height - 2 * marge],
			align: 'center',
			valign: 'center'
		});
	} catch {
		// A truncated or corrupt image: pdfkit can't read its size.
		doc.end();
		throw new DocumentError('L’image n’a pas pu être lue : vérifie le fichier ou envoie un PDF.');
	}
	doc.end();
	return fini;
}
