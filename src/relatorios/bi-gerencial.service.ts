import {ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {apurarBi,filtrosBi} from './bi-gerencial-regras';
import type {VendaBi,DevolucaoBi} from './bi-gerencial-regras';
type Tx=Prisma.TransactionClient;
const MAX=50000,MS=86400000,D=(v:Prisma.Decimal.Value)=>new Prisma.Decimal(v);
const dia=(d:Date)=>new Date(d.getTime()-10800000).toISOString().slice(0,10);
const obj=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const txt=(v:unknown)=>typeof v==='string'&&v.trim()?v.trim():null;
@Injectable()
export class BiGerencialService{
 constructor(private readonly db:PrismaService){}
 async painel(e:number,a:string,f:z.output<typeof filtrosBi>){
  return this.db.$transaction(async tx=>{
   const u=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true}});
   if(!u||!['GERENTE','ADMINISTRADOR','PROPRIETARIO'].includes(u.cargo))throw new ForbiddenException('BI restrito a gestores.');
   const m=await consultarModulos(tx,e);
   if(!m.RELATORIOS_AVANCADOS)throw new ForbiddenException('Módulo de relatórios avançados indisponível.');
   return this.apurar(tx,e,f,!!m.PEDIDOS_ATACADO);
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:30000});
 }
 private async apurar(tx:Tx,e:number,f:z.output<typeof filtrosBi>,atacado:boolean){
  const periodo={gte:new Date(f.inicio+'T03:00:00.000Z'),lt:new Date(new Date(f.fim+'T03:00:00.000Z').getTime()+MS)};
  const varejoWhere={empresaId:e,status:'CONCLUIDA' as const,criadoEm:periodo};
  const atacadoWhere={empresaId:e,status:'EXPEDIDO',expedidoEm:periodo};
  const [vendas,pedidos,devolucoes,itensV,itensA]=await Promise.all([
   tx.venda.findMany({where:varejoWhere,select:{id:true,valorTotal:true,criadoEm:true,statusAcerto:true,clienteId:true,cliente:{select:{id:true,nome:true,empresaId:true}}},take:MAX+1,orderBy:{id:'asc'}}),
   tx.pedidoAtacado.findMany({where:atacado?atacadoWhere:{...atacadoWhere,id:'__desabilitado__'},select:{id:true,total:true,expedidoEm:true,condicoes:true,perfil:{select:{cliente:{select:{id:true,nome:true,empresaId:true}}}}},take:MAX+1,orderBy:{id:'asc'}}),
   tx.devolucaoAtacado.findMany({where:{empresaId:e,status:'APLICADA',aplicadoEm:periodo,...(!atacado?{id:'__desabilitado__'}:{})},select:{id:true,valor:true,aplicadoEm:true,linhas:true},take:MAX+1,orderBy:{id:'asc'}}),
   tx.itemVenda.findMany({where:{venda:varejoWhere},select:{id:true,vendaId:true,produtoId:true,produtoNomeSnapshot:true,unidadesEstoque:true,precoTotal:true,custoHistorico:{select:{custoUnitario:true}},produto:{select:{nome:true,empresaId:true}}},take:MAX+1,orderBy:{id:'asc'}}),
   tx.itemPedidoAtacado.findMany({where:{empresaId:e,pedido:atacado?atacadoWhere:{...atacadoWhere,id:'__desabilitado__'}},select:{id:true,pedidoId:true,produtoId:true,unidades:true,total:true,snapshot:true,produto:{select:{nome:true,empresaId:true}}},take:MAX+1,orderBy:{id:'asc'}})
  ]);
  if(vendas.length+pedidos.length+devolucoes.length>MAX||itensV.length+itensA.length>MAX)throw new ConflictException('Período acima do limite de BI. Reduza o intervalo; nenhum total parcial foi retornado.');
  const registros:VendaBi[]=[],mapaV=new Map<string,VendaBi>(),mapaA=new Map<string,VendaBi>();
  let acertoPendente=D(0),qAcertoPendente=0,semVendedor=D(0),qSemVendedor=0;
  const vendedores=new Map<string,{id:string;nome:string;quantidade:number;valor:Prisma.Decimal}>();
  for(const v of vendas){
   if(v.clienteId&&v.cliente?.empresaId!==e)throw new ConflictException('Vínculo de cliente inconsistente em venda.');
   const linha:VendaBi={id:v.id,canal:'VAREJO',dia:dia(v.criadoEm),total:v.valorTotal,cliente:v.cliente?{id:v.cliente.id,nome:v.cliente.nome}:null,itens:[]};
   registros.push(linha);mapaV.set(v.id,linha);
   if(v.statusAcerto!=='CONCLUIDO'){acertoPendente=acertoPendente.plus(v.valorTotal);qAcertoPendente++;}
  }
  for(const p of pedidos){
   if(!p.expedidoEm||p.perfil.cliente.empresaId!==e)throw new ConflictException('Expedição comercial inconsistente.');
   const snap=obj(p.condicoes),c=p.perfil.cliente;
   if(txt(snap.clienteId)&&snap.clienteId!==c.id)throw new ConflictException('Cliente do pedido divergente do snapshot.');
   const linha:VendaBi={id:p.id,canal:'ATACADO',dia:dia(p.expedidoEm),total:p.total,cliente:{id:c.id,nome:txt(snap.clienteNome)??c.nome},itens:[]};
   registros.push(linha);mapaA.set(p.id,linha);
   const id=txt(snap.vendedorId),nome=txt(snap.vendedorNome);
   if(id&&nome){const g=vendedores.get(id)??{id,nome,quantidade:0,valor:D(0)};g.valor=g.valor.plus(p.total);g.quantidade++;vendedores.set(id,g);}
   else{semVendedor=semVendedor.plus(p.total);qSemVendedor++;}
  }
  for(const i of itensV){
   const v=mapaV.get(i.vendaId);
   if(!v||i.produto.empresaId!==e)throw new ConflictException('Item de venda com vínculo inconsistente.');
   v.itens.push({produtoId:i.produtoId,nome:txt(i.produtoNomeSnapshot)??i.produto.nome,unidades:i.unidadesEstoque,valor:i.precoTotal,custoUnitarioHistorico:i.custoHistorico?.custoUnitario??null});
  }
  for(const i of itensA){
   const v=mapaA.get(i.pedidoId);
   if(!v||i.produto.empresaId!==e)throw new ConflictException('Item de atacado com vínculo inconsistente.');
   v.itens.push({produtoId:i.produtoId,nome:txt(obj(i.snapshot).produtoNome)??i.produto.nome,unidades:i.unidades,valor:i.total,custoUnitarioHistorico:null});
  }
  if(registros.some(v=>!v.itens.length))throw new ConflictException('Documento comercial sem itens. Confira a origem.');
  let linhasDev=0;
  const retornos:DevolucaoBi[]=devolucoes.map(d=>{
   if(!d.aplicadoEm||!Array.isArray(d.linhas)||!d.linhas.length)throw new ConflictException('Histórico de devolução inconsistente.');
   linhasDev+=d.linhas.length;
   if(linhasDev>MAX)throw new ConflictException('Volume de devoluções acima do limite. Reduza o intervalo.');
   return {id:d.id,dia:dia(d.aplicadoEm),valor:d.valor,linhas:d.linhas.map(i=>{
    const o=obj(i),nome=txt(o.produtoNome);
    if(typeof o.produtoId!=='number'||typeof o.quantidade!=='number'||!nome)throw new ConflictException('Linha de devolução inconsistente.');
    return {produtoId:o.produtoId,nome,quantidade:o.quantidade};
   })};
  });
  const r=apurarBi(registros,retornos,f);
  return {...r,atacadoDisponivel:atacado,limiteConsulta:MAX,varejoSemAcerto:{quantidade:qAcertoPendente,valor:acertoPendente.toFixed(2)},vendedores:[...vendedores.values()].sort((x,y)=>y.valor.comparedTo(x.valor)||x.id.localeCompare(y.id)).slice(0,20).map(g=>({...g,valor:g.valor.toFixed(2)})),semVendedor:{quantidade:qSemVendedor,valor:semVendedor.toFixed(2)},notas:['Varejo: vendas atualmente concluídas por data de criação, inclusive acertos pendentes. Canceladas excluídas.','Atacado: pedidos expedidos e devoluções aplicadas nas respectivas datas; expedição não comprova entrega nem recebimento.','Ranking comercial bruto, sem ratear descontos globais do varejo, taxa de entrega ou devoluções por produto/cliente.','Margem parcial apenas sobre itens com custo histórico positivo e unidades registradas; não inclui descontos globais, taxas, despesas ou devoluções. Atacado sem snapshot de custo nesta versão.','Não representa receita contábil, fluxo de caixa ou lucro líquido.']};
 }
}
