import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {exigirVigencia} from './precos-regras';
import {testeExpirado} from '../core/auth/teste-acesso';

type Tx=Prisma.TransactionClient;
// Server-owned context only. No controller or module release in this change.
type Contexto=Readonly<{empresaId:number;compradorId:string;perfilId:string}>;
const item=z.object({produtoId:z.number().int().min(1).max(2147483647),embalagemId:z.string().trim().min(1).max(80).nullable(),quantidade:z.number().int().min(1).max(1000000)}).strict();
const itens=z.array(item).max(100).refine(v=>new Set(v.map(i=>i.produtoId)).size===v.length);
const salvarDto=z.object({revisao:z.number().int().min(0).max(2147483646),itens}).strict();
type Linha={produtoId:number;embalagemId:string|null;quantidade:number};
function validarItens(dados:unknown):Linha[]{
 const v=itens.safeParse(dados);
 if(!v.success)throw new BadRequestException('Itens inválidos ou duplicados.');
 return v.data.map(i=>({produtoId:i.produtoId,embalagemId:i.embalagemId??null,quantidade:i.quantidade}));
}
@Injectable()
export class PortalB2BCarrinhoService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async perfil(tx:Tx,c:Contexto){
  const conta=await tx.compradorPortalB2B.findFirst({where:{empresaId:c.empresaId,id:c.compradorId,perfilId:c.perfilId,situacao:'ATIVO',emailConfirmadoEm:{not:null},senhaHash:{not:null},perfil:{empresaId:c.empresaId,ativo:true,cliente:{empresaId:c.empresaId,ativo:true}}},select:{empresa:{select:{status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true}},perfil:{select:{id:true,tabelaId:true,pedidoMinimo:true,revisao:true}}}});
  if(!conta?.perfil||!['ATIVA','EM_TESTE'].includes(conta.empresa.status)||testeExpirado(conta.empresa)||conta.empresa.inadimplente&&(!conta.empresa.liberacaoFinanceiraAte||conta.empresa.liberacaoFinanceiraAte.getTime()<=Date.now()))throw new UnauthorizedException('Acesso indisponível.');
  if(!conta.perfil.tabelaId)throw new ForbiddenException('Condições comerciais indisponíveis.');
  return {...conta.perfil,tabelaId:conta.perfil.tabelaId};
 }
 private async cotar(tx:Tx,c:Contexto,perfil:Awaited<ReturnType<PortalB2BCarrinhoService['perfil']>>,linhas:Linha[]){
  const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:c.empresaId,id:perfil.tabelaId},select:{id:true,ativo:true,vigenciaInicio:true,vigenciaFim:true,revisao:true}});
  if(!tabela)throw new ForbiddenException('Condições comerciais indisponíveis.');
  exigirVigencia(tabela);
  const autorizados=linhas.length?await tx.produto.findMany({where:{empresaId:c.empresaId,id:{in:linhas.map(i=>i.produtoId)},ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{empresaId:c.empresaId,tabelaId:tabela.id,minimoUnidades:1}}},select:{id:true}}):[];
  const ids=new Set(autorizados.map(p=>p.id));
  const resultado=[];
  let total=new Prisma.Decimal(0);
  for(const linha of linhas){
   if(!ids.has(linha.produtoId)){resultado.push({...linha,situacao:'INDISPONIVEL' as const});continue;}
   try{
    const r=await this.comercial.calcular(tx,c.empresaId,{...linha,tabelaId:tabela.id,descontoPercentual:0});
    total=total.plus(r.total);
    resultado.push({...linha,situacao:'COTADO' as const,nome:r.produtoNome,embalagemNome:r.embalagemNome,unidades:r.unidades,precoUnitario:r.precoUnitario.toString(),precoEmbalagem:r.precoEmbalagem.toString(),total:r.total.toString()});
   }catch(err){
    if(!(err instanceof BadRequestException||err instanceof NotFoundException))throw err;
    // Do not disclose margin/cost or other internal validation details.
    resultado.push({...linha,situacao:'INDISPONIVEL' as const});
   }
  }
  const todosCotados=resultado.every(i=>i.situacao==='COTADO'),dentroLimites=total.lte('9999999999999999.99');
  return {itens:resultado,subtotalCotado:total.toString(),total:todosCotados&&dentroLimites?total.toString():null,pedidoMinimo:perfil.pedidoMinimo.toString(),minimoAtingido:todosCotados&&dentroLimites&&linhas.length>0&&total.gte(perfil.pedidoMinimo),revisaoPerfil:perfil.revisao,revisaoTabela:tabela.revisao,aviso:'Cotação indicativa. Estoque, atendimento e condições serão revalidados antes do pedido.'};
 }
 async consultar(c:Contexto){
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c);
   const row=await tx.carrinhoCompradorPortal.findUnique({where:{empresaId_compradorId:{empresaId:c.empresaId,compradorId:c.compradorId}}});
   return {revisao:row?.revisao??0,atualizadoEm:row?.atualizadoEm??null,...await this.cotar(tx,c,perfil,validarItens(row?.itens??[]))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvar(c:Contexto,dados:unknown){
  const v=salvarDto.safeParse(dados);if(!v.success)throw new BadRequestException('Carrinho inválido.');
  const linhas=validarItens(v.data.itens);
  return this.comercial.serial(async tx=>{
   const perfil=await this.perfil(tx,c);
   const where={empresaId_compradorId:{empresaId:c.empresaId,compradorId:c.compradorId}};
   const anterior=await tx.carrinhoCompradorPortal.findUnique({where});
   if((anterior?.revisao??0)!==v.data.revisao)throw new ConflictException('Carrinho alterado em outro dispositivo. Atualize a consulta.');
   const cotacao=await this.cotar(tx,c,perfil,linhas);
   // Allow removal of stale lines, but do not introduce or change unauthorized lines.
   const antigas=validarItens(anterior?.itens??[]);
   if(cotacao.itens.some(i=>i.situacao==='INDISPONIVEL'&&!antigas.some(a=>a.produtoId===i.produtoId&&a.embalagemId===i.embalagemId&&a.quantidade===i.quantidade)))throw new BadRequestException('Um ou mais itens indisponíveis.');
   const persistir:Prisma.InputJsonValue=linhas.map(i=>({...i}));
   const row=anterior?await tx.carrinhoCompradorPortal.update({where,data:{itens:persistir,revisao:{increment:1}}}):await tx.carrinhoCompradorPortal.create({data:{empresaId:c.empresaId,compradorId:c.compradorId,itens:persistir,revisao:1}});
   return {revisao:row.revisao,atualizadoEm:row.atualizadoEm,...cotacao};
  });
 }
}
