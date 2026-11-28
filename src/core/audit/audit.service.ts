import { Injectable, BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CriarAuditoriaDto } from './dto/criar-auditoria.dto';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async registrar(dto: CriarAuditoriaDto) {
    try {
      return await this.prisma.logAuditoria.create({
        data: {
          empresaId: dto.empresaId,
          usuarioId: dto.usuarioId,
          acao: dto.acao,
          entidade: dto.entidade,
          entidadeId: dto.entidadeId,
          detalhes: dto.detalhes,
          ip: dto.ip,
        },
      });
    } catch (error) {
      console.error('Erro ao gravar log de auditoria:', error);
    }
  }

  async listarPorEmpresa(empresaId: number) {
    return this.prisma.logAuditoria.findMany({
      where: { empresaId },
      orderBy: [{criadoEm:'desc'},{id:'desc'}],
      select:{id:true,empresaId:true,usuarioId:true,acao:true,entidade:true,entidadeId:true,criadoEm:true},
      take: 100, // Limita aos últimos 100 logs para performance
    });
  }
  async listarPaginada(empresaId:number,filtro:{pagina:number;busca?:string;inicio?:string;fim?:string}){
    const parse=(v:string|undefined)=>{if(!v)return undefined;const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)throw new BadRequestException('Data inválida.');return new Date(d.getTime()+10800000);};
    const inicio=parse(filtro.inicio),fim=parse(filtro.fim);
    if(inicio&&fim&&inicio>fim)throw new BadRequestException('Período inválido.');
    const busca=filtro.busca;
    const where:Prisma.LogAuditoriaWhereInput={empresaId,...(inicio||fim?{criadoEm:{...(inicio?{gte:inicio}:{}),...(fim?{lt:new Date(fim.getTime()+86400000)}:{})}}:{}),...(busca?{OR:[{acao:{contains:busca,mode:'insensitive'}},{entidade:{contains:busca,mode:'insensitive'}},{entidadeId:{contains:busca,mode:'insensitive'}}]}:{})};
    return this.prisma.$transaction(async tx=>{
      const total=await tx.logAuditoria.count({where});const pagina=Math.min(filtro.pagina,Math.max(1,Math.ceil(total/25)));
      // Only structural metadata, never raw legacy details or IP.
      const rows=await tx.logAuditoria.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*25,take:25,select:{id:true,usuarioId:true,acao:true,entidade:true,entidadeId:true,criadoEm:true}});
      const ids=rows.flatMap(r=>r.usuarioId?[r.usuarioId]:[]);
      const users=await tx.usuario.findMany({where:{id:{in:ids},funcionario:{empresaId}},select:{id:true,funcionario:{select:{nome:true}}}});
      const nomes=new Map(users.map(u=>[u.id,u.funcionario.nome]));
      return {total,pagina,limite:25,itens:rows.map(r=>({...r,operador:r.usuarioId?nomes.get(r.usuarioId)??null:null}))};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
}
