// ── companies/company-members.controller.ts ─────────────────
import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsIn, IsBoolean } from 'class-validator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CompanyAccessGuard } from '../common/guards/company-access.guard';
import { GetUser } from '../common/decorators';
import { CompanyMembersService } from './company-members.service';

const ROLES = ['admin', 'comptable', 'lecture'];

class InviteMemberDto {
  @IsEmail({}, { message: 'Adresse email invalide' }) email: string;
  @IsIn(ROLES) role: string;
}
class ChangeRoleDto { @IsIn(ROLES) role: string; }
class RespondDto { @IsBoolean() accept: boolean; }

@ApiTags('Collaborateurs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CompanyAccessGuard)
@Controller('companies/:companyId/members')
export class CompanyMembersController {
  constructor(private readonly members: CompanyMembersService) {}

  @Get()
  @ApiOperation({ summary: 'Lister les collaborateurs du dossier' })
  list(@Param('companyId') companyId: string, @GetUser('id') userId: string) {
    return this.members.list(companyId, userId);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Inviter une personne sur le dossier' })
  invite(@Param('companyId') companyId: string, @GetUser('id') userId: string, @Body() dto: InviteMemberDto) {
    return this.members.invite(companyId, userId, dto.email, dto.role);
  }

  @Patch(':memberId')
  @ApiOperation({ summary: 'Changer le rôle d\'un collaborateur' })
  changeRole(@Param('companyId') companyId: string, @Param('memberId') memberId: string,
             @GetUser('id') userId: string, @Body() dto: ChangeRoleDto) {
    return this.members.changeRole(companyId, userId, memberId, dto.role);
  }

  @Delete(':memberId')
  @ApiOperation({ summary: 'Retirer un collaborateur (ou quitter le dossier)' })
  remove(@Param('companyId') companyId: string, @Param('memberId') memberId: string, @GetUser('id') userId: string) {
    return this.members.remove(companyId, userId, memberId);
  }
}

@ApiTags('Collaborateurs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly members: CompanyMembersService) {}

  @Get()
  @ApiOperation({ summary: 'Mes invitations en attente' })
  mine(@GetUser('id') userId: string) {
    return this.members.myInvitations(userId);
  }

  @Post(':id/respond')
  @ApiOperation({ summary: 'Accepter ou refuser une invitation' })
  respond(@GetUser('id') userId: string, @Param('id') id: string, @Body() dto: RespondDto) {
    return this.members.respond(userId, id, dto.accept);
  }
}
