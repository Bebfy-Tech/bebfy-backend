import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Patch,Post,Query,Req,StreamableFile,UseGuards} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import {z} from 'zod';
import {PortalB2BAcessoService} from './portal-b2b-acesso.service';
import {PortalB2BContasService} from './portal-b2b-contas.service';
import {PortalB2BEmailService} from './portal-b2b-email.service';
import {PortalB2BEntregaService} from './portal-b2b-entrega.service';
import {PortalB2BCompradorGuard} from './portal-b2b-comprador.guard';
import {PortalB2BLeituraService} from './portal-b2b-leitura.service';
import {PortalB2BEstudioService} from './portal-b2b-estudio.service';
import {PortalB2BPerfilService} from './portal-b2b-perfil.service';
import {PortalB2BCarrinhoService} from './portal-b2b-carrinho.service';
import {PortalB2BFinanceiroService} from './portal-b2b-financeiro.service';
import {id} from './comercial.dto';
function validar<T>(schema:z.ZodType<T>,dados:unknown):T{const v=schema.safeParse(dados);if(!v.success)throw new BadRequestException('Dados inválidos.');return v.data;}
const pag=z.coerce.number().int().min(1).max(100000);
const lim=z.coerce.number().int().min(1).max(50);
type ReqPortal={empresa?:{id:number};headers:{authorization?:string};compradorPortal:Readonly<{empresaId:number;compradorId:string;perfilId:string}>};
@Controller('atacado/portal-b2b/loja')
export class PortalB2BLojaController{
 constructor(private readonly acesso:PortalB2BAcessoService,private readonly contas:PortalB2BContasService,private readonly leitura:PortalB2BLeituraService,private readonly estudio:PortalB2BEstudioService,private readonly perfil:PortalB2BPerfilService,private readonly carrinho:PortalB2BCarrinhoService,private readonly financeiro:PortalB2BFinanceiroService,private readonly email:PortalB2BEmailService,private readonly entrega:PortalB2BEntregaService){}
 // Module remains unavailable. Rate limits also apply before the effective module check.
 private async empresa(req:ReqPortal){const e=req.empresa?.id??0;await this.acesso.exigirEmpresa(e);return e;}
 @Post('cadastro')
 @HttpCode(200)
 @Throttle({strict:{limit:3,ttl:60000}})
 @Header('Cache-Control','private, no-store')
 async cadastrar(@Req() req:ReqPortal,@Body() body:unknown){return this.email.cadastrar(await this.empresa(req),body);}
 @Post('confirmacao/reenviar')
 @HttpCode(200)
 @Throttle({strict:{limit:3,ttl:60000}})
 @Header('Cache-Control','private, no-store')
 async reenviar(@Req() req:ReqPortal,@Body() body:unknown){
  const e=await this.empresa(req),d=validar(z.object({email:z.string().trim().max(254).email()}).strict(),body);
  return this.email.reenviar(e,d.email);
 }
 @Post('recuperacao/solicitar')
 @HttpCode(200)
 @Throttle({strict:{limit:3,ttl:60000}})
 @Header('Cache-Control','private, no-store')
 async recuperar(@Req() req:ReqPortal,@Body() body:unknown){
  const e=await this.empresa(req),d=validar(z.object({email:z.string().trim().max(254).email()}).strict(),body);
  return this.email.recuperar(e,d.email);
 }
 @Post('confirmacao')
 @HttpCode(200)
 @Throttle({strict:{limit:5,ttl:60000}})
 @Header('Cache-Control','private, no-store')
 async confirmar(@Req() req:ReqPortal,@Body() body:unknown){
  const e=await this.empresa(req),d=validar(z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/),senha:z.string().min(12).max(72)}).strict(),body);
  return this.contas.confirmarEmail(e,d.token,d.senha);
 }
 @Post('recuperacao/confirmar')
 @HttpCode(200)
 @Throttle({strict:{limit:5,ttl:60000}})
 @Header('Cache-Control','private, no-store')
 async redefinir(@Req() req:ReqPortal,@Body() body:unknown){
  const e=await this.empresa(req),d=validar(z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/),senha:z.string().min(12).max(72)}).strict(),body);
  return this.contas.redefinirSenha(e,d.token,d.senha);
 }
 @Post('login')
 @HttpCode(200)
 @Throttle({strict:{limit:5,ttl:60000}})
 @Header('Cache-Control','private, no-store')
 async login(@Req() req:ReqPortal,@Body() body:unknown){
  const e=req.empresa?.id??0;
  await this.acesso.exigirEmpresa(e);
  const d=validar(z.object({email:z.string().trim().max(254).email(),senha:z.string().min(12).max(72)}).strict(),body);
  return this.contas.autenticar(e,d.email,d.senha);
 }
 @Post('logout')
 @HttpCode(200)
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 sair(@Req() req:ReqPortal){return this.contas.sair(req.compradorPortal.empresaId,req.headers.authorization!.slice(7));}
 @Get('entrega')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 consultarEntrega(@Req() req:ReqPortal,@Query('cep') cep?:string){return this.entrega.consultarComprador(req.compradorPortal,this.token(req),cep);}
 @Get('visual')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 visual(@Req() req:ReqPortal){return this.estudio.visualPublicado(req.compradorPortal.empresaId);}
 @Get('catalogo')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 catalogo(@Req() req:ReqPortal,@Query('pagina') pagina?:string,@Query('limite') limite?:string,@Query('q') q?:string,@Query('categoriaId') categoriaId?:string,@Query('somenteOfertas') somenteOfertas?:string){return this.leitura.catalogo(req.compradorPortal,validar(pag,pagina??1),validar(lim,limite??20),validar(z.string().trim().max(160),q??''),validar(z.string().max(100),categoriaId??''),validar(z.enum(['true','false']),somenteOfertas??'false')==='true');}
 @Get('categorias')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 categorias(@Req() req:ReqPortal,@Query('pagina') pagina?:string,@Query('limite') limite?:string){return this.leitura.categorias(req.compradorPortal,validar(pag,pagina??1),validar(lim,limite??30));}
 @Get('catalogo/:id/foto')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 @Header('X-Content-Type-Options','nosniff')
 async foto(@Req() req:ReqPortal,@Param('id') produtoId:string){const jpeg=await this.leitura.foto(req.compradorPortal,validar(z.coerce.number().int().min(1).max(2147483647),produtoId));return new StreamableFile(jpeg,{type:'image/jpeg',disposition:'inline'});}
 @Get('conta')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 conta(@Req() req:ReqPortal){return this.perfil.meusDados(req.compradorPortal);}
 @Get('enderecos')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 enderecos(@Req() req:ReqPortal){return this.perfil.enderecos(req.compradorPortal);}
 @Get('combos')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 listarCombos(@Req() req:ReqPortal,@Query('pagina') pagina?:string){return this.carrinho.listarCombos(req.compradorPortal,validar(pag,pagina??1));}
 @Post('combos/cotar')
 @HttpCode(200)
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 @Throttle({strict:{limit:20,ttl:60000}})
 cotarCombo(@Req() req:ReqPortal,@Body() body:unknown){return this.carrinho.cotarCombo(req.compradorPortal,body,this.token(req));}
 @Patch('carrinho/combo')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 @Throttle({strict:{limit:20,ttl:60000}})
 selecionarCombo(@Req() req:ReqPortal,@Body() body:unknown){return this.carrinho.selecionarCombo(req.compradorPortal,body,this.token(req));}
 @Get('carrinho')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 consultarCarrinho(@Req() req:ReqPortal){return this.carrinho.consultar(req.compradorPortal);}
 @Get('pedidos')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 pedidos(@Req() req:ReqPortal,@Query('pagina') pagina?:string,@Query('limite') limite?:string){return this.carrinho.listarPedidos(req.compradorPortal,validar(pag,pagina??1),validar(lim,limite??20));}
 @Get('notificacoes')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 notificacoes(@Req() req:ReqPortal,@Query('pagina') pagina?:string,@Query('limite') limite?:string){return this.carrinho.notificacoes(req.compradorPortal,validar(pag,pagina??1),validar(lim,limite??20));}
 @Patch('notificacoes/:id/lida')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 lerNotificacao(@Req() req:ReqPortal,@Param('id') notificacaoId:string){return this.carrinho.lerNotificacao(req.compradorPortal,validar(id,notificacaoId),this.token(req));}
 @Get('pedidos/:id')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 pedido(@Req() req:ReqPortal,@Param('id') pedidoId:string){return this.carrinho.detalhe(req.compradorPortal,validar(id,pedidoId));}
 @Get('financeiro')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 resumo(@Req() req:ReqPortal){return this.financeiro.resumo(req.compradorPortal);}
 @Get('financeiro/titulos')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 titulos(@Req() req:ReqPortal,@Query('pagina') pagina?:string,@Query('limite') limite?:string){return this.financeiro.titulos(req.compradorPortal,validar(pag,pagina??1),validar(lim,limite??20));}
 @Get('financeiro/pagamentos')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 pagamentos(@Req() req:ReqPortal,@Query('pagina') pagina?:string,@Query('limite') limite?:string){return this.financeiro.pagamentos(req.compradorPortal,validar(pag,pagina??1),validar(lim,limite??20));}
 @Get('financeiro/comprovantes/:id')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 comprovante(@Req() req:ReqPortal,@Param('id') baixaId:string){return this.financeiro.comprovante(req.compradorPortal,validar(id,baixaId));}
 @Get('financeiro/retornaveis')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 retornaveis(@Req() req:ReqPortal){return this.financeiro.retornaveis(req.compradorPortal);}
 @Get('pedidos/:id/financeiro')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 financeiroPedido(@Req() req:ReqPortal,@Param('id') pedidoId:string){return this.financeiro.financeiroPedido(req.compradorPortal,validar(id,pedidoId));}
 @Get('pedidos/:id/pagamentos')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 pagamentosPedido(@Req() req:ReqPortal,@Param('id') pedidoId:string,@Query('pagina') pagina?:string,@Query('limite') limite?:string){return this.financeiro.pagamentos(req.compradorPortal,validar(pag,pagina??1),validar(lim,limite??20),validar(id,pedidoId));}
 @Get('pedidos/:id/comprovantes/:baixaId')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 comprovantePedido(@Req() req:ReqPortal,@Param('id') pedidoId:string,@Param('baixaId') baixaId:string){return this.financeiro.comprovante(req.compradorPortal,validar(id,baixaId),validar(id,pedidoId));}
 // HTTP writes explicitly carry the guard-validated token into the business transaction.
 private token(req:ReqPortal){return req.headers.authorization?.slice(7)??'';}
 @Patch('carrinho')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 salvarCarrinho(@Req() req:ReqPortal,@Body() body:unknown){return this.carrinho.salvar(req.compradorPortal,body,this.token(req));}
 @Post('carrinho/revisar')
 @HttpCode(200)
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 revisarPedido(@Req() req:ReqPortal,@Body() body:unknown){return this.carrinho.revisarPedido(req.compradorPortal,body,this.token(req));}
 @Post('carrinho/enviar')
 @HttpCode(200)
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 enviarPedido(@Req() req:ReqPortal,@Body() body:unknown){return this.carrinho.enviarPedido(req.compradorPortal,body,this.token(req));}
 @Patch('pedidos/:id/terceiro-retirada')
 @Throttle({strict:{limit:10,ttl:60000}})
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 autorizarTerceiro(@Req() req:ReqPortal,@Param('id') pedidoId:string,@Body() body:unknown){return this.carrinho.autorizarTerceiro(req.compradorPortal,validar(id,pedidoId),body,this.token(req));}
 @Patch('pedidos/:id/cancelar')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 cancelar(@Req() req:ReqPortal,@Param('id') pedidoId:string,@Body() body:unknown){return this.carrinho.cancelarPedido(req.compradorPortal,validar(id,pedidoId),body,this.token(req));}
 @Get('pedidos/:id/recompra')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 recompra(@Req() req:ReqPortal,@Param('id') pedidoId:string){return this.carrinho.revisarRecompra(req.compradorPortal,validar(id,pedidoId));}
 @Patch('conta')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 editarConta(@Req() req:ReqPortal,@Body() body:unknown){return this.perfil.editarDados(req.compradorPortal,body,this.token(req));}
 @Post('enderecos')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 criarEndereco(@Req() req:ReqPortal,@Body() body:unknown){return this.perfil.salvarEndereco(req.compradorPortal,body,undefined,this.token(req));}
 @Patch('enderecos/:id')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 editarEndereco(@Req() req:ReqPortal,@Param('id') enderecoId:string,@Body() body:unknown){return this.perfil.salvarEndereco(req.compradorPortal,body,validar(id,enderecoId),this.token(req));}
 @Patch('enderecos/:id/inativar')
 @UseGuards(PortalB2BCompradorGuard)
 @Header('Cache-Control','private, no-store')
 inativarEndereco(@Req() req:ReqPortal,@Param('id') enderecoId:string,@Body() body:unknown){return this.perfil.inativarEndereco(req.compradorPortal,validar(id,enderecoId),body,this.token(req));}
}
