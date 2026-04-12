import { ArrayMinSize, IsArray, IsUUID } from 'class-validator';

export class ReorderServiceVariantsDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  variantIds: string[];
}
