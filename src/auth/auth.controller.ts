// ── auth/auth.controller.ts ───────────────────────────────────
import {
  Controller, Post, Get, Patch, Body, Req,
  UseGuards, HttpCode, HttpStatus,
} from '@nestjs/common';
import type { Request } from 'express';
import { IsEmail, IsString, MinLength, MaxLength } from 'class-validator';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Throttle }      from '@nestjs/throttler';
import { AuthService }   from './auth.service';
import { AccountClosureService } from './account-closure.service';
import { RegisterDto, LoginDto, AcceptTermsDto } from './dto/auth.dto';
import { JwtAuthGuard }  from '../common/guards/jwt-auth.guard';
import { GetUser }       from '../common/decorators';

class ChangePasswordDto {
  @IsString() current_password: string;
  @IsString() @MinLength(8) new_password: string;
}

class ForgotPasswordDto {
  @IsEmail({}, { message: 'Email invalide' }) email: string;
}

class ResetPasswordDto {
  @IsString() @MaxLength(2000) token: string;
  @IsString() @MinLength(8, { message: 'Mot de passe : 8 caractères minimum' }) new_password: string;
}

class CloseAccountDto {
  @IsString() password: string;
  @IsString() confirmation: string;   // doit valoir « SUPPRIMER »
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private closure: AccountClosureService,
  ) {}

  // Fermeture du compte par son titulaire (données conservées 90 jours puis supprimées)
  @Post('close-account')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Fermer mon compte (suppression définitive après 90 jours)' })
  closeAccount(@GetUser('id') userId: string, @Body() dto: CloseAccountDto, @Req() req: Request) {
    return this.closure.close(userId, dto.password, dto.confirmation, { ip: req.ip });
  }

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })   // 10 inscriptions / min / IP
  @ApiOperation({ summary: 'Créer un compte Vision R+' })
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.register(dto, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }

  // Acceptation d'une nouvelle version des CGU/CGV par un utilisateur existant
  @Post('accept-terms')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accepter la version en vigueur des conditions générales' })
  acceptTerms(@GetUser('id') userId: string, @Body() dto: AcceptTermsDto, @Req() req: Request) {
    return this.authService.acceptTerms(userId, dto.version, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }

  @Post('login')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })   // 20 essais / min / IP (+ blocage par compte)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Connexion et récupération des tokens JWT' })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recevoir un lien de réinitialisation du mot de passe' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.requestPasswordReset(dto.email);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Choisir un nouveau mot de passe avec le lien reçu par email' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.new_password);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Profil de l\'utilisateur connecté' })
  getMe(@GetUser('id') userId: string) {
    return this.authService.getMe(userId);
  }

  @Patch('change-password')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Changer le mot de passe' })
  changePassword(
    @GetUser('id') userId: string,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(userId, dto.current_password, dto.new_password);
  }
}
