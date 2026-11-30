import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../../core/prisma/prisma.service';
import {consultarModulos} from '../../common/modulos/plano-modulos';
import {dataCompra,ratearTotal} from './compras-regras';
import {randomUUID} from 'crypto';
type Tx=Prisma.TransactionClient;
type Item={produtoId:number;unidades:number;nome:string;unidade:string};
type Oferta={produtoId:number;custoUnitario:number};
type CotacaoDto={titulo:string;observacao?:string;itens:{produtoId:number;unidades:number}[]};
type PropostaDto={revisao:number;fornecedorId:string;itens:Oferta[];frete:number;desconto:number;entregaEm?:string;validadeAte?:string;condicaoPagamento?:string;observacao?:string};
const dec=(n:Prisma.Decimal.Value)=>new Prisma.Decimal(n);
const dia=()=>new Date(new Date(Date.now()-3*3600000).toISOString().slice(0,10)+'T00:00:00Z');
const incluir={propostas:{orderBy:[{total:'asc' as const},{id:'asc' as const}]}} satisfies Prisma.CotacaoCompraInclude;
const json=(x:unknown)=>JSON.parse(JSON.stringify(x)) as Prisma.InputJsonValue;
@Injectable()
export class ComprasAvancadasService{
 constructor(private db:PrismaService){}
 private async tx<T>(fn:(tx:Tx)=>Promise<T>){try{return await this.db.$transaction(fn,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:30000})}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034'].includes(e.code))throw new ConflictException('Operação concorrente ou repetida. Atualize a cotação.');throw e}}
 private async fichaTx(tx:Tx,e:number,id:string){const c=await tx.cotacaoCompra.findFirst({where:{empresaId:e,id},include:incluir});if(!c)throw new NotFoundException('Cotação não encontrada.');return c}
 async ficha(e:number,id:string){return this.fichaTx(this.db,e,id)}
 async listar(e:number,pagina=1){const where={empresaId:e};const [total,itens]=await this.db.$transaction([this.db.cotacaoCompra.count({where}),this.db.cotacaoCompra.findMany({where,include:incluir,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*20,take:20})]);return {total,itens,pagina,limite:20}}
 private async auditoria(tx:Tx,e:number,ator:string,id:string,acao:string,detalhes:unknown){await tx.logAuditoria.create({data:{empresaId:e,usuarioId:ator,entidade:'CotacaoCompra',entidadeId:id,acao,detalhes:JSON.stringify(detalhes)}})}
 private async revisar(tx:Tx,e:number,id:string,revisao:number){const c=await this.fichaTx(tx,e,id);if(c.status!=='ABERTA'||c.revisao!==revisao)throw new ConflictException('Cotação encerrada ou desatualizada. Atualize a consulta.');const r=await tx.cotacaoCompra.updateMany({where:{empresaId:e,id,revisao,status:'ABERTA'},data:{revisao:{increment:1}}});if(r.count!==1)throw new ConflictException('Cotação alterada.');return c}
 async criar(e:number,ator:string,d:CotacaoDto){
  const ids=d.itens.map(i=>i.produtoId);if(new Set(ids).size!==ids.length||!ids.length)throw new BadRequestException('Inclua produtos distintos.');
  return this.tx(async tx=>{const ps=await tx.produto.findMany({where:{empresaId:e,ativo:true,id:{in:ids}},select:{id:true,nome:true,unidadeMedida:true}});if(ps.length!==ids.length)throw new BadRequestException('Produto indisponível nesta empresa.');
   const itens=d.itens.map(i=>{const p=ps.find(p=>p.id===i.produtoId)!;return {...i,nome:p.nome,unidade:p.unidadeMedida}});
   const c=await tx.cotacaoCompra.create({data:{empresaId:e,titulo:d.titulo,observacao:d.observacao,criadoPor:ator,itens:json(itens)},include:incluir});await this.auditoria(tx,e,ator,c.id,'COTACAO_CRIADA',itens);return c})
 }
 async proposta(e:number,ator:string,id:string,d:PropostaDto){return this.tx(async tx=>{
  const c=await this.revisar(tx,e,id,d.revisao),itens=c.itens as unknown as Item[];
  if(d.itens.length!==itens.length||new Set(d.itens.map(i=>i.produtoId)).size!==itens.length||d.itens.some(i=>!itens.some(p=>p.produtoId===i.produtoId)))throw new BadRequestException('A proposta deve cobrir toda a cotação nas unidades solicitadas.');
  const f=await tx.fornecedor.findFirst({where:{empresaId:e,id:d.fornecedorId,ativo:true}});if(!f)throw new BadRequestException('Fornecedor indisponível.');
  const entrega=d.entregaEm?dataCompra(d.entregaEm):null,validade=d.validadeAte?dataCompra(d.validadeAte):null;if(validade&&validade<dia())throw new BadRequestException('Proposta vencida.');
  const rows=itens.map(i=>({...i,custoUnitario:d.itens.find(p=>p.produtoId===i.produtoId)!.custoUnitario}));
  const calc=ratearTotal(rows.map(i=>dec(i.custoUnitario).mul(i.unidades)),dec(d.frete),dec(d.desconto));
  const valores={fornecedorNome:f.razaoSocial,itens:json(rows),subtotal:calc.subtotal,total:calc.total,frete:dec(d.frete),desconto:dec(d.desconto),entregaEm:entrega,validadeAte:validade,condicaoPagamento:d.condicaoPagamento??null,observacao:d.observacao??null,criadoPor:ator};
  const anterior=c.propostas.find(p=>p.fornecedorId===f.id);
  const p=await tx.propostaCompra.upsert({where:{cotacaoId_fornecedorId:{cotacaoId:id,fornecedorId:f.id}},create:{empresaId:e,cotacaoId:id,fornecedorId:f.id,...valores},update:valores});
  await this.auditoria(tx,e,ator,id,'PROPOSTA_REGISTRADA',{anterior:anterior??null,atual:p});return this.fichaTx(tx,e,id)
 })}
 async aprovar(e:number,ator:string,id:string,d:{revisao:number;propostaId:string;motivo:string}){return this.tx(async tx=>{
  const atual=await this.fichaTx(tx,e,id);
  if(atual.status==='CONVERTIDA'&&atual.propostaEscolhidaId===d.propostaId)return atual;
  const c=await this.revisar(tx,e,id,d.revisao);
  const p=c.propostas.find(x=>x.id===d.propostaId);if(!p)throw new BadRequestException('Proposta não pertence à cotação.');
  if(p.validadeAte&&p.validadeAte<dia())throw new BadRequestException('Proposta vencida.');
  const fornecedor=await tx.fornecedor.updateMany({where:{empresaId:e,id:p.fornecedorId,ativo:true},data:{ativo:true}});if(!fornecedor.count)throw new BadRequestException('Fornecedor inativo.');
  const itens=p.itens as unknown as (Item&{custoUnitario:number})[];
  const produtos=await tx.produto.findMany({where:{empresaId:e,ativo:true,id:{in:itens.map(i=>i.produtoId)}},select:{id:true,unidadeMedida:true}});
  if(produtos.length!==itens.length||itens.some(i=>produtos.find(p=>p.id===i.produtoId)?.unidadeMedida!==i.unidade))throw new ConflictException('Produtos ou unidades alterados. Crie uma nova cotação.');
  const calc=ratearTotal(itens.map(i=>dec(i.custoUnitario).mul(i.unidades)),p.frete,p.desconto);
  const compra=await tx.compra.create({data:{empresaId:e,fornecedorId:p.fornecedorId,fornecedorNome:p.fornecedorNome,operadorId:ator,chaveOperacao:randomUUID(),previsaoEntrega:p.entregaEm,observacao:['Cotação '+c.titulo,p.condicaoPagamento?'Pagamento: '+p.condicaoPagamento:'',p.observacao??''].filter(Boolean).join(' · ').slice(0,1000),subtotal:calc.subtotal,frete:p.frete,desconto:p.desconto,total:calc.total,itens:{create:itens.map((i,n)=>({produtoId:i.produtoId,produtoNome:i.nome,unidadeBase:i.unidade,unidadeCompra:i.unidade,fator:1,quantidade:i.unidades,unidades:i.unidades,custoEmbalagem:dec(i.custoUnitario),subtotal:dec(i.custoUnitario).mul(i.unidades),total:calc.itens[n]}))}}});
  await tx.cotacaoCompra.update({where:{id},data:{status:'CONVERTIDA',compraId:compra.id,propostaEscolhidaId:p.id,encerradoPor:ator,motivo:d.motivo}});
  await this.auditoria(tx,e,ator,id,'COTACAO_APROVADA',{propostaId:p.id,compraId:compra.id,motivo:d.motivo,total:p.total});return this.fichaTx(tx,e,id)
 })}
 async cancelar(e:number,ator:string,id:string,d:{revisao:number;motivo:string}){return this.tx(async tx=>{await this.revisar(tx,e,id,d.revisao);await tx.cotacaoCompra.update({where:{id},data:{status:'CANCELADA',encerradoPor:ator,motivo:d.motivo}});await this.auditoria(tx,e,ator,id,'COTACAO_CANCELADA',d);return this.fichaTx(tx,e,id)})}
 async reposicao(e:number,pagina:number,q:string){return this.db.$transaction(async tx=>{
  const multi=(await consultarModulos(tx,e)).MULTI_DEPOSITOS;
  const where:Prisma.ProdutoWhereInput={empresaId:e,ativo:true,...(q?{OR:[{nome:{contains:q,mode:'insensitive'}},{codigoBarras:q}]}:{})};
  const total=await tx.produto.count({where}),ps=await tx.produto.findMany({where,orderBy:[{nome:'asc'},{id:'asc'}],skip:(pagina-1)*50,take:50,select:{id:true,nome:true,codigoBarras:true,unidadeMedida:true,estoqueAtual:true,estoqueMinimo:true,precoCusto:true}});
  const ids=ps.map(p=>p.id);
  const [saldos,pendentes,vencidos]=await Promise.all([
   tx.saldoDeposito.findMany({where:{empresaId:e,produtoId:{in:ids},deposito:{ativo:true}}}),
   tx.itemCompra.findMany({where:{produtoId:{in:ids},compra:{empresaId:e,status:{in:['AGUARDANDO','PARCIAL']}}},select:{produtoId:true,unidades:true,unidadesRecebidas:true}}),
   tx.loteProduto.findMany({where:{empresaId:e,produtoId:{in:ids},dataVencimento:{lt:dia()},quantidade:{gt:0}},select:{produtoId:true,quantidade:true,avariada:true,quarentena:true}})
  ]);
  return {total,pagina,limite:50,itens:ps.map(p=>{const ss=saldos.filter(s=>s.produtoId===p.id),fisico=multi?ss.reduce((n,s)=>n+s.quantidade,0):p.estoqueAtual;const livre=multi?ss.reduce((n,s)=>n+s.quantidade-s.reservada-s.avariada-s.quarentena,0):p.estoqueAtual;const vencido=vencidos.filter(l=>l.produtoId===p.id).reduce((n,l)=>n+l.quantidade-l.avariada-l.quarentena,0);const disponivel=Math.max(0,livre-vencido);const emCompra=pendentes.filter(i=>i.produtoId===p.id).reduce((n,i)=>n+i.unidades-i.unidadesRecebidas,0);const local=ss.filter(s=>s.minimo!=null),minimo=multi&&local.length?local.reduce((n,s)=>n+(s.minimo??0),0):p.estoqueMinimo;const maximo=multi&&ss.length&&ss.every(s=>s.maximo!=null)?ss.reduce((n,s)=>n+(s.maximo??0),0):null;const projetado=disponivel+emCompra;const sugerido=projetado<minimo?Math.min(1000000,Math.max(0,(maximo??minimo)-projetado)):0;return {...p,fisico,disponivel,emCompra,minimo,maximo,projetado,sugerido}})}
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead})}
 async fornecedores(e:number){const desde=new Date(Date.now()-90*86400000);const compras=await this.db.compra.findMany({where:{empresaId:e,criadoEm:{gte:desde},status:{notIn:['RASCUNHO','CANCELADA']}},select:{fornecedorId:true,fornecedorNome:true,status:true,total:true,previsaoEntrega:true,itens:{select:{unidades:true,unidadesRecebidas:true}},recebimentos:{where:{estornadoEm:null},select:{criadoEm:true,total:true}}},take:5000,orderBy:{criadoEm:'desc'}});const map=new Map<string,{fornecedorId:string;nome:string;pedidos:number;completos:number;avaliaveis:number;noPrazo:number;unidades:number;recebidas:number;valorRecebido:Prisma.Decimal}>();for(const c of compras){const a=map.get(c.fornecedorId)??{fornecedorId:c.fornecedorId,nome:c.fornecedorNome,pedidos:0,completos:0,avaliaveis:0,noPrazo:0,unidades:0,recebidas:0,valorRecebido:dec(0)};a.pedidos++;const completo=c.itens.every(i=>i.unidadesRecebidas===i.unidades);if(completo)a.completos++;if(completo&&c.previsaoEntrega&&c.recebimentos.length){a.avaliaveis++;const ultimo=Math.max(...c.recebimentos.map(r=>r.criadoEm.getTime()));if(ultimo<c.previsaoEntrega.getTime()+86400000+3*3600000)a.noPrazo++}for(const i of c.itens){a.unidades+=i.unidades;a.recebidas+=i.unidadesRecebidas}for(const r of c.recebimentos)a.valorRecebido=a.valorRecebido.plus(r.total);map.set(c.fornecedorId,a)}return {dias:90,limitado:compras.length===5000,itens:[...map.values()].map(a=>({...a,pontualidade:a.avaliaveis?Math.round(100*a.noPrazo/a.avaliaveis):null,atendimento:a.unidades?Math.round(100*a.recebidas/a.unidades):null}))}}
}
