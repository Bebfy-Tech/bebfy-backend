import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';

const publicarDto=z.object({revisao:z.number().int().min(0).max(2147483646),publicado:z.boolean(),destaque:z.boolean(),descricao:z.string().trim().max(1000).nullable(),revisaoComercialConfirmada:z.boolean()}).strict();
const selectProduto={id:true,nome:true,marca:true,ncm:true,ativo:true,categoria:{select:{id:true,nome:true}},foto:{select:{produtoId:true}},portalPublicado:true,portalNcmRevisado:true,portalDescricao:true,portalDestaque:true,portalRevisao:true} as const;
// Conservative first gate, not a complete regulatory classification.
// Missing/changed NCM and chapter 24 must never be served in the portal.
export function ncmInicialPermitido(ncm:string|null):boolean{return typeof ncm==='string'&&/^\d{8}$/.test(ncm)&&!ncm.startsWith('24')}
@Injectable()
export class PortalB2BVitrineService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async gestor(tx:Prisma.TransactionClient,empresaId:number,usuarioId:string){
  const ator=await tx.usuario.findFirst({where:{id:usuarioId,ativo:true,primeiroAcesso:false,funcionario:{empresaId,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR','GERENTE']}}},select:{id:true}});
  if(!ator)throw new ForbiddenException('Gestão da vitrine restrita aos gestores.');
 }
 async listar(empresaId:number,usuarioId:string,pagina=1,limite=20,q=''){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000||!Number.isSafeInteger(limite)||limite<1||limite>50||typeof q!=='string'||q.length>160)throw new BadRequestException('Filtros inválidos.');
  return this.db.$transaction(async tx=>{
   await this.gestor(tx,empresaId,usuarioId);
   const texto={contains:q.trim(),mode:Prisma.QueryMode.insensitive};
   const where:Prisma.ProdutoWhereInput={empresaId,...(q.trim()?{OR:[{nome:texto},{marca:texto},{codigoBarras:texto}]}:{})};
   const [total,rows]=await Promise.all([tx.produto.count({where}),tx.produto.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{nome:'asc'},{id:'asc'}],select:selectProduto})]);
   return {total,pagina,limite,itens:rows.map(p=>({...p,publicacaoEfetiva:p.ativo&&p.portalPublicado&&ncmInicialPermitido(p.ncm)&&p.ncm===p.portalNcmRevisado}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvar(empresaId:number,usuarioId:string,produtoId:number,dados:unknown){
  const v=publicarDto.safeParse(dados);if(!v.success)throw new BadRequestException('Configuração inválida.');
  const d=v.data;
  if(!d.publicado&&d.destaque)throw new BadRequestException('Somente produto publicado pode ser destacado.');
  return this.comercial.serial(async tx=>{
   await this.gestor(tx,empresaId,usuarioId);
   const p=await tx.produto.findFirst({where:{empresaId,id:produtoId},select:selectProduto});
   if(!p)throw new NotFoundException('Produto não encontrado.');
   if(p.portalRevisao!==d.revisao)throw new ConflictException('Vitrine alterada. Atualize a consulta.');
   if(d.publicado&&(!p.ativo||!ncmInicialPermitido(p.ncm)||!d.revisaoComercialConfirmada))throw new BadRequestException('Produto não elegível à publicação ou revisão comercial pendente.');
   const novo=await tx.produto.update({where:{empresaId_id:{empresaId,id:produtoId}},data:{portalPublicado:d.publicado,portalNcmRevisado:d.publicado?p.ncm:null,portalDescricao:d.descricao||null,portalDestaque:d.destaque,portalRevisao:{increment:1}},select:selectProduto});
   await this.comercial.audit(tx,empresaId,usuarioId,'ProdutoPortalB2B',String(produtoId),'CONFIGURAR_VITRINE',{publicado:d.publicado,destaque:d.destaque,revisao:novo.portalRevisao,ncmRevisado:novo.portalNcmRevisado});
   return novo;
  });
 }
}
