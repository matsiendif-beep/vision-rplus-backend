import { Module }          from '@nestjs/common';
import { JournalService }  from './journal.service';
import { JournalController } from './journal.controller';
import { AccountingEngine }  from './accounting.engine';
import { TrialBalanceService } from './trial-balance.service';

@Module({
  controllers: [JournalController],
  providers:   [JournalService, AccountingEngine, TrialBalanceService],
  exports:     [JournalService, AccountingEngine],
})
export class JournalModule {}
