import {BadRequestException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {diaComercial,exigirVigencia} from './precos-regras';
import {negociarPreco} from './condicoes-regras';
import {consultarModulos} from '../common/modulos/plano-modulos';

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
 private async faixasAutorizadas(tx:Tx,c:CompradorContexto,tabelaId:string|null){
  if(!tabelaId)throw new ForbiddenException('Catálogo comercial indisponível.');
  const tabela=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:c.empresaId,id:tabelaId},select:{id:true,ativo:true,vigenciaInicio:true,vigenciaFim:true}});
  if(!tabela)throw new ForbiddenException('Catálogo comercial indisponível.');
  exigirVigencia(tabela);
  return {empresaId:c.empresaId,tabelaId:tabela.id};
 }
 private produtosAutorizados(faixas:{empresaId:number;tabelaId:string}):Prisma.ProdutoWhereInput{
  return {empresaId:faixas.empresaId,ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{...faixas,minimoUnidades:1}}};
 }
 // The largest free balance of a single sales warehouse, never the sum of
 // different warehouses. This mirrors the order approval constraint.
 private async disponibilidade(tx:Tx,e:number,ids:number[]){
  const modulos=await consultarModulos(tx,e);
  if(!modulos.MULTI_DEPOSITOS)return null;
  const resultado=new Map<number,number>();
  if(!ids.length)return resultado;
  const saldos=await tx.saldoDeposito.findMany({where:{empresaId:e,produtoId:{in:ids},deposito:{empresaId:e,ativo:true,permiteVenda:true}},select:{produtoId:true,depositoId:true,quantidade:true,reservada:true,avariada:true,quarentena:true}});
  // Aggregate expired usable units in SQL rather than loading every lot.
  const vencidos=await tx.$queryRaw<{produtoId:number;depositoId:string;vencido:bigint}[]>`
   SELECT l."produtoId",l."depositoId",SUM(GREATEST(0,l."quantidade"-l."avariada"-l."quarentena")) AS "vencido"
   FROM "LoteProduto" l JOIN "Deposito" d ON d."empresaId"=l."empresaId" AND d."id"=l."depositoId"
   WHERE l."empresaId"=${e} AND l."produtoId" IN (${Prisma.join(ids)}) AND l."dataVencimento"<${diaComercial()} AND l."quantidade">0 AND d."ativo" AND d."permiteVenda"
   GROUP BY l."produtoId",l."depositoId"`;
  const expirados=new Map(vencidos.map(v=>[v.produtoId+':'+v.depositoId,Number(v.vencido)]));
  for(const saldo of saldos){
   const livre=Math.max(0,saldo.quantidade-saldo.reservada-saldo.avariada-saldo.quarentena-(expirados.get(saldo.produtoId+':'+saldo.depositoId)??0));
   resultado.set(saldo.produtoId,Math.max(livre,resultado.get(saldo.produtoId)??0));
  }
  return resultado;
 }
 async categorias(c:CompradorContexto,pagina=1,limite=30){
  this.pagina(pagina,limite);
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c),faixas=await this.faixasAutorizadas(tx,c,perfil.tabelaId);
   const where:Prisma.CategoriaWhereInput={empresaId:c.empresaId,produtos:{some:this.produtosAutorizados(faixas)}};
   const [total,itens]=await Promise.all([tx.categoria.count({where}),tx.categoria.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{nome:'asc'},{id:'asc'}],select:{id:true,nome:true}})]);
   return {total,pagina,limite,itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async foto(c:CompradorContexto,produtoId:number){
  if(!Number.isSafeInteger(produtoId)||produtoId<1||produtoId>2147483647)throw new BadRequestException('Produto inválido.');
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c),faixas=await this.faixasAutorizadas(tx,c,perfil.tabelaId);
   const p=await tx.produto.findFirst({where:{...this.produtosAutorizados(faixas),id:produtoId},select:{foto:{select:{jpeg:true}}}});
   if(!p?.foto)throw new NotFoundException('Foto indisponível.');
   return p.foto.jpeg;
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 // Global eligibility query mirrors negociarPreco's positive rounded total,
 // actual savings and minimum margin, without exposing costs to the client.
 private async idsOfertas(tx:Tx,e:number,tabelaId:string,dia:Date,termo:string,categoriaId:string,pagina:number,limite:number){
  const elegiveis=Prisma.sql`
   FROM "Produto" p
   JOIN "TabelaPrecoAtacado" t ON t."empresaId"=p."empresaId" AND t.id=${tabelaId}
   JOIN "PromocaoPortalB2B" pr ON pr."empresaId"=p."empresaId" AND pr."produtoId"=p.id AND pr."tabelaId"=t.id
   WHERE p."empresaId"=${e} AND p.ativo AND p."portalPublicado" AND p.ncm=p."portalNcmRevisado"
    AND pr.ativo AND pr.inicio<=${dia}::date AND pr.fim>=${dia}::date
    AND pr."descontoBps" BETWEEN 1 AND 9900 AND pr."descontoBps"::numeric/100<=t."descontoMaximo"
    AND NOT EXISTS (SELECT 1 FROM "PromocaoPortalB2B" x WHERE x."empresaId"=p."empresaId" AND x."produtoId"=p.id AND x."tabelaId"=t.id AND x.ativo AND x.inicio<=${dia}::date AND x.fim>=${dia}::date AND x.id<>pr.id)
    AND EXISTS (SELECT 1 FROM "FaixaPrecoAtacado" f WHERE f."empresaId"=p."empresaId" AND f."produtoId"=p.id AND f."tabelaId"=t.id AND f."minimoUnidades"=1)
    AND EXISTS (
      SELECT 1 FROM "FaixaPrecoAtacado" f
      CROSS JOIN LATERAL (SELECT f."precoUnitario"*f."minimoUnidades" AS bruto) br
      CROSS JOIN LATERAL (SELECT round(br.bruto*(1-pr."descontoBps"::numeric/10000),2) AS liquido) vl
      WHERE f."empresaId"=p."empresaId" AND f."produtoId"=p.id AND f."tabelaId"=t.id
       AND f."minimoUnidades" BETWEEN 1 AND 1000000000 AND f."precoUnitario">0 AND p."precoCusto">=0
       AND vl.liquido>0 AND vl.liquido<br.bruto
       AND (t."margemMinima" IS NULL OR (p."precoCusto">0 AND (vl.liquido-p."precoCusto"*f."minimoUnidades")*100>=t."margemMinima"*vl.liquido))
    )
    ${categoriaId?Prisma.sql`AND p."categoriaId"=${categoriaId} AND EXISTS (SELECT 1 FROM "Categoria" c WHERE c.id=p."categoriaId" AND c."empresaId"=p."empresaId")`:Prisma.empty}
    ${termo?Prisma.sql`AND (p.nome ILIKE ${'%'+termo+'%'} OR p.marca ILIKE ${'%'+termo+'%'} OR p."codigoBarras" ILIKE ${'%'+termo+'%'})`:Prisma.empty}`;
  const [contagem,ids]=await Promise.all([
   tx.$queryRaw<{total:bigint}[]>`SELECT count(*) AS total ${elegiveis}`,
   tx.$queryRaw<{id:number}[]>`SELECT p.id ${elegiveis} ORDER BY p.nome ASC,p.id ASC LIMIT ${limite} OFFSET ${(pagina-1)*limite}`,
  ]);
  return {total:Number(contagem[0].total),ids:ids.map(p=>p.id)};
 }
 async catalogo(c:CompradorContexto,pagina=1,limite=20,q='',categoriaId='',somenteOfertas=false){
  this.pagina(pagina,limite);
  if(typeof q!=='string'||q.length>160||typeof categoriaId!=='string'||categoriaId.length>100||typeof somenteOfertas!=='boolean')throw new BadRequestException('Filtros inválidos.');
  return this.db.$transaction(async tx=>{
   const perfil=await this.perfil(tx,c);
   const faixas=await this.faixasAutorizadas(tx,c,perfil.tabelaId);
   const termo=q.trim(),texto={contains:termo,mode:Prisma.QueryMode.insensitive};
   const where:Prisma.ProdutoWhereInput={...this.produtosAutorizados(faixas),...(categoriaId?{categoriaId,categoria:{empresaId:c.empresaId}}:{}),...(termo?{OR:[{nome:texto},{marca:texto},{codigoBarras:texto}]}:{})};
   const dia=diaComercial();
   const ofertas=somenteOfertas?await this.idsOfertas(tx,c.empresaId,faixas.tabelaId,dia,termo,categoriaId,pagina,limite):null;
   const [total,itens]=await Promise.all([
    ofertas?Promise.resolve(ofertas.total):tx.produto.count({where}),
    tx.produto.findMany({where:ofertas?{...this.produtosAutorizados(faixas),id:{in:ofertas.ids}}:where,skip:ofertas?0:(pagina-1)*limite,take:limite,orderBy:[{nome:'asc'},{id:'asc'}],select:{
     id:true,nome:true,marca:true,ml:true,unidadeMedida:true,codigoBarras:true,portalDescricao:true,portalDestaque:true,precoCusto:true,
     categoria:{select:{id:true,nome:true,empresaId:true}},foto:{select:{produtoId:true}},
     embalagens:{where:{empresaId:c.empresaId,ativo:true},select:{id:true,nome:true,fatorConversao:true},orderBy:[{fatorConversao:'asc'},{id:'asc'}]},
     faixasPreco:{where:faixas,select:{minimoUnidades:true,precoUnitario:true},orderBy:{minimoUnidades:'asc'}}
    }})
   ]);
   const ids=itens.map(p=>p.id);
   const [saldo,politica,promocoes]=await Promise.all([
    this.disponibilidade(tx,c.empresaId,ids),
    tx.tabelaPrecoAtacado.findFirstOrThrow({where:{empresaId:c.empresaId,id:faixas.tabelaId},select:{descontoMaximo:true,margemMinima:true}}),
    tx.promocaoPortalB2B.findMany({where:{empresaId:c.empresaId,tabelaId:faixas.tabelaId,produtoId:{in:ids},ativo:true,inicio:{lte:dia},fim:{gte:dia}},select:{id:true,produtoId:true,nome:true,descontoBps:true,fim:true}}),
   ]);
   const porProduto=new Map<number,typeof promocoes>();
   for(const promo of promocoes){const lista=porProduto.get(promo.produtoId)??[];lista.push(promo);porProduto.set(promo.produtoId,lista)}
   function faixaPublica(f:{minimoUnidades:number;precoUnitario:Prisma.Decimal},custo:Prisma.Decimal,ativas:typeof promocoes){
    if(!ativas.length)return f;
    if(ativas.length!==1)return {...f,promocaoIndisponivel:true};
    const promo=ativas[0];
    try{
     // Exact rounded total for the advertised threshold, not a rounded unit
     // value multiplied on the client. Same policy as the checkout engine.
     const v=negociarPreco(f.precoUnitario,custo,f.minimoUnidades,promo.descontoBps/100,politica.descontoMaximo,politica.margemMinima);
     if(!v.descontoValor.gt(0))return f;
     return {...f,promocao:{nome:promo.nome,descontoBps:promo.descontoBps,fim:promo.fim.toISOString().slice(0,10),bruto:v.bruto.toString(),total:v.total.toString(),economia:v.descontoValor.toString()}};
    }catch(err){if(!(err instanceof BadRequestException))throw err;return {...f,promocaoIndisponivel:true}}
   }
   const estado=(produtoId:number,unidades:number)=>saldo===null?'SOB_CONSULTA':(saldo.get(produtoId)??0)>=unidades?'DISPONIVEL':'INDISPONIVEL';
   return {total,pagina,limite,pedidoMinimo:perfil.pedidoMinimo,itens:itens.map(({foto,faixasPreco,embalagens,categoria,precoCusto,...p})=>({...p,categoria:categoria?.empresaId===c.empresaId?{id:categoria.id,nome:categoria.nome}:null,temFoto:Boolean(foto),faixas:faixasPreco.map(f=>faixaPublica(f,precoCusto,porProduto.get(p.id)??[])),disponibilidade:estado(p.id,1),embalagens:embalagens.map(b=>({...b,disponibilidade:estado(p.id,b.fatorConversao)}))})),aviso:'Preços e disponibilidade indicativos; sujeitos à validação e aprovação do pedido.'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async pedidos(c:CompradorContexto,pagina=1,limite=20){
  this.pagina(pagina,limite);
  return this.db.$transaction(async tx=>{
   await this.perfil(tx,c);
   const where={empresaId:c.empresaId,perfilId:c.perfilId,solicitacaoPortal:{is:null}};
   const [total,itens]=await Promise.all([tx.pedidoAtacado.count({where}),tx.pedidoAtacado.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{criadoEm:'desc'},{id:'desc'}],select:pedidoSelect})]);
   return {total,pagina,limite,itens};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async pedido(c:CompradorContexto,id:string){
  return this.db.$transaction(async tx=>{
   await this.perfil(tx,c);
   const p=await tx.pedidoAtacado.findFirst({where:{empresaId:c.empresaId,perfilId:c.perfilId,id,solicitacaoPortal:{is:null}},select:pedidoSelect});
   if(!p)throw new NotFoundException('Pedido não encontrado.');
   return p;
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
