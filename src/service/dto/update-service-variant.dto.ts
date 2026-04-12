import { PartialType } from '@nestjs/swagger';
import { CreateServiceVariantDto } from './create-service-variant.dto';

export class UpdateServiceVariantDto extends PartialType(
  CreateServiceVariantDto,
) {}
