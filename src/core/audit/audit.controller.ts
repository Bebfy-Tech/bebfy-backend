import { Controller, Get, UseGuards, Req, Query, ForbiddenException, BadRequestException } from '@nestjs/common';
import { AuditService } from './audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { z } from 'zod';
const filtro=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),busca:z.string().trim().max(100).optional(),inicio:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),fim:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()}).strict();
@UseGuards(JwtAuthGuard,TenantGuard)
@Controller('auditoria')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}
  private exigirGestor(req:any){if(!['PROPRIETARIO','ADMINISTRADOR'].includes(req.user?.cargo))throw new ForbiddenException('Auditoria restrita ao proprietário e administrador.');}
  @Get()
  listarLogs(@CurrentTenant() empresaId:number,@Req() req:any){this.exigirGestor(req);return this.auditService.listarPorEmpresa(empresaId);}
  @Get('paginada')
  listarPaginada(@CurrentTenant() empresaId:number,@Req() req:any,@Query() query:unknown){
    this.exigirGestor(req);const r=filtro.safeParse(query);if(!r.success)throw new BadRequestException('Filtros de auditoria inválidos.');
    return this.auditService.listarPaginada(empresaId,r.data);
  }
}
