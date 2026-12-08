// ── companies/company-members.service.ts ────────────────────
//  Collaborateurs d'un dossier : le titulaire (ou un membre
//  administrateur) invite une personne par email avec un rôle ;
//  la personne accepte ou refuse depuis son compte.
//  Rôles : admin, comptable, lecture (lecture seule, appliquée
//  par CompanyAccessGuard).
// ─────────────────────────────────────────────────────────────
import {
  BadRequestException, ConflictException, ForbiddenException,
  Injectable, Logger, NotFoundException,
} from '@nestjs/common';
import { MemberRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { invitationEmail, signupInvitationEmail } from './member-emails';

const ROLES: MemberRole[] = ['admin', 'comptable', 'lecture'];
const appUrl = () => (process.env.APP_URL || 'https://www.visionrplus.com').replace(/\/$/, '');

@Injectable()
export class CompanyMembersService {
  private readonly logger = new Logger(CompanyMembersService.name);
  constructor(private prisma: PrismaService, private email: EmailService) {}

  /** Titulaire ou membre administrateur accepté. */
  private async assertManager(companyId: string, userId: string) {
    const company = await this.prisma.company.findFirst({ where: { id: companyId, is_active: true } });
    if (!company) throw new NotFoundException('Entreprise introuvable');
    if (company.owner_id === userId) return company;
    const m = await this.prisma.companyMember.findUnique({
      where: { company_id_user_id: { company_id: companyId, user_id: userId } },
    });
    if (m?.accepted_at && m.role === 'admin') return company;
    throw new ForbiddenException('Seuls le titulaire du dossier et les administrateurs gèrent les collaborateurs.');
  }

  private checkRole(role: string): MemberRole {
    if (!ROLES.includes(role as MemberRole)) throw new BadRequestException('Rôle inconnu (admin, comptable ou lecture).');
    return role as MemberRole;
  }

  async list(companyId: string, userId: string) {
    const company = await this.assertManager(companyId, userId);
    const [owner, members] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: company.owner_id }, select: { first_name: true, last_name: true, email: true } }),
      this.prisma.companyMember.findMany({
        where: { company_id: companyId },
        include: { user: { select: { first_name: true, last_name: true, email: true } } },
        orderBy: { created_at: 'asc' },
      }),
    ]);
    return {
      owner,
      members: members.map((m) => ({
        id: m.id, role: m.role, status: m.accepted_at ? 'acceptee' : 'en_attente',
        created_at: m.created_at, accepted_at: m.accepted_at,
        first_name: m.user.first_name, last_name: m.user.last_name, email: m.user.email,
      })),
    };
  }

  async invite(companyId: string, userId: string, rawEmail: string, rawRole: string) {
    const company = await this.assertManager(companyId, userId);
    const role = this.checkRole(rawRole);
    const email = rawEmail.trim().toLowerCase();
    const inviter = await this.prisma.user.findUnique({ where: { id: userId } });
    const inviterName = inviter ? `${inviter.first_name} ${inviter.last_name}`.trim() : 'Un utilisateur';

    const target = await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, is_active: true } });
    if (!target) {
      // Pas de compte : on l'invite à en créer un (aucune donnée du dossier n'est partagée).
      const mail = signupInvitationEmail({ inviter: inviterName, company: company.name, url: `${appUrl()}/auth/register` });
      this.email.send({ to: { email }, ...mail, tags: ['invitation-inscription'] })
        .catch((e) => this.logger.warn(`Invitation inscription non envoyée : ${e?.message}`));
      return {
        status: 'compte_inexistant',
        message: "Cette personne n'a pas encore de compte Vision R+. Nous lui avons envoyé une invitation à créer son compte gratuit avec cette adresse ; ajoutez-la ensuite au dossier.",
      };
    }
    if (target.id === company.owner_id) throw new ConflictException('Cette personne est déjà titulaire du dossier.');

    const existing = await this.prisma.companyMember.findUnique({
      where: { company_id_user_id: { company_id: companyId, user_id: target.id } },
    });
    if (existing?.accepted_at) throw new ConflictException('Cette personne a déjà accès au dossier.');

    const member = existing
      ? await this.prisma.companyMember.update({ where: { id: existing.id }, data: { role, invited_by: userId } })
      : await this.prisma.companyMember.create({ data: { company_id: companyId, user_id: target.id, role, invited_by: userId } });

    const mail = invitationEmail({
      firstName: target.first_name, inviter: inviterName, company: company.name, role, url: `${appUrl()}/settings?tab=invitations`,
    });
    this.email.send({ to: { email: target.email, name: target.first_name }, ...mail, tags: ['invitation-dossier'] })
      .catch((e) => this.logger.warn(`Invitation non envoyée : ${e?.message}`));
    return { status: 'invitation_envoyee', member_id: member.id, message: `Invitation envoyée à ${target.email}. Elle apparaîtra dans son compte jusqu'à ce qu'elle l'accepte.` };
  }

  async changeRole(companyId: string, userId: string, memberId: string, rawRole: string) {
    await this.assertManager(companyId, userId);
    const role = this.checkRole(rawRole);
    const m = await this.prisma.companyMember.findFirst({ where: { id: memberId, company_id: companyId } });
    if (!m) throw new NotFoundException('Collaborateur introuvable');
    if (m.user_id === userId) throw new BadRequestException('Vous ne pouvez pas changer votre propre rôle.');
    await this.prisma.companyMember.update({ where: { id: memberId }, data: { role } });
    return { ok: true };
  }

  async remove(companyId: string, userId: string, memberId: string) {
    const m = await this.prisma.companyMember.findFirst({ where: { id: memberId, company_id: companyId } });
    if (!m) throw new NotFoundException('Collaborateur introuvable');
    // Un membre peut toujours quitter un dossier ; sinon il faut être gestionnaire.
    if (m.user_id !== userId) await this.assertManager(companyId, userId);
    await this.prisma.companyMember.delete({ where: { id: memberId } });
    return { ok: true };
  }

  // ── Côté invité ────────────────────────────────────────────
  async myInvitations(userId: string) {
    const rows = await this.prisma.companyMember.findMany({
      where: { user_id: userId, accepted_at: null, company: { is_active: true } },
      include: {
        company: { select: { id: true, name: true, accounting_system: true, country: true } },
        inviter: { select: { first_name: true, last_name: true, email: true } },
      },
      orderBy: { created_at: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id, role: r.role, created_at: r.created_at, company: r.company,
      inviter: r.inviter ? `${r.inviter.first_name} ${r.inviter.last_name}`.trim() : null,
    }));
  }

  async respond(userId: string, invitationId: string, accept: boolean) {
    const m = await this.prisma.companyMember.findFirst({ where: { id: invitationId, user_id: userId, accepted_at: null } });
    if (!m) throw new NotFoundException('Invitation introuvable ou déjà traitée');
    if (accept) await this.prisma.companyMember.update({ where: { id: m.id }, data: { accepted_at: new Date() } });
    else await this.prisma.companyMember.delete({ where: { id: m.id } });
    return { ok: true };
  }
}
