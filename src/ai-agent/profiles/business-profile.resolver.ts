// src/ai-agent/profiles/business-profile.resolver.ts
import { Injectable } from '@nestjs/common';
import { PipelineState } from '@prisma/client';
import { BusinessProfile } from '../types/agent.types';
import { BUSINESS_PROFILES } from './business-profile.registry';

@Injectable()
export class BusinessProfileResolver {
  /**
   * Resolve o BusinessProfile baseado no BusinessType do tenant.
   *
   * Prioridade:
   *  1. Dados do banco (campos do BusinessType) — permite customização via frontend
   *  2. Constante local (fallback legado: "<categoria>_<tipo>" → "<categoria>" → inferência → "default")
   */
  resolve(tenant: {
    businessType?: {
      name?: string;
      slug?: string | null;
      establishmentLabel?: string | null;
      article?: string | null;
      professionalLabel?: string | null;
      serviceLabel?: string | null;
      appointmentLabel?: string | null;
      defaultTone?: string | null;
      activePipelineStages?: string[] | null;
      contextInstructions?: string | null;
      category?: { name?: string };
    };
    businessDescription?: string;
  }): BusinessProfile {
    const bt = tenant.businessType;

    // ── 1. Tentar resolver pelo banco de dados ──
    if (bt?.slug && bt?.establishmentLabel) {
      return {
        slug: bt.slug,
        establishmentLabel: bt.establishmentLabel,
        article: bt.article || 'o',
        professionalLabel: bt.professionalLabel || 'profissional',
        serviceLabel: bt.serviceLabel || 'serviço',
        appointmentLabel: bt.appointmentLabel || 'agendamento',
        defaultTone: bt.defaultTone || 'amigável e profissional',
        activePipelineStages: this.parsePipelineStages(bt.activePipelineStages),
        contextInstructions: bt.contextInstructions || '',
      };
    }

    // ── 2. Fallback para constantes locais ──
    return this.resolveFromConstants(tenant);
  }

  private resolveFromConstants(tenant: {
    businessType?: { name?: string; category?: { name?: string } };
  }): BusinessProfile {
    const categoryName = this.normalize(
      tenant.businessType?.category?.name || '',
    );
    const typeName = this.normalize(tenant.businessType?.name || '');

    // 1. Tenta match exato: "beleza_barbearia"
    const exactKey = `${categoryName}_${typeName}`;
    if (BUSINESS_PROFILES[exactKey]) {
      return BUSINESS_PROFILES[exactKey];
    }

    // 2. Tenta por categoria: "beleza"
    if (categoryName && BUSINESS_PROFILES[categoryName]) {
      return BUSINESS_PROFILES[categoryName];
    }

    // 3. Tenta inferir do nome do tipo por keywords
    const inferred = this.inferFromKeywords(typeName, categoryName);
    if (inferred) return inferred;

    // 4. Fallback
    return BUSINESS_PROFILES['default'];
  }

  private parsePipelineStages(stages?: string[] | null): PipelineState[] {
    if (!stages || stages.length === 0) {
      return [
        PipelineState.GATHERING,
        PipelineState.PRESENTING,
        PipelineState.BOOKING,
      ];
    }
    return stages
      .map((s) => PipelineState[s as keyof typeof PipelineState])
      .filter(Boolean);
  }

  private inferFromKeywords(
    typeName: string,
    categoryName: string,
  ): BusinessProfile | null {
    const combined = `${categoryName} ${typeName}`;
    const keywordMap: Record<string, string> = {
      'barbearia|barber': 'beleza_barbearia',
      'clinica|clinic|medic|saude|quiroprax|fisio|odonto|dent|psico|nutri':
        'saude',
      'salao|salon|cabeleir|estetica|manicure|nail|sobrancelha|lash|makeup':
        'beleza',
      'advocacia|advogad|juridic|law|direito': 'juridico',
      'escola|professor|curso|aula|educa': 'educacao',
      'personal|academia|gym|fitness|pilates|yoga|crossfit': 'fitness',
      'pet|veterinar|banho|tosa': 'pets',
      'consultori|consultor|coaching|mentoria': 'consultoria',
    };

    for (const [pattern, profileKey] of Object.entries(keywordMap)) {
      const regex = new RegExp(pattern, 'i');
      if (regex.test(combined)) {
        return BUSINESS_PROFILES[profileKey] || null;
      }
    }

    return null;
  }

  private normalize(str: string): string {
    return str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
  }
}
