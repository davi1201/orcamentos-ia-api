import { QuoteAnswerType, WorkflowExecutionMode } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export const QUOTE_FLOW_TRANSITION_CONDITION_TYPES = [
  'ALWAYS',
  'ANSWER_EQUALS',
  'ANSWER_CONTAINS',
  'OPTION_VALUE',
  'BOOLEAN_TRUE',
  'BOOLEAN_FALSE',
] as const;

export type QuoteFlowTransitionConditionType =
  (typeof QUOTE_FLOW_TRANSITION_CONDITION_TYPES)[number];

export const QUOTE_FIELD_DEPENDENCY_CONDITION_TYPES = [
  'FIELD_EQUALS',
  'FIELD_NOT_EQUALS',
  'FIELD_FILLED',
  'FIELD_EMPTY',
] as const;

export type QuoteFieldDependencyConditionType =
  (typeof QUOTE_FIELD_DEPENDENCY_CONDITION_TYPES)[number];

export class CreateQuoteFlowTransitionDto {
  @IsString()
  @IsNotEmpty()
  targetStepKey!: string;

  @IsOptional()
  @IsIn(QUOTE_FLOW_TRANSITION_CONDITION_TYPES)
  conditionType?: QuoteFlowTransitionConditionType;

  @IsOptional()
  @IsString()
  expectedValue?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  priority?: number;
}

export class CreateQuoteFlowStepOptionDto {
  @IsOptional()
  @IsUUID()
  serviceVariantId?: string;

  @IsString()
  @IsNotEmpty()
  label!: string;

  @IsString()
  @IsNotEmpty()
  value!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @IsOptional()
  @IsNumber()
  priceDelta?: number;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  nextStepKey?: string;
}

export class CreateQuoteFlowStepDto {
  @IsString()
  @IsNotEmpty()
  key!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  question!: string;

  @IsOptional()
  @IsEnum(QuoteAnswerType)
  answerType?: QuoteAnswerType;

  @IsOptional()
  @IsEnum(WorkflowExecutionMode)
  executionMode?: WorkflowExecutionMode;

  @IsOptional()
  @IsString()
  phaseKey?: string;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuoteFlowStepOptionDto)
  options?: CreateQuoteFlowStepOptionDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuoteFlowTransitionDto)
  transitions?: CreateQuoteFlowTransitionDto[];
}

export class CreateQuoteFlowFieldDependencyDto {
  @IsString()
  @IsNotEmpty()
  dependsOnFieldKey!: string;

  @IsOptional()
  @IsIn(QUOTE_FIELD_DEPENDENCY_CONDITION_TYPES)
  conditionType?: QuoteFieldDependencyConditionType;

  @IsOptional()
  @IsString()
  expectedValue?: string;
}

export class CreateQuoteFlowFieldDto {
  @IsString()
  @IsNotEmpty()
  key!: string;

  @IsString()
  @IsNotEmpty()
  label!: string;

  @IsOptional()
  @IsEnum(QuoteAnswerType)
  answerType?: QuoteAnswerType;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @IsOptional()
  @IsString()
  sourceStepKey?: string;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuoteFlowFieldDependencyDto)
  dependencies?: CreateQuoteFlowFieldDependencyDto[];
}

export class CreateQuoteFlowPhaseDto {
  @IsString()
  @IsNotEmpty()
  key!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  purposePrompt?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  @IsOptional()
  @IsBoolean()
  allowReturn?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  availableTools?: string[];

  @IsOptional()
  @IsObject()
  exitConditions?: Record<string, unknown>;
}

export class CreateQuoteFlowTemplateDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  priority?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  triggerIntents?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  triggerKeywords?: string[];

  @IsOptional()
  @IsString()
  entryStepKey?: string;

  @IsOptional()
  @IsString()
  entryPhaseKey?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuoteFlowPhaseDto)
  phases?: CreateQuoteFlowPhaseDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuoteFlowStepDto)
  steps!: CreateQuoteFlowStepDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuoteFlowFieldDto)
  fields?: CreateQuoteFlowFieldDto[];
}
