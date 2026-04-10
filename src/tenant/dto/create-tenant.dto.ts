import {
  IsString,
  IsOptional,
  IsEnum,
  IsBoolean,
  IsDateString,
} from 'class-validator';
import { NewClientPolicy } from '@prisma/client';

export { NewClientPolicy };

export enum TenantPlan {
  STARTER = 'STARTER',
  PRO = 'PRO',
  CLINIC = 'CLINIC',
}

export class CreateTenantDto {
  @IsString()
  name: string;

  @IsString()
  slug: string;

  @IsOptional()
  @IsString()
  clerkOrganizationId?: string;

  @IsOptional()
  @IsEnum(TenantPlan)
  plan?: TenantPlan;

  @IsOptional()
  @IsDateString()
  trialEndsAt?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  whatsappNumberId?: string;

  @IsOptional()
  @IsString()
  whatsappPhoneNumber?: string;

  @IsOptional()
  @IsString()
  aiName?: string;

  @IsOptional()
  @IsString()
  businessTypeId?: string;

  @IsOptional()
  @IsString()
  businessDescription?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  addressNumber?: string;

  @IsOptional()
  @IsString()
  addressComplement?: string;

  @IsOptional()
  @IsString()
  neighborhood?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  zipCode?: string;

  @IsOptional()
  @IsString()
  googleMapsUrl?: string;

  @IsOptional()
  @IsBoolean()
  onboardingCompleted?: boolean;

  @IsOptional()
  @IsEnum(NewClientPolicy)
  newClientPolicy?: NewClientPolicy;

  @IsOptional()
  @IsString()
  aiTone?: string;

  @IsOptional()
  @IsString()
  aiWelcomeMessage?: string;

  @IsOptional()
  @IsBoolean()
  aiAskIfFirstTime?: boolean;

  @IsOptional()
  @IsString()
  aiExplainFirst?: string;

  @IsOptional()
  @IsString()
  fallbackPhone?: string;
}
