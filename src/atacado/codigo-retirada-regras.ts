import {ConflictException,ServiceUnavailableException} from '@nestjs/common';
import {createHmac,timingSafeEqual} from 'node:crypto';
type PedidoCodigo={id:string;revisao:number;status:string;faseOperacional:string;carregamentoEm:Date|null;reservaAte:Date|null};
// Domain-separated MAC: do not store or expose the credential in ERP projections,
// audit records or JWTs. Revision/physical confirmation changes invalidate it.
export function codigoRetirada(e:number,p:PedidoCodigo,agora=new Date()):string|null{
 if(p.status!=='RESERVADO'||p.faseOperacional!=='CONFERIDO'||!p.carregamentoEm||!p.reservaAte||p.reservaAte<=agora)return null;
 const segredo=process.env.RETIRADA_CODIGO_SECRET||process.env.JWT_SECRET;
 if(!segredo)throw new ServiceUnavailableException('Código de retirada temporariamente indisponível.');
 return createHmac('sha256',segredo).update(JSON.stringify(['bebfy:retirada:v1',e,p.id,p.revisao,p.carregamentoEm.toISOString(),p.reservaAte.toISOString()])).digest('hex').slice(0,12).toUpperCase();
}
export function exigirCodigoRetirada(e:number,p:PedidoCodigo,informado?:string){
 const esperado=codigoRetirada(e,p);
 if(!esperado||!informado||!(/^[A-F0-9]{12}$/).test(informado)||!timingSafeEqual(Buffer.from(esperado),Buffer.from(informado)))throw new ConflictException('Código de retirada inválido ou vencido. Solicite ao comprador a atualização do pedido.');
}
