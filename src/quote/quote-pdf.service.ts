import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { createHash } from 'crypto';
import * as path from 'path';
import { promises as fs } from 'fs';
import PDFDocument from 'pdfkit';

@Injectable()
export class QuotePdfService {
  constructor(private readonly prisma: PrismaService) {}

  async generateAndStore(tenantId: string, quoteId: string) {
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      include: {
        client: { select: { name: true, phone: true } },
        items: {
          include: {
            service: { select: { name: true } },
          },
        },
      },
    });

    if (!quote) {
      throw new NotFoundException(
        'Pré-orçamento não encontrado para gerar PDF',
      );
    }

    const nextVersion =
      (await this.prisma.quotePdfDocument.count({
        where: { quoteDraftId: quote.id },
      })) + 1;

    const fileName = `quote-${quote.id}-v${nextVersion}.pdf`;
    const storageDir = this.resolveStorageDir(tenantId);
    const absoluteFilePath = path.join(storageDir, fileName);
    const publicPath = `/storage/quotes/${tenantId}/${fileName}`;

    await fs.mkdir(storageDir, { recursive: true });

    const buffer = await this.buildPdfBuffer(quote);
    await fs.writeFile(absoluteFilePath, buffer);

    const checksum = createHash('sha256').update(buffer).digest('hex');

    return this.prisma.quotePdfDocument.create({
      data: {
        quoteDraftId: quote.id,
        tenantId,
        fileName,
        fileUrl: publicPath,
        checksum,
        version: nextVersion,
      },
    });
  }

  private resolveStorageDir(tenantId: string): string {
    const baseDir =
      process.env.QUOTE_PDF_STORAGE_DIR ||
      path.resolve(process.cwd(), 'storage');

    return path.join(baseDir, 'quotes', tenantId);
  }

  private buildPdfBuffer(quote: {
    id: string;
    currency: string;
    subtotal: unknown;
    displacementFee: unknown;
    discountTotal: unknown;
    totalAmount: unknown;
    summary: string | null;
    client: { name: string; phone: string };
    items: Array<{
      description: string;
      quantity: number;
      unitPrice: unknown;
      lineTotal: unknown;
      service?: { name: string } | null;
    }>;
  }): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      const doc = new PDFDocument({ margin: 40, size: 'A4' });

      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('error', reject);
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      doc.fontSize(18).text('Pre-orcamento', { align: 'left' });
      doc.moveDown(0.5);
      doc.fontSize(10).text(`Codigo: ${quote.id}`);
      doc.text(`Cliente: ${quote.client.name}`);
      doc.text(`Telefone: ${quote.client.phone}`);
      doc.text(`Moeda: ${quote.currency}`);
      doc.moveDown();

      doc.fontSize(12).text('Itens', { underline: true });
      doc.moveDown(0.3);

      for (const item of quote.items) {
        const itemName = item.service?.name || item.description;
        doc
          .fontSize(10)
          .text(
            `${itemName} | qtd ${item.quantity} | unit ${this.money(item.unitPrice)} | total ${this.money(item.lineTotal)}`,
          );
      }

      doc.moveDown();
      doc.fontSize(12).text('Resumo financeiro', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(10).text(`Subtotal: ${this.money(quote.subtotal)}`);
      doc
        .fontSize(10)
        .text(`Taxa de deslocamento: ${this.money(quote.displacementFee)}`);
      doc.fontSize(10).text(`Descontos: ${this.money(quote.discountTotal)}`);
      doc.fontSize(12).text(`Total: ${this.money(quote.totalAmount)}`);

      if (quote.summary) {
        doc.moveDown();
        doc.fontSize(12).text('Observacoes', { underline: true });
        doc.moveDown(0.3);
        doc.fontSize(10).text(quote.summary);
      }

      doc.end();
    });
  }

  private money(value: unknown): string {
    const numeric = Number(value || 0);
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(Number.isFinite(numeric) ? numeric : 0);
  }
}
