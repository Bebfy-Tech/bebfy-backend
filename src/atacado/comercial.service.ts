import {codigoCupomDto} from './cupom-portal-regras';
import {expandirCombo,exigirComposicaoCombo} from './combo-portal-regras';
import type {SelecaoCombo,LinhaCombo} from './combo-portal-regras';
import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {intervaloMes,percentualMeta} from './metas-regras';
import {analisarCredito} from './credito-operacional';
import {negociarPreco} from './condicoes-regras';
import {dataComercial,diaComercial,exigirVigencia,precoVolume,validarFaixas} from './precos-regras';
import type {TabelaDto,FaixaDto,VendedorDto,PerfilDto,SimularDto} from './comercial.dto';
import {consultarComProtecao,lerDocumentosClientesPiloto,lerVinculosDocumentosPiloto} from '../common/seguranca/documento-leitura';
import {chavesDocumentosPiloto} from '../common/seguranca/documento-piloto';
type Tx=Prisma.TransactionClient;
const clienteSelect={id:true,empresaId:true,nome:true,codigoCliente:true,tipoPessoa:true,cpfCnpj:true,ativo:true,modalidadeCredito:true,limiteCredito:true,saldoDevedor:true} satisfies Prisma.ClienteSelect;
const funcionarioSelect={id:true,nome:true,codigo:true,ativo:true} satisfies Prisma.FuncionarioSelect;
const perfilInclude={cliente:{select:clienteSelect},tabela:{select:{id:true,nome:true,ativo:true}},vendedor:{include:{funcionario:{select:funcionarioSelect}}}} satisfies Prisma.PerfilClienteB2BInclude;
@Injectable()
export class ComercialService {
 constructor(private readonly db:PrismaService){}
 async serial<T>(fn:(tx:Tx)=>Promise<T>){try{return await this.db.$transaction(fn,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:20000})}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&(['P2002','P2034'].includes(e.code)||(e.code==='P2010'&&['40001','40P01'].includes(String(e.meta?.code)))))throw new ConflictException('Registro duplicado ou alterado por outro operador. Atualize a consulta.');throw e}}
 async audit(tx:Tx,e:number,ator:string,entidade:string,id:string,acao:string,detalhes:unknown){await tx.logAuditoria.create({data:{empresaId:e,usuarioId:ator,entidade,entidadeId:id,acao,detalhes:JSON.stringify(detalhes)}})}
 async tabelas(e:number,pagina:number,q:string){const where={empresaId:e,nome:{contains:q,mode:'insensitive' as const}};const [total,itens]=await this.db.$transaction([this.db.tabelaPrecoAtacado.count({where}),this.db.tabelaPrecoAtacado.findMany({where,orderBy:[{nome:'asc'},{id:'asc'}],skip:(pagina-1)*30,take:30,include:{_count:{select:{faixas:true,clientes:true}}}})]);return {total,pagina,limite:30,itens}}
 async tabela(tx:Tx,e:number,id:string){const t=await tx.tabelaPrecoAtacado.findFirst({where:{empresaId:e,id}});if(!t)throw new NotFoundException('Tabela não encontrada.');return t}
 async faixas(e:number,id:string,pagina:number,q:string){await this.tabela(this.db,e,id);const where={empresaId:e,tabelaId:id,produto:{nome:{contains:q,mode:'insensitive' as const}}};const [total,itens]=await this.db.$transaction([this.db.faixaPrecoAtacado.count({where}),this.db.faixaPrecoAtacado.findMany({where,include:{produto:{select:{id:true,nome:true,ativo:true,unidadeMedida:true}}},orderBy:[{produtoId:'asc'},{minimoUnidades:'asc'}],skip:(pagina-1)*100,take:100})]);return {total,pagina,limite:100,itens}}
 async salvarTabela(e:number,ator:string,d:TabelaDto,id?:string,rev?:number){const ini=d.vigenciaInicio?dataComercial(d.vigenciaInicio):null,fim=d.vigenciaFim?dataComercial(d.vigenciaFim):null;if(ini&&fim&&ini>fim)throw new BadRequestException('Vigência final anterior à inicial.');const dados={...d,vigenciaInicio:ini,vigenciaFim:fim};return this.serial(async tx=>{let t;if(id){const anterior=await this.tabela(tx,e,id);if(anterior.revisao!==rev)throw new ConflictException('Tabela alterada.');t=await tx.tabelaPrecoAtacado.update({where:{id},data:{...dados,revisao:{increment:1}}});await this.audit(tx,e,ator,'TabelaPrecoAtacado',t.id,'ALTERAR_TABELA_PRECO',{anterior,atual:t})}else{t=await tx.tabelaPrecoAtacado.create({data:{empresaId:e,...dados}});await this.audit(tx,e,ator,'TabelaPrecoAtacado',t.id,'CRIAR_TABELA_PRECO',t)}return t})}
 async salvarFaixas(e:number,ator:string,id:string,d:FaixaDto){const faixas=d.faixas.length?validarFaixas(d.faixas):[];return this.serial(async tx=>{const t=await this.tabela(tx,e,id);if(t.revisao!==d.revisao)throw new ConflictException('Tabela alterada.');const p=await tx.produto.findFirst({where:{empresaId:e,id:d.produtoId}});if(!p||(!p.ativo&&faixas.length))throw new BadRequestException('Produto indisponível.');const anterior=await tx.faixaPrecoAtacado.findMany({where:{empresaId:e,tabelaId:id,produtoId:p.id}});await tx.faixaPrecoAtacado.deleteMany({where:{empresaId:e,tabelaId:id,produtoId:p.id}});if(faixas.length)await tx.faixaPrecoAtacado.createMany({data:faixas.map(f=>({empresaId:e,tabelaId:id,produtoId:p.id,...f}))});const atual=await tx.tabelaPrecoAtacado.update({where:{id},data:{revisao:{increment:1}}});await this.audit(tx,e,ator,'TabelaPrecoAtacado',id,'ALTERAR_FAIXAS_PRECO',{produtoId:p.id,anterior,faixas});return atual})}
 async calcular(tx:Tx,e:number,d:SimularDto){const t=await this.tabela(tx,e,d.tabelaId);exigirVigencia(t);const p=await tx.produto.findFirst({where:{empresaId:e,id:d.produtoId,ativo:true},select:{id:true,nome:true,unidadeMedida:true,precoCusto:true}});if(!p)throw new BadRequestException('Produto indisponível.');const emb=d.embalagemId?await tx.produtoEmbalagem.findFirst({where:{empresaId:e,produtoId:p.id,id:d.embalagemId,ativo:true}}):null;if(d.embalagemId&&!emb)throw new BadRequestException('Embalagem indisponível.');const fator=emb?.fatorConversao??1,unidades=d.quantidade*fator;const fs=await tx.faixaPrecoAtacado.findMany({where:{empresaId:e,tabelaId:t.id,produtoId:p.id}});if(!fs.length)throw new BadRequestException('Produto sem preço nesta tabela.');const v=precoVolume(fs,unidades);const negociacao=negociarPreco(v.precoUnitario,p.precoCusto,unidades,d.descontoPercentual??0,t.descontoMaximo,t.margemMinima);return {...v,...negociacao,tabelaId:t.id,tabelaRevisao:t.revisao,produtoId:p.id,produtoNome:p.nome,unidade:p.unidadeMedida,embalagemId:emb?.id??null,embalagemNome:emb?.nome??p.unidadeMedida,fator,quantidade:d.quantidade,unidades,precoEmbalagem:v.precoUnitario.mul(fator)}}
 // Server-owned campaign pricing; never combine with a manual discount.
 async calcularPortal(tx:Tx,e:number,d:Omit<SimularDto,'descontoPercentual'>,dia=diaComercial()){
  const rows=await tx.promocaoPortalB2B.findMany({where:{empresaId:e,tabelaId:d.tabelaId,produtoId:d.produtoId,ativo:true,inicio:{lte:dia},fim:{gte:dia}},take:2,select:{id:true,revisao:true,nome:true,descontoBps:true,inicio:true,fim:true}});
  if(rows.length>1)throw new ConflictException('Condições promocionais conflitantes.');
  const p=rows[0],r=await this.calcular(tx,e,{...d,descontoPercentual:p?p.descontoBps/100:0});
  return {...r,...(p?{promocao:{id:p.id,revisao:p.revisao,nome:p.nome,descontoBps:p.descontoBps,inicio:p.inicio.toISOString().slice(0,10),fim:p.fim.toISOString().slice(0,10)}}:{})};
 }
 async calcularComboPortal(tx:Tx,e:number,tabelaId:string,selecao:SelecaoCombo,dia=diaComercial(),esperadas?:LinhaCombo[]){
  const p=await tx.comboPortalB2B.findFirst({where:{empresaId:e,tabelaId,id:selecao.id,revisao:selecao.revisao,ativo:true,inicio:{lte:dia},fim:{gte:dia}},include:{itens:true}});
  if(!p)throw new ConflictException('Combo alterado, encerrado ou indisponível. Selecione novamente.');
  const linhas=expandirCombo(p.itens,selecao.quantidade);
  if(esperadas)exigirComposicaoCombo(linhas,esperadas);
  const autorizados=await tx.produto.count({where:{empresaId:e,id:{in:linhas.map(i=>i.produtoId)},ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{empresaId:e,tabelaId,minimoUnidades:1}}}});
  if(autorizados!==linhas.length)throw new ConflictException('Componente do combo indisponível.');
  const combo={...selecao,nome:p.nome,descontoBps:p.descontoBps,inicio:p.inicio.toISOString().slice(0,10),fim:p.fim.toISOString().slice(0,10)};
  const precos=[];
  for(const linha of linhas)precos.push({...await this.calcular(tx,e,{...linha,tabelaId,descontoPercentual:p.descontoBps/100}),combo});
  return {combo,linhas,precos};
 }
 async calcularCupomPortal(tx:Tx,e:number,tabelaId:string,compradorId:string,codigo:string,linhas:{produtoId:number;embalagemId?:string|null;quantidade:number}[],dia=diaComercial()){
  const v=codigoCupomDto.safeParse(codigo);
  if(!v.success||!linhas.length)throw new BadRequestException('Cupom indisponível.');
  const p=await tx.cupomPortalB2B.findFirst({where:{empresaId:e,tabelaId,codigo:v.data,ativo:true,inicio:{lte:dia},fim:{gte:dia}}});
  if(!p)throw new ConflictException('Cupom indisponível.');
  const [totalUsos,usosComprador,promocao]=await Promise.all([
   tx.usoCupomPortalB2B.count({where:{empresaId:e,cupomId:p.id}}),
   tx.usoCupomPortalB2B.count({where:{empresaId:e,cupomId:p.id,compradorId}}),
   tx.promocaoPortalB2B.findFirst({where:{empresaId:e,tabelaId,produtoId:{in:linhas.map(i=>i.produtoId)},ativo:true,inicio:{lte:dia},fim:{gte:dia}},select:{id:true}})
  ]);
  if(totalUsos>=p.limiteTotal||usosComprador>=p.limitePorComprador||promocao)throw new ConflictException('Cupom indisponível ou incompatível com as ofertas do pedido.');
  const ids=linhas.map(i=>i.produtoId);
  if(new Set(ids).size!==ids.length||await tx.produto.count({where:{empresaId:e,id:{in:ids},ativo:true,portalPublicado:true,ncm:{equals:this.db.produto.fields.portalNcmRevisado},faixasPreco:{some:{empresaId:e,tabelaId,minimoUnidades:1}}}})!==ids.length)throw new ConflictException('Itens indisponíveis.');
  const cupom={id:p.id,codigo:p.codigo,nome:p.nome,revisao:p.revisao,descontoBps:p.descontoBps,inicio:p.inicio.toISOString().slice(0,10),fim:p.fim.toISOString().slice(0,10),pedidoMinimoCentavos:p.pedidoMinimoCentavos};
  const precos=[];
  for(const linha of linhas)precos.push({...await this.calcular(tx,e,{...linha,embalagemId:linha.embalagemId??null,tabelaId,descontoPercentual:p.descontoBps/100}),cupom});
  const bruto=precos.reduce((n,i)=>n.plus(i.bruto),new Prisma.Decimal(0)),total=precos.reduce((n,i)=>n.plus(i.total),new Prisma.Decimal(0)),economia=bruto.minus(total).toDecimalPlaces(2);
  if(bruto.mul(100).lt(p.pedidoMinimoCentavos)||economia.lte(0)||total.gt('9999999999999999.99')||economia.gt('9999999999999999.99'))throw new BadRequestException('Pedido não atende às condições do cupom.');
  return {cupom,precos,bruto,total,economia};
 }
 async duplicar(e:number,ator:string,id:string,rev:number,nome:string){return this.serial(async tx=>{
  const t=await this.tabela(tx,e,id);if(t.revisao!==rev)throw new ConflictException('Tabela alterada.');
  const fs=await tx.faixaPrecoAtacado.findMany({where:{empresaId:e,tabelaId:id,produto:{ativo:true}},take:10001});
  if(fs.length>10000)throw new BadRequestException('Tabela excede o limite de 10.000 faixas para duplicação.');
  const nova=await tx.tabelaPrecoAtacado.create({data:{empresaId:e,nome,descricao:t.descricao,ativo:false,margemMinima:t.margemMinima,descontoMaximo:t.descontoMaximo}});
  if(fs.length)await tx.faixaPrecoAtacado.createMany({data:fs.map(x=>({empresaId:e,tabelaId:nova.id,produtoId:x.produtoId,minimoUnidades:x.minimoUnidades,precoUnitario:x.precoUnitario}))});
  await this.audit(tx,e,ator,'TabelaPrecoAtacado',nova.id,'DUPLICAR_TABELA_PRECO',{origem:id,revisaoOrigem:rev,faixas:fs.length});return nova;
 })}
 async editarMassa(e:number,ator:string,id:string,d:{revisao:number;produtoIds:number[];percentual:number;motivo:string}){
  if(new Set(d.produtoIds).size!==d.produtoIds.length)throw new BadRequestException('Produtos repetidos.');
  return this.serial(async tx=>{
   const t=await this.tabela(tx,e,id);if(t.revisao!==d.revisao)throw new ConflictException('Tabela alterada.');
   const rows=await tx.faixaPrecoAtacado.findMany({where:{empresaId:e,tabelaId:id,produtoId:{in:d.produtoIds},produto:{ativo:true}},orderBy:[{produtoId:'asc'},{minimoUnidades:'asc'}]});
   if(new Set(rows.map(x=>x.produtoId)).size!==d.produtoIds.length)throw new BadRequestException('Produto inativo ou sem faixa na tabela.');
   if(rows.length>1000)throw new BadRequestException('Limite de 1.000 faixas por operação.');
   const fator=new Prisma.Decimal(d.percentual).div(100).plus(1);
   const novos=rows.map(x=>({...x,precoUnitario:x.precoUnitario.mul(fator).toDecimalPlaces(2,Prisma.Decimal.ROUND_HALF_UP)}));
   for(const produtoId of d.produtoIds)validarFaixas(novos.filter(x=>x.produtoId===produtoId));
   for(const x of novos)await tx.faixaPrecoAtacado.update({where:{id:x.id},data:{precoUnitario:x.precoUnitario}});
   const atual=await tx.tabelaPrecoAtacado.update({where:{id},data:{revisao:{increment:1}}});
   await this.audit(tx,e,ator,'TabelaPrecoAtacado',id,'REAJUSTAR_TABELA_PRECO',{motivo:d.motivo,percentual:d.percentual,alteracoes:novos.map((x,i)=>({produtoId:x.produtoId,minimoUnidades:x.minimoUnidades,anterior:rows[i].precoUnitario,novo:x.precoUnitario}))});return atual;
  })
 }
 async historico(e:number,id:string,pagina:number){await this.tabela(this.db,e,id);const where={empresaId:e,entidade:'TabelaPrecoAtacado',entidadeId:id};const [total,itens]=await this.db.$transaction([this.db.logAuditoria.count({where}),this.db.logAuditoria.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*20,take:20,select:{id:true,acao:true,usuarioId:true,criadoEm:true,detalhes:true}})]);return {total,pagina,limite:20,itens}}
 async simular(e:number,d:SimularDto){return this.db.$transaction(tx=>this.calcular(tx,e,d),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead})}
 async vendedores(e:number,pagina:number,q:string){const where={empresaId:e,funcionario:{nome:{contains:q,mode:'insensitive' as const}}};const [total,itens]=await this.db.$transaction([this.db.vendedorAtacado.count({where}),this.db.vendedorAtacado.findMany({where,include:{funcionario:{select:funcionarioSelect}},orderBy:{id:'asc'},skip:(pagina-1)*30,take:30})]);return {total,pagina,limite:30,itens}}
 async salvarVendedor(e:number,ator:string,d:VendedorDto,id?:string,rev?:number){return this.serial(async tx=>{const f=await tx.funcionario.findFirst({where:{empresaId:e,id:d.funcionarioId}});if(!f||(d.ativo&&!f.ativo))throw new BadRequestException('Funcionário indisponível.');const anterior=id?await tx.vendedorAtacado.findFirst({where:{empresaId:e,id}}):null;if(id&&!anterior)throw new NotFoundException('Vendedor não encontrado.');if(anterior&&(anterior.revisao!==rev||anterior.funcionarioId!==d.funcionarioId))throw new ConflictException('Vendedor alterado ou funcionário diferente.');const v=anterior?await tx.vendedorAtacado.update({where:{id:anterior.id},data:{...d,revisao:{increment:1}}}):await tx.vendedorAtacado.create({data:{empresaId:e,...d}});await this.audit(tx,e,ator,'VendedorAtacado',v.id,'SALVAR_VENDEDOR_ATACADO',{anterior,atual:v});return v})}
 async desempenhoVendedor(e:number,id:string,mes:string){
  const {inicio,fim}=intervaloMes(mes);
  return this.db.$transaction(async tx=>{
   const v=await tx.vendedorAtacado.findFirst({where:{empresaId:e,id},select:{id:true,funcionario:{select:{nome:true}},comissaoPercentual:true}});
   if(!v)throw new NotFoundException('Vendedor não encontrado.');
   const meta=await tx.metaVendedorAtacado.findUnique({where:{empresaId_vendedorId_mes:{empresaId:e,vendedorId:id,mes}}});
   const rows=await tx.$queryRaw<{status:string;quantidade:number;total:Prisma.Decimal;comissao:Prisma.Decimal}[]>`SELECT "status",count(*)::int AS quantidade,coalesce(sum("total"),0) AS total,
    coalesce(sum(round("total"*COALESCE(("condicoes"->>'comissaoPercentual')::numeric,0)/100,2)),0) AS comissao
    FROM "PedidoAtacado" WHERE "empresaId"=${e} AND "condicoes"->>'vendedorId'=${id}
    AND "criadoEm">=${inicio} AND "criadoEm"<${fim}
    AND ("status"<>'RESERVADO' OR "reservaAte">CURRENT_TIMESTAMP)
    GROUP BY "status"`;
   // Cohort of dispatched orders in the selected month. Applied returns are
   // accumulated until the time of consultation, even in a later month.
   // Per-order rounding preserves the historical negotiated commission rate.
   const [expedicao]=await tx.$queryRaw<{quantidade:number;bruto:Prisma.Decimal;devolvido:Prisma.Decimal;comissaoBruta:Prisma.Decimal;comissaoLiquida:Prisma.Decimal}[]>`
    SELECT count(*)::int AS quantidade, coalesce(sum(p."total"),0) AS bruto,
      coalesce(sum(d.valor),0) AS devolvido,
      coalesce(sum(round(p."total"*COALESCE((p."condicoes"->>'comissaoPercentual')::numeric,0)/100,2)),0) AS "comissaoBruta",
      coalesce(sum(round(greatest(p."total"-d.valor,0)*COALESCE((p."condicoes"->>'comissaoPercentual')::numeric,0)/100,2)),0) AS "comissaoLiquida"
    FROM "PedidoAtacado" p
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(r."valor"),0) AS valor FROM "DevolucaoAtacado" r
      WHERE r."empresaId"=p."empresaId" AND r."pedidoId"=p.id AND r."status"='APLICADA'
    ) d
    WHERE p."empresaId"=${e} AND p."condicoes"->>'vendedorId'=${id}
      AND p."status"='EXPEDIDO' AND p."expedidoEm">=${inicio} AND p."expedidoEm"<${fim}`;
   const reservado=rows.find(r=>r.status==='RESERVADO');
   const valor=reservado?.total??new Prisma.Decimal(0);
   return {mes,vendedor:v,meta:meta?.valor??null,revisao:meta?.revisao??null,reservado:valor,progresso:percentualMeta(valor,meta?.valor??null),comissaoPrevista:reservado?.comissao??new Prisma.Decimal(0),expedicao:{...expedicao,liquido:expedicao.bruto.minus(expedicao.devolvido),estornoComissao:expedicao.comissaoBruta.minus(expedicao.comissaoLiquida),progresso:percentualMeta(expedicao.bruto.minus(expedicao.devolvido),meta?.valor??null)},situacoes:rows.map(({comissao,...r})=>r),criterioExpedicao:'Pedidos expedidos no mês, descontadas devoluções aplicadas até a consulta, inclusive posteriores ao mês. Taxa histórica de cada pedido. Estimativa gerencial; não comprova entrega, recebimento nem gera pagamento.',criterio:'Pedidos criados no mês, atualmente reservados e não vencidos. Comissão estimada, não exigível.'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async salvarMeta(e:number,a:string,id:string,d:{mes:string;valor:number;revisao:number|null}){
  intervaloMes(d.mes);
  return this.serial(async tx=>{
   if(!await tx.vendedorAtacado.findFirst({where:{empresaId:e,id},select:{id:true}}))throw new NotFoundException('Vendedor não encontrado.');
   const where={empresaId_vendedorId_mes:{empresaId:e,vendedorId:id,mes:d.mes}};
   const anterior=await tx.metaVendedorAtacado.findUnique({where});
   if((anterior?.revisao??null)!==d.revisao)throw new ConflictException('Meta alterada. Atualize a consulta.');
   const atual=anterior?await tx.metaVendedorAtacado.update({where,data:{valor:d.valor,revisao:{increment:1}}}):await tx.metaVendedorAtacado.create({data:{empresaId:e,vendedorId:id,mes:d.mes,valor:d.valor}});
   await this.audit(tx,e,a,'VendedorAtacado',id,'SALVAR_META_VENDEDOR',{anterior,atual});
   return atual;
  });
 }
 async perfis(e:number,pagina:number,q:string){const where={empresaId:e,cliente:{nome:{contains:q,mode:'insensitive' as const}}};return consultarComProtecao(this.db,async(tx,k)=>{const [total,rows]=await Promise.all([tx.perfilClienteB2B.count({where}),tx.perfilClienteB2B.findMany({where,include:perfilInclude,orderBy:{id:'asc'},skip:(pagina-1)*30,take:30})]);const itens=await lerVinculosDocumentosPiloto(tx,e,rows,k);return {total,pagina,limite:30,itens};})}
 async salvarPerfil(e:number,ator:string,d:PerfilDto,id?:string,rev?:number){return this.serial(async tx=>{const c=await tx.cliente.findFirst({where:{empresaId:e,id:d.clienteId},select:clienteSelect});if(!c||(d.ativo&&!c.ativo))throw new BadRequestException('Cliente indisponível.');if(d.tabelaId){const t=await this.tabela(tx,e,d.tabelaId);if(d.ativo&&!t.ativo)throw new BadRequestException('Tabela inativa.')}if(d.vendedorId){const v=await tx.vendedorAtacado.findFirst({where:{empresaId:e,id:d.vendedorId},include:{funcionario:{select:{ativo:true}}}});if(!v||d.ativo&&(!v.ativo||!v.funcionario.ativo))throw new BadRequestException('Vendedor indisponível.');}const anterior=id?await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id}}):null;if(id&&!anterior)throw new NotFoundException('Perfil não encontrado.');if(anterior&&(anterior.revisao!==rev||anterior.clienteId!==d.clienteId))throw new ConflictException('Perfil alterado ou cliente diferente.');const v=anterior?await tx.perfilClienteB2B.update({where:{id:anterior.id},data:{...d,revisao:{increment:1}},include:perfilInclude}):await tx.perfilClienteB2B.create({data:{empresaId:e,...d},include:perfilInclude});const {cliente:_cliente,tabela:_tabela,vendedor:_vendedor,...dadosAudit}=v;await this.audit(tx,e,ator,'PerfilClienteB2B',v.id,'SALVAR_PERFIL_B2B',{anterior,atual:dadosAudit});return (await lerVinculosDocumentosPiloto(tx,e,[v],chavesDocumentosPiloto()))[0]})}
 async enderecos(e:number,id:string){
  const p=await this.db.perfilClienteB2B.findFirst({where:{empresaId:e,id},select:{revisao:true}});
  if(!p)throw new NotFoundException('Perfil B2B não encontrado.');
  return {revisao:p.revisao,itens:await this.db.enderecoClienteB2B.findMany({where:{empresaId:e,perfilId:id},orderBy:[{ativo:'desc'},{nome:'asc'},{id:'asc'}],take:100})};
 }
 async salvarEndereco(e:number,a:string,perfilId:string,d:{revisao:number;nome:string;endereco:string;ativo:boolean},id?:string){
  return this.serial(async tx=>{
   const p=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id:perfilId}});
   if(!p)throw new NotFoundException('Perfil B2B não encontrado.');
   if(p.revisao!==d.revisao)throw new ConflictException('Perfil alterado. Atualize a consulta.');
   const anterior=id?await tx.enderecoClienteB2B.findFirst({where:{empresaId:e,perfilId,id}}):null;
   if(id&&!anterior)throw new NotFoundException('Endereço não encontrado.');
   if(!id&&await tx.enderecoClienteB2B.count({where:{empresaId:e,perfilId}})>=100)throw new BadRequestException('Limite de 100 endereços por cliente.');
   const {revisao,...dados}=d;
   const atual=anterior?await tx.enderecoClienteB2B.update({where:{id:anterior.id},data:{...dados,cep:anterior.endereco===dados.endereco?anterior.cep:null}}):await tx.enderecoClienteB2B.create({data:{...dados,empresaId:e,perfilId}});
   await tx.perfilClienteB2B.update({where:{id:perfilId},data:{revisao:{increment:1}}});
   await this.audit(tx,e,a,'PerfilClienteB2B',perfilId,'SALVAR_ENDERECO_B2B',{anterior,atual});
   return atual;
  });
 }
 async historicoCliente(e:number,id:string,pagina:number){
  if(!await this.db.perfilClienteB2B.findFirst({where:{empresaId:e,id},select:{id:true}}))throw new NotFoundException('Perfil B2B não encontrado.');
  const where={empresaId:e,perfilId:id};
  const [total,itens]=await this.db.$transaction([this.db.pedidoAtacado.count({where}),this.db.pedidoAtacado.findMany({where,select:{id:true,status:true,total:true,valorPrazo:true,criadoEm:true,reservaAte:true},orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*20,take:20})]);
  return {total,pagina,limite:20,itens};
 }
 async creditoTx(tx:Tx,e:number,id:string,pretendido:Prisma.Decimal|number,comprometidoAdicional:Prisma.Decimal|number=0){return analisarCredito(tx,e,id,pretendido,comprometidoAdicional)}
 async credito(e:number,id:string,valor:number){return this.db.$transaction(tx=>this.creditoTx(tx,e,id,valor),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead})}
 async politicaCredito(e:number,ator:string,id:string,d:{revisao:number;creditoBloqueado:boolean;bloquearVencidos:boolean;motivo:string}){
  return this.serial(async tx=>{
   const p=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id}});
   if(!p)throw new NotFoundException('Perfil B2B não encontrado.');
   if(p.revisao!==d.revisao)throw new ConflictException('Perfil alterado. Atualize a consulta.');
   const atual=await tx.perfilClienteB2B.update({where:{id},data:{creditoBloqueado:d.creditoBloqueado,bloquearVencidos:d.bloquearVencidos,motivoCredito:d.creditoBloqueado?d.motivo:null,revisao:{increment:1}}});
   await this.audit(tx,e,ator,'PerfilClienteB2B',id,'POLITICA_CREDITO_B2B',{anterior:{creditoBloqueado:p.creditoBloqueado,bloquearVencidos:p.bloquearVencidos,motivoCredito:p.motivoCredito},atual:{creditoBloqueado:atual.creditoBloqueado,bloquearVencidos:atual.bloquearVencidos,motivoCredito:atual.motivoCredito},motivo:d.motivo});
   return atual;
  });
 }
 async referencias(e:number,tipo:string,q:string){const nome={contains:q,mode:'insensitive' as const};switch(tipo){case 'produtos':return this.db.produto.findMany({where:{empresaId:e,ativo:true,nome},select:{id:true,nome:true,unidadeMedida:true,embalagens:{where:{ativo:true},select:{id:true,nome:true,fatorConversao:true}}},orderBy:{nome:'asc'},take:100});case 'clientes':return consultarComProtecao(this.db,async(tx,k)=>{const rows=await tx.cliente.findMany({where:{empresaId:e,ativo:true,nome},select:clienteSelect,orderBy:{nome:'asc'},take:100});return k?lerDocumentosClientesPiloto(tx,e,rows,k,process.env.BEBFY_DOCUMENTOS_CLIENTES_LEITURA_ESTRITA==='true'):rows;});case 'funcionarios':return this.db.funcionario.findMany({where:{empresaId:e,ativo:true,nome},select:funcionarioSelect,orderBy:{nome:'asc'},take:100});case 'tabelas':return this.db.tabelaPrecoAtacado.findMany({where:{empresaId:e,ativo:true,nome},select:{id:true,nome:true},orderBy:{nome:'asc'},take:100});case 'vendedores':return this.db.vendedorAtacado.findMany({where:{empresaId:e,ativo:true,funcionario:{ativo:true,nome}},select:{id:true,funcionario:{select:funcionarioSelect}},take:100});default:throw new BadRequestException('Referência inválida.')}}
}
