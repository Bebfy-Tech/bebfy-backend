import {BadRequestException,ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {diaComercial} from '../atacado/precos-regras';
import {apurarProjecao,faixaVencimento,saldoPendente,filtrosCarteira} from './financeiro-avancado-regras';
import type {TituloProjetado} from './financeiro-avancado-regras';
import {apurarRecebiveis,filtrosRecebiveis} from './recebiveis-gerenciais-regras';
type Tx=Prisma.TransactionClient;
const MAX=50000,LIMITE=30;
const base={id:true,descricao:true,categoria:true,valor:true,valorBaixado:true,status:true,dataVencimento:true,parcela:true,totalParcelas:true} as const;
const clienteSelect={id:true,empresaId:true,nome:true,codigoCliente:true} as const;
const fornecedorSelect={id:true,empresaId:true,razaoSocial:true,nomeFantasia:true,codigoFornecedor:true} as const;
type Linha=TituloProjetado&{descricao:string;categoria:string;parcela:number|null;totalParcelas:number|null;contraparte:{id:string;nome:string;codigo:number}|null;vinculoInvalido:boolean};
const dec=(v:Prisma.Decimal.Value)=>new Prisma.Decimal(v);
const MS=86400000;
function textoSeguro(l:Linha){const {vinculoInvalido,...r}=l;return {...r,valor:r.valor.toFixed(2),valorBaixado:r.valorBaixado.toFixed(2)}}
@Injectable()
export class FinanceiroAvancadoService{
 constructor(private readonly db:PrismaService){}
 private async ler<T>(e:number,a:string,fn:(tx:Tx)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   const u=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true}});
   if(!u||!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(u.cargo))throw new ForbiddenException('Consulta financeira restrita a gestores.');
   return fn(tx);
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
 private async titulos(tx:Tx,e:number,tipo?:Linha['tipo']){
  const where={empresaId:e,status:'PENDENTE' as const};
  const [p,r]:[Prisma.ContaPagarGetPayload<{select:typeof base&{fornecedorId:true;fornecedor:{select:typeof fornecedorSelect}}}>[],Prisma.ContaReceberGetPayload<{select:typeof base&{clienteId:true;cliente:{select:typeof clienteSelect}}}>[]]=await Promise.all([
   tipo==='RECEBER'?[]:tx.contaPagar.findMany({where,select:{...base,fornecedorId:true,fornecedor:{select:fornecedorSelect}},orderBy:[{dataVencimento:'asc'},{id:'asc'}],take:MAX+1}),
   tipo==='PAGAR'?[]:tx.contaReceber.findMany({where,select:{...base,clienteId:true,cliente:{select:clienteSelect}},orderBy:[{dataVencimento:'asc'},{id:'asc'}],take:MAX+1})
  ]);
  if(p.length+r.length>MAX)throw new ConflictException('Carteira acima do limite de consulta gerencial. Solicite revisão administrativa; nenhum total parcial foi retornado.');
  const pagar:Linha[]=p.map(({fornecedor:f,fornecedorId,...t})=>({...t,tipo:'PAGAR',contraparte:f?.empresaId===e?{id:f.id,nome:f.nomeFantasia||f.razaoSocial,codigo:f.codigoFornecedor}:null,vinculoInvalido:!!fornecedorId&&f?.empresaId!==e}));
  const receber:Linha[]=r.map(({cliente:c,clienteId,...t})=>({...t,tipo:'RECEBER',contraparte:c?.empresaId===e?{id:c.id,nome:c.nome,codigo:c.codigoCliente}:null,vinculoInvalido:!!clienteId&&c?.empresaId!==e}));
  return [...pagar,...receber];
 }
 async projecao(e:number,a:string,dias:number){
  return this.ler(e,a,async tx=>{
   const hoje=diaComercial(),titulos=await this.titulos(tx,e);
   const r=apurarProjecao(titulos,dias,hoje);
   const grupos=new Map<string,{id:string;nome:string;codigo:number;quantidade:number;valor:Prisma.Decimal}>();
   let semCliente=dec(0),qSemCliente=0;
   for(const t of titulos){
    if(t.tipo!=='RECEBER'||t.dataVencimento>=hoje||faixaVencimento(t.dataVencimento,hoje)==='HOJE')continue;
    let saldo:Prisma.Decimal|null;
    try{saldo=saldoPendente(t)}catch(err){if(!(err instanceof BadRequestException))throw err;continue;}
    if(!saldo)continue;
    if(!t.contraparte){semCliente=semCliente.plus(saldo);qSemCliente++;continue;}
    const c=t.contraparte,g=grupos.get(c.id)??{...c,quantidade:0,valor:dec(0)};
    g.quantidade++;g.valor=g.valor.plus(saldo);grupos.set(c.id,g);
   }
   const total=dec(r.totais.receber.valor),vencido=dec(r.vencidos.receber.valor);
   const vinculos=titulos.filter(t=>t.vinculoInvalido).map(t=>({id:t.id,tipo:t.tipo,motivo:'Vínculo cadastral inconsistente; dados da contraparte omitidos.'}));
   return {...r,completo:r.completo&&vinculos.length===0,inconsistencias:[...r.inconsistencias,...vinculos],limiteConsulta:MAX,
    inadimplencia:{percentualSaldoVencido:total.gt(0)?vencido.mul(100).div(total).toFixed(2):null,clientesComAtraso:grupos.size,semCliente:{quantidade:qSemCliente,valor:semCliente.toFixed(2)},maioresSaldos:[...grupos.values()].sort((x,y)=>y.valor.comparedTo(x.valor)||x.id.localeCompare(y.id)).slice(0,10).map(g=>({...g,valor:g.valor.toFixed(2)}))}
   };
  });
 }
 async recebiveis(e:number,a:string,f:z.output<typeof filtrosRecebiveis>){
  return this.ler(e,a,async tx=>{
   const formas=['CARTAO_CREDITO','CARTAO_DEBITO','PIX'] as const;
   const periodo={gte:new Date(f.inicio+'T03:00:00.000Z'),lt:new Date(new Date(f.fim+'T03:00:00.000Z').getTime()+MS)};
   const comum={id:true,valor:true,formaNome:true,parcelasPagamento:true,valorTaxa:true,valorLiquidoPrevisto:true,prazoRecebimentoDias:true,operadoraNome:true,contaFinanceiraNome:true,criadoEm:true,movimentosFinanceiros:{where:{empresaId:e},select:{valor:true}}} as const;
   const [v,h]=await Promise.all([
    tx.pagamentoVenda.findMany({where:{formaPagamento:{in:[...formas]},venda:{empresaId:e,status:'CONCLUIDA',statusAcerto:'CONCLUIDO',OR:[{acertoEm:periodo},{acertoEm:null}]},OR:[{venda:{acertoEm:periodo}},{venda:{acertoEm:null},criadoEm:periodo}]},select:{...comum,formaPagamento:true,troco:true,venda:{select:{codigoVenda:true,acertoEm:true}}},take:MAX+1,orderBy:{id:'asc'}}),
    tx.historicoFiado.findMany({where:{origem:'RECEBIMENTO',formaRecebimento:{in:[...formas]},cliente:{empresaId:e},criadoEm:periodo},select:{...comum,formaRecebimento:true,cliente:{select:{nome:true}}},take:MAX+1,orderBy:{id:'asc'}})
   ]);
   if(v.length+h.length>MAX)throw new ConflictException('Período com recebíveis acima do limite. Reduza o intervalo de datas.');
   const linhas=[...v.map(p=>({...p,fonte:'VENDA' as const,descricao:'Venda #'+p.venda.codigoVenda,formaBase:p.formaPagamento,bruto:p.valor.minus(p.troco),data:p.venda.acertoEm??p.criadoEm,conciliado:p.movimentosFinanceiros.reduce((n,m)=>n.plus(m.valor),dec(0))})),...h.map(p=>({...p,fonte:'FIADO' as const,descricao:'Fiado · '+p.cliente.nome,formaBase:p.formaRecebimento!,bruto:p.valor,data:p.criadoEm,conciliado:p.movimentosFinanceiros.reduce((n,m)=>n.plus(m.valor),dec(0))}))];
   return apurarRecebiveis(linhas,f,diaComercial());
  });
 }
 async carteira(e:number,a:string,f:z.output<typeof filtrosCarteira>){
  return this.ler(e,a,async tx=>{
   const hoje=diaComercial(),todos=await this.titulos(tx,e,f.tipo),q=f.q.toLocaleLowerCase('pt-BR');
   const itens=todos.flatMap(t=>{
    const faixa=faixaVencimento(t.dataVencimento,hoje);
    if(f.faixa&&f.faixa!==faixa)return [];
    if(q&&![t.descricao,t.categoria,t.contraparte?.nome??'',String(t.contraparte?.codigo??''),t.id].some(s=>s.toLocaleLowerCase('pt-BR').includes(q)))return [];
    let saldo:string|null=null,inconsistencia:string|null=t.vinculoInvalido?'Vínculo cadastral inconsistente.':null;
    try{saldo=saldoPendente(t)?.toFixed(2)??null;}catch(err){if(!(err instanceof BadRequestException))throw err;inconsistencia=err.message;}
    return [{...textoSeguro(t),faixa,saldo,inconsistencia,diasAtraso:Math.max(0,Math.round((hoje.getTime()-Date.parse(t.dataVencimento.toISOString().slice(0,10)+'T00:00:00Z'))/MS))}];
   });
   const validos=itens.filter(t=>t.saldo!==null);
   return {referencia:hoje.toISOString().slice(0,10),pagina:f.pagina,limite:LIMITE,total:itens.length,itens:itens.slice((f.pagina-1)*LIMITE,f.pagina*LIMITE),indicadores:{quantidade:validos.length,valor:validos.reduce((n,t)=>n.plus(t.saldo!),dec(0)).toFixed(2),inconsistencias:itens.filter(t=>t.inconsistencia!==null).length}};
  });
 }
}
