import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BusinessInfoService {
  constructor(private prisma: PrismaService) {}

  async findAllCategories() {
    return this.prisma.businessCategory.findMany({
      orderBy: { name: 'asc' },
    });
  }

  async findAllTypes() {
    return this.prisma.businessType.findMany({
      where: { isActive: true },
      include: { category: true },
      orderBy: { name: 'asc' },
    });
  }

  async findTypesByCategory(categoryId: string) {
    return this.prisma.businessType.findMany({
      where: { categoryId, isActive: true },
      orderBy: { name: 'asc' },
    });
  }
}
