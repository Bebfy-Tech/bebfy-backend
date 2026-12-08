import {normalizarDocumento,validarDocumento} from '../../varejo/clientes/documento';
export type CadastroDocumento='CLIENTE'|'FUNCIONARIO'|'FORNECEDOR'|'EMPRESA'|'CONFIG_GLOBAL';
export type LinhaDocumento={documento:string|null;tipoPessoa?:string|null};
export type ContagensDocumento={total:number;ausentes:number;invalidos:number;validos:number;naoNormalizados:number};
export function contagensVazias():ContagensDocumento{return {total:0,ausentes:0,invalidos:0,validos:0,naoNormalizados:0};}
export function acumularDocumento(c:ContagensDocumento,cadastro:CadastroDocumento,linha:LinhaDocumento){
 c.total++;
 const raw=linha.documento;
 if(raw===null||raw.trim()===''){
  if(cadastro==='FUNCIONARIO'||cadastro==='FORNECEDOR')c.invalidos++;else c.ausentes++;
  return;
 }
 const doc=normalizarDocumento(raw);
 if(doc!==raw)c.naoNormalizados++;
 try{
  const validado=validarDocumento(raw);
  if(!validado||(cadastro==='FUNCIONARIO'&&validado.length!==11)||
   (['CLIENTE','FORNECEDOR'].includes(cadastro)&&((linha.tipoPessoa==='FISICA'&&validado.length!==11)||(linha.tipoPessoa==='JURIDICA'&&validado.length!==14)))){c.invalidos++;return;}
  c.validos++;
 }catch{c.invalidos++;}
}
