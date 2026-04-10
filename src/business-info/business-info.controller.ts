import { Controller, Get, Param } from '@nestjs/common';
import { BusinessInfoService } from './business-info.service';
import { ApiTags } from '@nestjs/swagger';
import { BusinessInfoDocs } from './business-info.docs';

@ApiTags('Informações de Negócio')
@Controller('business-info')
export class BusinessInfoController {
  constructor(private readonly businessInfoService: BusinessInfoService) {}

  @Get('categories')
  @BusinessInfoDocs.findAllCategories()
  findAllCategories() {
    return this.businessInfoService.findAllCategories();
  }

  @Get('types')
  @BusinessInfoDocs.findAllTypes()
  findAllTypes() {
    return this.businessInfoService.findAllTypes();
  }

  @Get('categories/:id/types')
  @BusinessInfoDocs.findTypesByCategory()
  findTypesByCategory(@Param('id') id: string) {
    return this.businessInfoService.findTypesByCategory(id);
  }
}
