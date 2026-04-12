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
        template: {
          select: {
            name: true,
            steps: {
              orderBy: { order: 'asc' },
              select: {
                key: true,
                title: true,
                question: true,
              },
            },
          },
        },
        conversationStates: {
          orderBy: { updatedAt: 'desc' },
          take: 1,
          select: {
            collectedAnswers: true,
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
    assumptions?: unknown;
    client: { name: string; phone: string };
    items: Array<{
      description: string;
      quantity: number;
      unitPrice: unknown;
      lineTotal: unknown;
      service?: { name: string } | null;
    }>;
    template?: {
      name: string;
      steps: Array<{
        key: string;
        title: string | null;
        question: string | null;
      }>;
    } | null;
    conversationStates?: Array<{
      collectedAnswers?: unknown;
    }>;
  }): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const stepLabelByKey = this.buildStepLabelMap(quote.template?.steps);
      const collectedAnswers = this.extractCollectedAnswers(
        quote.assumptions,
        quote.conversationStates?.[0]?.collectedAnswers,
      );
      const requestedService = this.extractRequestedService(
        quote.items,
        collectedAnswers,
        stepLabelByKey,
      );

      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('error', reject);
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      doc.fontSize(18).text('Pre-orcamento', { align: 'left' });
      doc.moveDown(0.5);
      doc.fontSize(10).text(`Codigo: ${quote.id}`);
      doc.text(`Cliente: ${quote.client.name}`);
      doc.text(`Telefone: ${quote.client.phone}`);
      doc.text(`Moeda: ${quote.currency}`);
      doc.text(`Roteiro: ${quote.template?.name || 'Nao informado'}`);
      if (requestedService) {
        doc.text(`Servico solicitado: ${requestedService}`);
      }
      doc.moveDown();

      doc.fontSize(12).text('Itens', { underline: true });
      doc.moveDown(0.3);

      if (!Array.isArray(quote.items) || quote.items.length === 0) {
        doc
          .fontSize(10)
          .text('Nenhum item com preco calculado automaticamente.');
      } else {
        for (const item of quote.items) {
          const itemName = item.service?.name || item.description;
          const unitPrice = Number(item.unitPrice ?? 0);
          const lineTotal = Number(item.lineTotal ?? 0);

          const unitText =
            Number.isFinite(unitPrice) && unitPrice > 0
              ? this.money(unitPrice, quote.currency)
              : 'a definir';
          const totalText =
            Number.isFinite(lineTotal) && lineTotal > 0
              ? this.money(lineTotal, quote.currency)
              : 'a definir';

          doc
            .fontSize(10)
            .text(
              `${itemName} | qtd ${item.quantity} | unit ${unitText} | total ${totalText}`,
            );
        }
      }

      doc.moveDown();
      doc.fontSize(12).text('Respostas do cliente', { underline: true });
      doc.moveDown(0.3);

      const answerEntries = Object.entries(collectedAnswers).filter(
        ([, value]) => this.toReadableAnswer(value).length > 0,
      );

      if (answerEntries.length === 0) {
        doc.fontSize(10).text('Nenhuma resposta coletada automaticamente.');
      } else {
        answerEntries.forEach(([key, value], index) => {
          const label =
            stepLabelByKey.get(key) || this.humanizeFieldKeyForDisplay(key);
          const formattedValue = this.toReadableAnswer(value);
          doc.fontSize(10).text(`${index + 1}. ${label}: ${formattedValue}`);
        });
      }

      doc.moveDown();
      doc.fontSize(12).text('Resumo financeiro', { underline: true });
      doc.moveDown(0.3);
      doc
        .fontSize(10)
        .text(`Subtotal: ${this.money(quote.subtotal, quote.currency)}`);
      doc
        .fontSize(10)
        .text(
          `Taxa de deslocamento: ${this.money(quote.displacementFee, quote.currency)}`,
        );
      doc
        .fontSize(10)
        .text(`Descontos: ${this.money(quote.discountTotal, quote.currency)}`);
      doc
        .fontSize(12)
        .text(`Total: ${this.money(quote.totalAmount, quote.currency)}`);

      if (quote.summary) {
        doc.moveDown();
        doc.fontSize(12).text('Observacoes', { underline: true });
        doc.moveDown(0.3);
        doc.fontSize(10).text(quote.summary);
      }

      doc.end();
    });
  }

  private extractCollectedAnswers(
    assumptions: unknown,
    fallbackCollectedAnswers?: unknown,
  ): Record<string, unknown> {
    const assumptionsObject = this.asObject(assumptions);
    const assumptionAnswers = this.asObject(assumptionsObject.collectedAnswers);
    if (Object.keys(assumptionAnswers).length > 0) {
      return assumptionAnswers;
    }

    return this.asObject(fallbackCollectedAnswers);
  }

  private buildStepLabelMap(
    steps?: Array<{
      key: string;
      title: string | null;
      question: string | null;
    }>,
  ): Map<string, string> {
    const map = new Map<string, string>();

    for (const step of steps || []) {
      const key = String(step.key || '').trim();
      if (!key) {
        continue;
      }

      const label =
        String(step.title || '').trim() ||
        String(step.question || '')
          .replace(/[?]+$/, '')
          .trim() ||
        this.humanizeFieldKeyForDisplay(key);

      map.set(key, label);
    }

    return map;
  }

  private extractRequestedService(
    items: Array<{
      description: string;
      service?: { name: string } | null;
    }>,
    collectedAnswers: Record<string, unknown>,
    stepLabelByKey: Map<string, string>,
  ): string | null {
    const servicesFromItems = Array.from(
      new Set(
        (items || [])
          .map((item) =>
            String(item.service?.name || item.description || '').trim(),
          )
          .filter((entry) => entry.length > 0),
      ),
    );

    if (servicesFromItems.length > 0) {
      return servicesFromItems.join(', ');
    }

    const serviceKeyPattern = /(servico|service|tipo servico|atendimento)/;
    for (const [key, value] of Object.entries(collectedAnswers)) {
      const answerText = this.toReadableAnswer(value);
      if (!answerText) {
        continue;
      }

      const normalizedKey = this.normalizeForLookup(key);
      const normalizedLabel = this.normalizeForLookup(
        stepLabelByKey.get(key) || '',
      );
      if (
        serviceKeyPattern.test(normalizedKey) ||
        serviceKeyPattern.test(normalizedLabel)
      ) {
        return answerText;
      }
    }

    const serviceValuePattern =
      /\b(instalacao|manutencao|limpeza|reparo|conserto|visita tecnica|levantamento|orcamento)\b/;
    for (const value of Object.values(collectedAnswers)) {
      const answerText = this.toReadableAnswer(value);
      if (!answerText) {
        continue;
      }

      if (serviceValuePattern.test(this.normalizeForLookup(answerText))) {
        return answerText;
      }
    }

    return null;
  }

  private humanizeFieldKeyForDisplay(key: string): string {
    const text = String(key || '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) {
      return 'Resposta';
    }

    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  private toReadableAnswer(value: unknown): string {
    const raw = String(value ?? '').trim();
    if (!raw) {
      return '';
    }

    return raw.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private asObject(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }

    return value as Record<string, unknown>;
  }

  private normalizeForLookup(value: string): string {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private money(value: unknown, currency = 'BRL'): string {
    const numeric = Number(value || 0);
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency,
    }).format(Number.isFinite(numeric) ? numeric : 0);
  }
}
