import {Injectable,Logger,OnModuleInit,OnModuleDestroy,ConflictException} from '@nestjs/common';
import {PrismaService} from '../core/prisma/prisma.service';
import {PedidosService} from './pedidos.service';
@Injectable()
export class ReservasExpiracaoService implements OnModuleInit,OnModuleDestroy{
 private timer?:ReturnType<typeof setInterval>;
 private running=false;
 private readonly logger=new Logger(ReservasExpiracaoService.name);
 constructor(private readonly db:PrismaService,private readonly pedidos:PedidosService){}
 onModuleInit(){if(process.env.BEBFY_PEDIDOS_ATACADO_ENABLED!=='true')return;this.timer=setInterval(()=>void this.executar(),60000);this.timer.unref();void this.executar()}
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}
 async executar(){
  if(this.running)return;
  this.running=true;
  try{
   const rows=await this.db.pedidoAtacado.findMany({where:{status:'RESERVADO',faseOperacional:'AGUARDANDO',reservaAte:{lte:new Date()}},orderBy:[{reservaAte:'asc'},{id:'asc'}],take:50,select:{id:true,empresaId:true,revisao:true}});
   for(const p of rows){
    try{await this.pedidos.liberar(p.empresaId,'SISTEMA',p.id,p.revisao,'Expiração automática da reserva.',true)}
    catch(e){if(!(e instanceof ConflictException))this.logger.error('Falha ao liberar reserva vencida. A operação será reavaliada.');else this.logger.warn('Reserva concorrente ou inconsistente.')}
   }
  }catch{this.logger.error('Falha na rotina de expiração de reservas.')}
  finally{this.running=false}
 }
}
