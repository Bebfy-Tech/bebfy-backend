import { Injectable, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { z } from 'zod';
export async function termosPendentes(prisma:PrismaService,empresaId:number,usuarioId:string){
 const atual=await prisma.saasTermo.findFirst({orderBy:{id:'desc'},select:{id:true}});
 if(!atual)return false;
 return !await prisma.saasTermoAceite.findUnique({where:{termoId_empresaId_usuarioId:{termoId:atual.id,empresaId,usuarioId}},select:{termoId:true}});
}
@Injectable()
export class TermosService{
 constructor(private readonly prisma:PrismaService){}
 async consultar(empresaId:number,usuarioId:string){
  const termo=await this.prisma.saasTermo.findFirst({orderBy:{id:'desc'},select:{id:true,titulo:true,conteudo:true,publicadoEm:true}});
  if(!termo)return {termo:null,pendente:false};
  const aceite=await this.prisma.saasTermoAceite.findUnique({where:{termoId_empresaId_usuarioId:{termoId:termo.id,empresaId,usuarioId}},select:{aceitoEm:true}});
  return {termo,pendente:!aceite,aceitoEm:aceite?.aceitoEm??null};
 }
 async aceitar(empresaId:number,usuarioId:string,body:unknown){
  const dto=z.object({versao:z.number().int().positive(),aceito:z.literal(true)}).strict().safeParse(body);
  if(!dto.success)throw new BadRequestException('Confirme a versão e o aceite.');
  return this.prisma.$transaction(async tx=>{
   const termo=await tx.saasTermo.findFirst({orderBy:{id:'desc'},select:{id:true}});
   if(!termo||termo.id!==dto.data.versao)throw new ConflictException('A versão mudou. Consulte os termos atuais.');
   const usuario=await tx.usuario.findFirst({where:{id:usuarioId,ativo:true,funcionario:{empresaId,ativo:true}},select:{funcionario:{select:{nome:true}}}});
   if(!usuario)throw new ForbiddenException('Usuário não autorizado.');
   return tx.saasTermoAceite.upsert({where:{termoId_empresaId_usuarioId:{termoId:termo.id,empresaId,usuarioId}},create:{termoId:termo.id,empresaId,usuarioId,nomeResponsavel:usuario.funcionario.nome},update:{},select:{termoId:true,aceitoEm:true}});
  });
 }
}
