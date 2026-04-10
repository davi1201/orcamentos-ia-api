import { IsString, IsOptional, IsBoolean, IsEnum, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { SalesStrategy, QuestionType, PipelineState } from '@prisma/client';

export class AiQuestionDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  text: string;

  @IsEnum(QuestionType)
  type: QuestionType;

  @IsOptional()
  @IsArray()
  options?: string[];

  @IsEnum(PipelineState)
  stage: PipelineState;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;
}

export class UpdateAiConfigDto {
  @IsOptional()
  @IsString()
  tone?: string;

  @IsOptional()
  @IsString()
  welcomeMessage?: string;

  @IsOptional()
  @IsBoolean()
  askIfFirstTime?: boolean;

  @IsOptional()
  @IsString()
  explainFirst?: string;

  @IsOptional()
  @IsEnum(SalesStrategy)
  salesStrategy?: SalesStrategy;

  @IsOptional()
  @IsBoolean()
  allowPackages?: boolean;

  @IsOptional()
  @IsBoolean()
  allowSubscriptions?: boolean;

  @IsOptional()
  @IsBoolean()
  collectName?: boolean;

  @IsOptional()
  @IsBoolean()
  collectCpf?: boolean;

  @IsOptional()
  @IsBoolean()
  collectEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  collectBirthDate?: boolean;

  @IsOptional()
  @IsBoolean()
  collectAddress?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AiQuestionDto)
  questions?: AiQuestionDto[];
}
