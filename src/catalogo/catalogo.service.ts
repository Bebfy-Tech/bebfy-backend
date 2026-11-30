import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {inicializarUnidades,unidadeAtiva} from '../produtos/unidades-medida';
import {registrarPrecos} from '../produtos/historico-precos';
import {BebidaDto,ClassificacaoDto,ImportarBebidaDto,PublicarBebidaDto,RevisarSugestaoDto} from './catalogo.dto';
type Tx=Prisma.TransactionClient;
export function gtin(c:string){
 if(!/^(\d{8}|\d{12,14})$/.test(c)||/^0+$/.test(c))throw new BadRequestException('GTIN inválido.');
 const soma=c.slice(0,-1).split('').reverse().reduce((s,n,i)=>s+Number(n)*(i%2?1:3),0);
 if((10-soma%10)%10!==Number(c.at(-1)))throw new BadRequestException('Dígito verificador GTIN inválido: '+c);
 return c.padStart(14,'0');
}
const normal=(s:string)=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
const json=(v:unknown)=>JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const select={id:true,nome:true,marca:true,fabricante:true,categoria:true,subcategoria:true,ml:true,unidadeMedida:true,descricao:true,ativo:true,criadoEm:true,atualizadoEm:true,codigos:{orderBy:[{base:'desc' as const},{fator:'asc' as const}]}} satisfies Prisma.CatalogoBebidaSelect;
const pag=(p:string|undefined)=>{const n=Number(p??1);if(!Number.isInteger(n)||n<1||n>100000)throw new BadRequestException('Página inválida.');return n};
@Injectable()
export class CatalogoService{
 constructor(private readonly db:PrismaService){}
 private async tx<T>(fn:(tx:Tx)=>Promise<T>){try{return await this.db.$transaction(fn,{timeout:30000})}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034'].includes(e.code))throw new ConflictException('Código ou vínculo já cadastrado, ou alteração concorrente. Atualize a consulta.');throw e}}
 private codigos(d:BebidaDto){
  const rows=[{nome:'Unidade',codigo:d.codigo,gtin:gtin(d.codigo),fator:1,base:true},...d.embalagens.map(e=>({...e,gtin:gtin(e.codigo),base:false}))];
  if(new Set(rows.map(r=>r.gtin)).size!==rows.length)throw new BadRequestException('GTIN repetido na bebida.');
  return rows;
 }
 private async classe(tx:Tx,tipo:string,nome:string){const chave=normal(nome);if(!chave)throw new BadRequestException('Classificação vazia.');return tx.catalogoClassificacao.upsert({where:{tipo_chave:{tipo,chave}},create:{tipo,chave,nome:nome.trim()},update:{}})}
 async classificacoes(){return this.db.catalogoClassificacao.findMany({orderBy:[{tipo:'asc'},{nome:'asc'}],take:2000})}
 async criarClasse(d:ClassificacaoDto,actor:string){return this.tx(async tx=>{const r=await this.classe(tx,d.tipo,d.nome);await tx.catalogoEvento.create({data:{operadorId:actor,acao:'CLASSIFICACAO',novo:json(r)}});return r})}
 async listar(admin:boolean,q?:string,pagina?:string,categoria?:string,empresaId?:number){
  const termo=(q??'').trim().slice(0,160),page=pag(pagina);
  const where:Prisma.CatalogoBebidaWhereInput={...(!admin?{ativo:true}:{}),...(categoria?{categoria:categoria.slice(0,120)}:{}),...(termo?{OR:[{nome:{contains:termo,mode:'insensitive'}},{marca:{contains:termo,mode:'insensitive'}},{fabricante:{contains:termo,mode:'insensitive'}},{codigos:{some:{OR:[{codigo:termo},{gtin:termo.padStart(14,'0')}]}}}]}:{})};
  const [total,itens]=await this.db.$transaction([this.db.catalogoBebida.count({where}),this.db.catalogoBebida.findMany({where,select,orderBy:[{nome:'asc'},{id:'asc'}],skip:(page-1)*20,take:20})]);
  const locais=empresaId?await this.db.produto.findMany({where:{empresaId,catalogoBebidaId:{in:itens.map(i=>i.id)}},select:{id:true,catalogoBebidaId:true}}):[];
  return {total,pagina:page,limite:20,itens:itens.map(i=>({...i,produtoLocalId:locais.find(p=>p.catalogoBebidaId===i.id)?.id??null}))};
 }
 async foto(id:string,admin:boolean){const r=await this.db.catalogoBebida.findFirst({where:{id,...(!admin?{ativo:true}:{})},select:{foto:true}});if(!r)throw new NotFoundException('Bebida não encontrada.');return {base64:r.foto?Buffer.from(r.foto).toString('base64'):null}}
 private fotoDados(d:PublicarBebidaDto){
  if(d.fotoBase64===undefined)return {};
  if(d.fotoBase64===null)return {foto:null};
  const b=Buffer.from(d.fotoBase64,'base64');
  if(!d.fotoAutorizada||b.length<8||b.length>65536||b.toString('base64')!==d.fotoBase64||b[0]!==255||b[1]!==216||b[2]!==255||b[b.length-2]!==255||b[b.length-1]!==217)throw new BadRequestException('Envie JPEG autorizado de até 64 KB.');
  return {foto:b};
 }
 private async salvar(tx:Tx,d:PublicarBebidaDto,actor:string,id?:string){
  const codigos=this.codigos(d);
  let old=null;
  if(id){await tx.$queryRaw`SELECT "id" FROM "CatalogoBebida" WHERE "id"=${id} FOR UPDATE`;old=await tx.catalogoBebida.findUnique({where:{id},select});if(!old)throw new NotFoundException('Bebida não encontrada.');if(old.atualizadoEm.toISOString()!==d.versao)throw new ConflictException('Cadastro alterado. Atualize a consulta.');}
  const marca=await this.classe(tx,'MARCA',d.marca), fabricante=await this.classe(tx,'FABRICANTE',d.fabricante),categoria=await this.classe(tx,'CATEGORIA',d.categoria);
  const sub=d.subcategoria?await this.classe(tx,'SUBCATEGORIA',d.subcategoria):null;
  const dados={nome:d.nome,marca:marca.nome,fabricante:fabricante.nome,categoria:categoria.nome,subcategoria:sub?.nome??null,ml:d.ml,unidadeMedida:d.unidadeMedida,descricao:d.descricao||null,ativo:d.ativo,...this.fotoDados(d)};
  const p=id?await tx.catalogoBebida.update({where:{id},data:dados,select:{id:true}}):await tx.catalogoBebida.create({data:dados,select:{id:true}});
  if(id)await tx.catalogoCodigo.deleteMany({where:{catalogoId:id}});
  await tx.catalogoCodigo.createMany({data:codigos.map(c=>({...c,catalogoId:p.id}))});
  const novo=await tx.catalogoBebida.findUniqueOrThrow({where:{id:p.id},select});
  await tx.catalogoEvento.create({data:{catalogoId:p.id,operadorId:actor,acao:id?'EDICAO':'CADASTRO',anterior:old?json(old):Prisma.DbNull,novo:json(novo)}});
  return novo;
 }
 publicar(d:PublicarBebidaDto,actor:string,id?:string){return this.tx(tx=>this.salvar(tx,d,actor,id))}
 async historico(id:string,pagina?:string){const page=pag(pagina),where={catalogoId:id};const [total,itens]=await this.db.$transaction([this.db.catalogoEvento.count({where}),this.db.catalogoEvento.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(page-1)*20,take:20})]);return {total,pagina:page,limite:20,itens}}
 async sugestao(empresaId:number,funcionarioId:string,d:BebidaDto){
  const codigos=this.codigos(d);
  return this.tx(async tx=>{if(await tx.catalogoCodigo.findFirst({where:{gtin:{in:codigos.map(c=>c.gtin)}}}))throw new ConflictException('GTIN já existente no catálogo central.');
   return tx.sugestaoCatalogo.create({data:{empresaId,funcionarioId,gtin:codigos[0].gtin,dados:json(d)}});
  })
 }
 async sugestoes(empresaId:number|undefined,pagina?:string){const page=pag(pagina),where=empresaId===undefined?{}:{empresaId};const [total,itens]=await this.db.$transaction([this.db.sugestaoCatalogo.count({where}),this.db.sugestaoCatalogo.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(page-1)*20,take:20})]);return {total,pagina:page,limite:20,itens}}
 revisar(id:string,d:RevisarSugestaoDto,actor:string){return this.tx(async tx=>{
  await tx.$queryRaw`SELECT "id" FROM "SugestaoCatalogo" WHERE "id"=${id} FOR UPDATE`;
  const s=await tx.sugestaoCatalogo.findUnique({where:{id}});if(!s)throw new NotFoundException('Sugestão não encontrada.');if(s.status!=='PENDENTE')throw new ConflictException('Sugestão já revisada.');
  if(d.status==='REJEITADA'&&!d.motivo?.trim())throw new BadRequestException('Informe o motivo.');
  if(d.status==='APROVADA'&&(!d.bebida||!d.bebida.ativo||gtin(d.bebida.codigo)!==s.gtin))throw new BadRequestException('Revise a bebida ativa e preserve o GTIN principal sugerido.');
  const p=d.status==='APROVADA'?await this.salvar(tx,d.bebida!,actor):null;
  const novo=await tx.sugestaoCatalogo.update({where:{id},data:{status:d.status,motivo:d.motivo,revisorId:actor,revisadoEm:new Date(),catalogoId:p?.id}});
  await tx.catalogoEvento.create({data:{catalogoId:p?.id,operadorId:actor,acao:'SUGESTAO_'+d.status,novo:json({id,status:d.status,motivo:d.motivo??null})}});
  return novo;
 })}
 importar(empresaId:number,funcionarioId:string,usuarioId:string,id:string,d:ImportarBebidaDto){return this.tx(async tx=>{
  await tx.$queryRaw`SELECT "id" FROM "CatalogoBebida" WHERE "id"=${id} FOR UPDATE`;
  const c=await tx.catalogoBebida.findFirst({where:{id,ativo:true},include:{codigos:true}});if(!c)throw new NotFoundException('Bebida indisponível.');
  if(c.atualizadoEm.toISOString()!==d.versao)throw new ConflictException('Catálogo atualizado. Consulte novamente.');
  if(await tx.produto.findFirst({where:{empresaId,catalogoBebidaId:id}}))throw new ConflictException('Bebida já importada nesta empresa.');
  const base=c.codigos.find(x=>x.base);if(!base)throw new ConflictException('Cadastro central sem unidade.');
  const ids=d.embalagens.map(e=>e.codigoId);
  if(new Set(ids).size!==ids.length||ids.some(i=>!c.codigos.some(x=>x.id===i&&!x.base)))throw new BadRequestException('Embalagem inválida.');
  const packs=c.codigos.filter(x=>ids.includes(x.id));
  const variantes=[base,...packs].flatMap(x=>[8,12,13,14].map(n=>x.gtin.slice(-n)).filter(v=>v.padStart(14,'0')===x.gtin));
  if(await tx.registroCodigoBarras.findFirst({where:{empresaId,codigoBarras:{in:variantes}}}))throw new ConflictException('Código já cadastrado nesta empresa. Nenhum dado foi sobrescrito.');
  await inicializarUnidades(tx,empresaId);const un=await unidadeAtiva(tx,empresaId,{sigla:'UN'});
  const cat=await tx.categoria.upsert({where:{empresaId_nome:{empresaId,nome:c.categoria}},create:{empresaId,nome:c.categoria},update:{}});
  const p=await tx.produto.create({data:{empresaId,catalogoBebidaId:id,nome:c.nome,marca:c.marca,fabricante:c.fabricante,grupo:c.categoria,subgrupo:c.subcategoria,descricaoComplementar:c.descricao,ml:c.ml,codigoBarras:base.codigo,unidadeMedida:un.sigla,unidadeMedidaId:un.id,categoriaId:cat.id,precoCusto:d.precoCusto,precoVendaVarejo:d.precoVendaVarejo,estoqueAtual:d.estoqueAtual,estoqueMinimo:d.estoqueMinimo}});
  await registrarPrecos(tx,p.id,'CADASTRO',null,p,funcionarioId);
  if(c.foto)await tx.produtoFoto.create({data:{produtoId:p.id,jpeg:c.foto}});
  const ator=await tx.funcionario.findFirst({where:{id:funcionarioId,empresaId},select:{nome:true}});
  for(const pack of packs){const preco=d.embalagens.find(x=>x.codigoId===pack.id)!.precoVenda;
   const e=await tx.produtoEmbalagem.create({data:{empresaId,produtoId:p.id,nome:pack.nome,codigoBarras:pack.codigo,fatorConversao:pack.fator,precoVenda:preco}});
   await tx.historicoEmbalagem.create({data:{empresaId,produtoId:p.id,embalagemId:e.id,acao:'CADASTRO',novo:json({nome:e.nome,codigoBarras:e.codigoBarras,fatorConversao:e.fatorConversao,precoVenda:e.precoVenda.toFixed(2),ativo:e.ativo,pesoGramas:null,larguraMm:null,alturaMm:null,comprimentoMm:null}),funcionarioId,funcionarioNome:ator?.nome}});
  }
  await tx.logAuditoria.create({data:{empresaId,usuarioId,acao:'IMPORTAR_CATALOGO_BEBFY',entidade:'Produto',entidadeId:String(p.id)}});
  return {id:p.id,nome:p.nome,embalagens:packs.length};
 })}
}
