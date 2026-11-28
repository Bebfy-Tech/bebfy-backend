import {Body,Controller,Get,Put,Req,UseGuards,BadRequestException,Header} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service';
import {JwtAuthGuard} from '../auth/jwt-auth.guard';
import {TenantGuard} from '../../common/guards/tenant.guard';
import {CurrentTenant} from '../../common/decorators/current-tenant.decorator';
import {exigirEditor} from './configuracoes-regras';
import {logoSchema,validarLogo} from './logo-comprovante-regras';
@Controller('configuracoes/logo-comprovante')
@UseGuards(JwtAuthGuard,TenantGuard)
export class LogoComprovanteController{
 constructor(private readonly prisma:PrismaService){}
 @Get()
 @Header('Cache-Control','no-store')
 async consultar(@CurrentTenant() empresaId:number){
  const logo=await this.prisma.logoComprovante.findUnique({where:{empresaId}});
  return {base64:logo?.jpeg?Buffer.from(logo.jpeg).toString('base64'):null,exibir:logo?.exibir??false};
 }
 @Put()
 async salvar(@CurrentTenant() empresaId:number,@Req() req:any,@Body() body:unknown){
  exigirEditor(req.user.cargo);
  const dto=logoSchema.safeParse(body);
  if(!dto.success)throw new BadRequestException('Dados do logotipo inválidos.');
  const jpeg=validarLogo(dto.data.base64,dto.data.exibir);
  await this.prisma.$transaction(async tx=>{
   const usuario=await tx.usuario.findFirst({where:{id:req.user.id,ativo:true,funcionario:{empresaId,ativo:true}},select:{funcionario:{select:{cargo:true}}}});
   exigirEditor(usuario?.funcionario.cargo);
   await tx.logoComprovante.upsert({where:{empresaId},create:{empresaId,jpeg,exibir:dto.data.exibir},update:{jpeg,exibir:dto.data.exibir}});
   await tx.logAuditoria.create({data:{empresaId,usuarioId:req.user.id,acao:'CONFIGURACOES_LOGO_COMPROVANTE',entidade:'LogoComprovante',entidadeId:String(empresaId),detalhes:JSON.stringify({possuiLogo:!!jpeg,exibir:dto.data.exibir})}});
  });
  return {base64:dto.data.base64,exibir:dto.data.exibir};
 }
}
