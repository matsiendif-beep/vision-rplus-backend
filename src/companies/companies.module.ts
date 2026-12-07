import { Module }             from '@nestjs/common';
import { CompaniesService }   from './companies.service';
import { CompaniesController } from './companies.controller';
import { CompanyExportService } from './company-export.service';

@Module({
  controllers: [CompaniesController],
  providers:   [CompaniesService, CompanyExportService],
  exports:     [CompaniesService],
})
export class CompaniesModule {}
