import {ConflictException,Injectable,Logger,ServiceUnavailableException} from '@nestjs/common';
import {PrismaService} from '../core/prisma/prisma.service';
import {PortalB2BContasService} from './portal-b2b-contas.service';
type Tipo='confirmar'|'recuperar';
type Config={apiKey:string;from:string;url:URL};
const resposta={mensagem:'Se a solicitação for elegível, você receberá instruções no e-mail informado. Confira também o spam.'};
@Injectable()
export class PortalB2BEmailService{
 private readonly logger=new Logger(PortalB2BEmailService.name);
 constructor(private readonly db:PrismaService,private readonly contas:PortalB2BContasService){}
 private async config(empresaId:number):Promise<Config>{
  const apiKey=process.env.RESEND_API_KEY?.trim(),from=process.env.RESEND_FROM_EMAIL?.trim(),base=process.env.FRONTEND_PUBLIC_URL;
  try{
   if(!apiKey||!from||!base)throw Error();
   const origin=new URL(base);
   const local=process.env.NODE_ENV!=='production'&&origin.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(origin.hostname);
   if((origin.protocol!=='https:'&&!local)||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=='/')throw Error();
   const e=await this.db.empresa.findUnique({where:{id:empresaId},select:{slug:true,subdominio:true}});
   const slug=e?.subdominio||e?.slug;
   if(!slug||slug.length>60||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error();
   return {apiKey,from,url:new URL('/'+slug+'/loja',origin)};
  }catch{throw new ServiceUnavailableException('Envio de e-mail indisponível. Contate a distribuidora.');}
 }
 private async entregar(config:Config,email:string,token:string,tipo:Tipo){
  const link=new URL(config.url.toString());
  // Fragment stays out of server access logs and HTTP referrer.
  link.hash=tipo+'='+token;
  const confirmar=tipo==='confirmar';
  try{
   const r=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},body:JSON.stringify({from:config.from,to:[email],subject:confirmar?'Bebfy · Confirme seu e-mail':'Bebfy · Recuperação de acesso do comprador',text:(confirmar?'Confirme seu e-mail e defina a senha de comprador. A conta ficará aguardando aprovação da distribuidora. Link válido por 30 minutos: ':'Defina uma nova senha de comprador. Link válido por 20 minutos: ')+link.toString()+'\nSe não solicitou, ignore esta mensagem.'}),signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error();
  }catch{
   // No recipient, token, provider payload, or API key in logs. Keep account cooldown.
   this.logger.warn('Falha no envio de e-mail do portal. Reenvio disponível após intervalo de segurança.');
  }
 }
 // Internal adapter; HTTP caller must check effective module and IP rate limit first.
 async cadastrar(e:number,dados:unknown){
  const cfg=await this.config(e);
  try{const r=await this.contas.solicitar(e,dados);await this.entregar(cfg,r.conta.email,r.tokenEntrega,'confirmar');}
  catch(err){if(!(err instanceof ConflictException))throw err;}
  return resposta;
 }
 async reenviar(e:number,email:string){
  const cfg=await this.config(e),r=await this.contas.reenviarConfirmacao(e,email);
  if(r)await this.entregar(cfg,r.email,r.tokenEntrega,'confirmar');
  return resposta;
 }
 async recuperar(e:number,email:string){
  const cfg=await this.config(e),r=await this.contas.solicitarRecuperacao(e,email);
  if(r)await this.entregar(cfg,r.email,r.tokenEntrega,'recuperar');
  return resposta;
 }
}
