import {BadRequestException,ForbiddenException,Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../prisma/prisma.service';
const tipos=['produtos','estoque','lotes','clientes','vendas','itens-venda','contas-pagar','contas-receber','auditoria'] as const;
export const exportacaoSchema=z.object({tipo:z.enum(tipos),inicio:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),fim:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()}).strict();
type Pedido=z.infer<typeof exportacaoSchema>;
type Celula=string|number|boolean|Date|Prisma.Decimal|null|undefined;
const LIMITE=10000;
const take=LIMITE+1;
const parse=(s:string)=>{const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw new BadRequestException('Data inválida.');return new Date(d.getTime()+10800000);};
export function periodoExportacao(p:Pedido){
 const historico=['vendas','itens-venda','contas-pagar','contas-receber','auditoria'].includes(p.tipo);
 if(!historico){if(p.inicio||p.fim)throw new BadRequestException('Esta exportação representa a posição atual, sem período.');return undefined;}
 if(!p.inicio||!p.fim)throw new BadRequestException('Informe início e fim do período.');
 const gte=parse(p.inicio),fim=parse(p.fim);
 if(fim<gte||fim.getTime()-gte.getTime()>365*86400000)throw new BadRequestException('Período inválido ou superior a 366 dias.');
 return {gte,lt:new Date(fim.getTime()+86400000)};
}
// Neutralize formulas from untrusted text, including leading controls, whitespace and fullwidth variants.
export function celulaCsv(v:Celula){
 let s=v==null?'':v instanceof Date?v.toISOString():Prisma.Decimal.isDecimal(v)?v.toString().replace('.',','):typeof v==='boolean'?(v?'Sim':'Não'):String(v);
 if(typeof v==='string'&&(/^[\s\u0000-\u001f\u007f\uFEFF]*[=+\-@＝＋－＠]/u.test(s)||/^[\t\r\n]/.test(s)))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
}
export function montarCsv(cabecalho:string[],linhas:Celula[][]){
 if(linhas.length>LIMITE)throw new BadRequestException('Mais de 10.000 registros. Reduza o período; para cadastros grandes solicite exportação assistida.');
 const buf=Buffer.from('\uFEFF'+[cabecalho,...linhas].map(r=>r.map(celulaCsv).join(';')).join('\r\n'),'utf8');
 if(buf.length>8*1024*1024)throw new BadRequestException('Arquivo excede 8 MB. Reduza o período.');
 return buf;
}
@Injectable()
export class ExportacaoService{
 constructor(private readonly prisma:PrismaService){}
 async gerar(empresaId:number,usuarioId:string,p:Pedido){
 const criadoEm=periodoExportacao(p);
 return this.prisma.$transaction(async tx=>{
  const actor=await tx.usuario.findFirst({where:{id:usuarioId,ativo:true,funcionario:{empresaId,ativo:true,cargo:{in:['PROPRIETARIO','ADMINISTRADOR']}}},select:{id:true}});
  if(!actor)throw new ForbiddenException('Acesso administrativo obrigatório.');
  let h:string[]=[],rows:Celula[][]=[];
  switch(p.tipo){
   case 'produtos':{
    const r=await tx.produto.findMany({where:{empresaId},take,orderBy:{id:'asc'},select:{id:true,nome:true,codigoBarras:true,marca:true,unidadeMedida:true,precoCusto:true,precoVendaVarejo:true,precoVendaAtacado:true,ativo:true}});
    h=['ID','Produto','Código de barras','Marca','Unidade','Custo','Varejo','Atacado','Ativo'];rows=r.map(x=>[x.id,x.nome,x.codigoBarras,x.marca,x.unidadeMedida,x.precoCusto,x.precoVendaVarejo,x.precoVendaAtacado,x.ativo]);break;}
   case 'estoque':{
    const r=await tx.produto.findMany({where:{empresaId},take,orderBy:{id:'asc'},select:{id:true,nome:true,unidadeMedida:true,estoqueAtual:true,estoqueMinimo:true,ativo:true}});
    h=['ID','Produto','Unidade','Saldo total','Estoque mínimo','Ativo'];rows=r.map(x=>[x.id,x.nome,x.unidadeMedida,x.estoqueAtual,x.estoqueMinimo,x.ativo]);break;}
   case 'lotes':{
    const r=await tx.loteProduto.findMany({where:{empresaId,produto:{empresaId}},take,orderBy:{id:'asc'},select:{id:true,produtoId:true,numeroLote:true,quantidade:true,dataVencimento:true}});
    h=['ID lote','ID produto','Número','Quantidade','Validade'];rows=r.map(x=>[x.id,x.produtoId,x.numeroLote,x.quantidade,x.dataVencimento?.toISOString().slice(0,10)]);break;}
   case 'clientes':{
    // Minimize personal data: omit documents, addresses, phones and free-form notes.
    const r=await tx.cliente.findMany({where:{empresaId},take,orderBy:{id:'asc'},select:{id:true,codigoCliente:true,nome:true,tipoPessoa:true,modalidadeCredito:true,limiteCredito:true,saldoDevedor:true,ativo:true}});
    h=['ID','Código','Nome','Tipo de pessoa','Modalidade crédito','Limite','Saldo devedor','Ativo'];rows=r.map(x=>[x.id,x.codigoCliente,x.nome,x.tipoPessoa,x.modalidadeCredito,x.limiteCredito,x.saldoDevedor,x.ativo]);break;}
   case 'vendas':{
    const r=await tx.venda.findMany({where:{empresaId,criadoEm},take,orderBy:[{criadoEm:'asc'},{id:'asc'}],select:{id:true,codigoVenda:true,clienteId:true,funcionarioId:true,subtotal:true,desconto:true,taxaEntrega:true,valorTotal:true,status:true,criadoEm:true}});
    h=['ID','Código','Cliente ID','Funcionário ID','Subtotal','Desconto','Entrega','Total','Situação','Data UTC'];rows=r.map(x=>[x.id,x.codigoVenda,x.clienteId,x.funcionarioId,x.subtotal,x.desconto,x.taxaEntrega,x.valorTotal,x.status,x.criadoEm]);break;}
   case 'itens-venda':{
    const r=await tx.itemVenda.findMany({where:{venda:{empresaId,criadoEm},produto:{empresaId}},take,orderBy:{id:'asc'},select:{id:true,vendaId:true,produtoId:true,quantidade:true,unidadesEstoque:true,precoUnitario:true,precoTotal:true}});
    h=['ID item','ID venda','ID produto','Quantidade comercial','Unidades estoque','Preço unitário','Total'];rows=r.map(x=>[x.id,x.vendaId,x.produtoId,x.quantidade,x.unidadesEstoque,x.precoUnitario,x.precoTotal]);break;}
   case 'contas-pagar':case 'contas-receber':{
    const select={id:true,descricao:true,categoria:true,valor:true,valorBaixado:true,status:true,dataVencimento:true,criadoEm:true} as const;
    const args={where:{empresaId,dataVencimento:criadoEm},take,orderBy:{id:'asc' as const},select};
    const r=p.tipo==='contas-pagar'?await tx.contaPagar.findMany(args):await tx.contaReceber.findMany(args);
    h=['ID','Descrição','Categoria','Valor','Valor baixado','Situação','Vencimento UTC','Cadastro UTC'];rows=r.map(x=>[x.id,x.descricao,x.categoria,x.valor,x.valorBaixado,x.status,x.dataVencimento,x.criadoEm]);break;}
   case 'auditoria':{
    const r=await tx.logAuditoria.findMany({where:{empresaId,criadoEm},take,orderBy:[{criadoEm:'asc'},{id:'asc'}],select:{id:true,usuarioId:true,acao:true,entidade:true,entidadeId:true,criadoEm:true}});
    h=['ID','Operador ID','Operação','Entidade','Recurso','Data UTC'];rows=r.map(x=>[x.id,x.usuarioId,x.acao,x.entidade,x.entidadeId,x.criadoEm]);break;}
  }
  const arquivo=montarCsv(h,rows);
  // Fail closed: never release an export if its audit event could not be committed.
  await tx.logAuditoria.create({data:{empresaId,usuarioId,acao:'EXPORTAR_DADOS',entidade:'Exportacao',entidadeId:p.tipo,detalhes:JSON.stringify({tipo:p.tipo,inicio:p.inicio,fim:p.fim,registros:rows.length})}});
  return arquivo;
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
}
