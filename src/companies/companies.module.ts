import { Module }             from '@nestjs/common';
import { CompaniesService }   from './companies.service';
import { CompaniesController } from './companies.controller';
import { CompanyExportService } from './company-export.service';
import { CompanyMembersService } from './company-members.service';
import { CompanyMembersController, InvitationsController } from './company-members.controller';

@Module({
  controllers: [CompaniesController, CompanyMembersController, InvitationsController],
  providers:   [CompaniesService, CompanyExportService, CompanyMembersService],
  exports:     [CompaniesService],
})
export class CompaniesModule {}
