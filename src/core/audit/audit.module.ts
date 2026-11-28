import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditoriaOperacionalInterceptor } from './audit-operacional.interceptor';
import { AuditService } from './audit.service';
import { AuditController } from './audit.controller';
import { PrismaModule } from '../prisma/prisma.module'; // Corrigido o caminho e extensão para .module

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [AuditController],
  providers: [AuditService,{provide:APP_INTERCEPTOR,useClass:AuditoriaOperacionalInterceptor}],
  exports: [AuditService],
})
export class AuditModule {}