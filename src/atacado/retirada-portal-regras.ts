import {BadRequestException,ConflictException} from '@nestjs/common';
import {snapshotEntregaPortal} from './portal-b2b-entrega.service';
export function modalidadeOperacional(condicoes:unknown):'ENTREGA'|'RETIRADA'{
 if(!condicoes||typeof condicoes!=='object'||Array.isArray(condicoes))throw new ConflictException('Condições originais do pedido indisponíveis.');
 if(!('entregaPortal' in condicoes))return 'ENTREGA';
 const r=snapshotEntregaPortal.safeParse(condicoes.entregaPortal);
 if(!r.success)throw new ConflictException('Modalidade original do pedido inconsistente.');
 return r.data.modalidade;
}
export function validarRecebedorRetirada(condicoes:unknown,recebedor?:string){
 const modalidade=modalidadeOperacional(condicoes);
 if(modalidade==='ENTREGA'){
  if(recebedor!==undefined)throw new ConflictException('Pedido de entrega não aceita retirada presencial.');
  return null;
 }
 if(recebedor===undefined)throw new ConflictException('Use a confirmação específica de retirada presencial.');
 const nome=recebedor.trim();
 if(nome.length<2||nome.length>120||/[\u0000-\u001f\u007f]/.test(nome))throw new BadRequestException('Informe o nome de quem recebeu as mercadorias.');
 return nome;
}
