import {
  IsString, IsOptional, IsNumber, IsDateString,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateReconciliationSessionDto {
  @ApiProperty({ description: 'Début de la période de rapprochement' })
  @IsDateString()
  period_start: string;

  @ApiProperty({ description: 'Fin de la période de rapprochement' })
  @IsDateString()
  period_end: string;

  @ApiProperty({ description: 'Solde de départ (relevé bancaire)' })
  @IsNumber()
  opening_balance: number;

  @ApiProperty({ description: 'Solde de clôture du relevé bancaire' })
  @IsNumber()
  statement_balance: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
