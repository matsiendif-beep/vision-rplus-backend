import { Module }        from '@nestjs/common';
import { TaxController } from './tax.controller';
import { TaxService }    from './tax.service';
import { DsfExportService } from './dsf-export.service';
import { JournalModule } from '../journal/journal.module';

@Module({
  imports:     [JournalModule],
  controllers: [TaxController],
  providers:   [TaxService, DsfExportService],
  exports:     [TaxService],
})
export class TaxModule {}
