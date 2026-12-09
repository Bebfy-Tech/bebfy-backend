import {BadRequestException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {exigirVigencia} from './precos-regras';

type Tx=Prisma.TransactionClient;
// This context is server-owned. Never construct it from buyer-supplied query/body parameters.
// Internal service only: no public controller or module entitlement is enabled by this change.
type CompradorContexto=Readonly<{empresaId:number;perfilId:string}>;
const pedidoSelect={id:true,status:true,faseOperacional:true,total:true,criadoEm:true,atualizadoEm:true} as const;
@Injectable()
export class PortalB2BLeituraService{
 constructor(private readonly db:PrismaService){}
 private pagina(pagina:number,limite:number){
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000||!Number.isSafeInteger(limite)||limite<1||limite>50)throw new BadRequestException('Paginação inválida.');
 }
 private async perfil(tx:Tx,c:CompradorContexto){
  const p=await tx.perfilClienteB2B.findFirst({where:{empresaId:c.empresaId,id:c.perfilId,ativo:true,cliente:{empresaId:c.empresaId,ativo:true}},select:{id:true,tabelaId:true,pedidoMinimo:true,prazoDias:true,cliente:{select:{nome:true}}}});
  if(!p)throw new ForbiddenException('Perfil comercial indisponível.');
  return p;
 }
 async catalogo(c:CompradorContexto,pagina=1,limite=20,q='',categoriaId=''){
  this.pagina(pagina,limite);
  if(typeof q!=='string'||q.length>160||typeof categoriaId!=='string'||categoriaId.length>100)throw new BadRequestException('Filtros inválidos.');
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c);
   if(!perfil.tabelaId)throw new ForbiddenException('Catálogo comercial indisponível.');
   const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:c.empresaId,id:perfil.tabelaId},select:{id:true,ativo:true,vigenciaInicio:true,vigenciaFim:true,revisao:true}});
   if(!tabela)throw new ForbiddenException('Catálogo comercial indisponível.');
   exigirVigencia(tabela);
   const faixas={empresaId:c.empresaId,tabelaId:tabela.id};
   const termo=q.trim(),texto={contains:termo,mode:Prisma.QueryMode.insensitive};
   const where:Prisma.ProdutoWhereInput={empresaId:c.empresaId,ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{...faixas,minimoUnidades:1}},...(categoriaId?{categoriaId,categoria:{empresaId:c.empresaId}}:{}),...(termo?{OR:[{nome:texto},{marca:texto},{codigoBarras:texto}]}:{})};
   const [total,itens]=await Promise.all([
    tx.produto.count({where}),
    tx.produto.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{nome:'asc'},{id:'asc'}],select:{
     id:true,nome:true,marca:true,ml:true,unidadeMedida:true,codigoBarras:true,portalDescricao:true,portalDestaque:true,
     categoria:{select:{id:true,nome:true}},foto:{select:{produtoId:true}},
     embalagens:{where:{empresaId:c.empresaId,ativo:true},select:{id:true,nome:true,fatorConversao:true},orderBy:[{fatorConversao:'asc'},{id:'asc'}]},
     faixasPreco:{where:faixas,select:{minimoUnidades:true,precoUnitario:true},orderBy:{minimoUnidades:'asc'}}
    }})
   ]);
   return {total,pagina,limite,pedidoMinimo:perfil.pedidoMinimo,itens:itens.map(({foto,faixasPreco,...p})=>({...p,temFoto:Boolean(foto),faixas:faixasPreco})),aviso:'Preços de referência sujeitos à validação comercial do pedido. Disponibilidade não confirmada.'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async pedidos(c:CompradorContexto,pagina=1,limite=20){
  this.pagina(pagina,limite);
  return this.db.$transaction(async tx=>{
   await this.perfil(tx,c);
   const where={empresaId:c.empresaId,perfilId:c.perfilId};
   const [total,itens]=await Promise.all([tx.pedidoAtacado.count({where}),tx.pedidoAtacado.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{criadoEm:'desc'},{id:'desc'}],select:pedidoSelect})]);
   return {total,pagina,limite,itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async pedido(c:CompradorContexto,id:string){
  return this.db.$transaction(async tx=>{
   await this.perfil(tx,c);
   const p=await tx.pedidoAtacado.findFirst({where:{empresaId:c.empresaId,perfilId:c.perfilId,id},select:pedidoSelect});
   if(!p)throw new NotFoundException('Pedido não encontrado.');
   return p;
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
