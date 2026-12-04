import {describe,it,expect} from 'vitest';
import {apurarRetorno,apurarTitulo,conferirRecebimentos,concluirAcertoDto} from './acerto-carga-regras';
const linhas=[{itemId:'item-1',loteId:1,quantidade:10}];
const retorno=(q:number,status='APLICADA')=>({status,linhas:[{...linhas[0],quantidade:q}],valor:q*10,reduzido:q*10,reembolso:0});
describe('Acerto de carga: conferência e conciliação',()=>{
 it('bloqueia entrega frustrada sem retorno completo e conferência pendente',()=>{
  expect(apurarRetorno(linhas,[retorno(3)],'FRUSTRADA').faltantes).toBe(7);
  expect(apurarRetorno(linhas,[retorno(3,'CONFERIDA')],'ENTREGUE').bloqueios).toHaveLength(1);
  expect(apurarRetorno(linhas,[retorno(10)],'FRUSTRADA').bloqueios).toEqual([]);
  expect(()=>apurarRetorno(linhas,[retorno(11)],'FRUSTRADA')).toThrow('incompatível');
  expect(apurarRetorno(linhas,[retorno(3,'CANCELADA')],'ENTREGUE').unidadesRetornadas).toBe(0);
 });
 it('aceita prazo aberto, bloqueia à vista não quitado e valida devolução integral',()=>{
  const r=apurarRetorno(linhas,[],'ENTREGUE'),conta={valor:100,valorBaixado:20,status:'PENDENTE'};
  expect(apurarTitulo(100,r,conta,'PRAZO',0).bloqueios).toEqual([]);
  expect(apurarTitulo(100,r,conta,'AVISTA',0).bloqueios).toContain('Pedido à vista ainda não quitado.');
  const integral=apurarRetorno(linhas,[retorno(10)],'FRUSTRADA');
  expect(apurarTitulo(100,integral,{valor:0,valorBaixado:0,status:'CANCELADO'},'PRAZO',0).bloqueios).toEqual([]);
  expect(apurarTitulo(100,integral,conta,'PRAZO',0).bloqueios.length).toBeGreaterThan(0);
 });
 it('reconcilia reembolso sem simular saída de caixa',()=>{
  const r=apurarRetorno(linhas,[{...retorno(10),reduzido:0,reembolso:100}],'FRUSTRADA');
  const f=apurarTitulo(100,r,{valor:100,valorBaixado:100,status:'PAGO'},'AVISTA',30);
  expect(f.bloqueios).toEqual([]);expect(f.reembolsoPendente.toString()).toBe('70');
 });
 it('exige classificação completa, evita duplicidade e compara por forma de pagamento',()=>{
  const baixas=[{id:'b1',forma:'DINHEIRO' as const,valor:25.5},{id:'b2',forma:'PIX' as const,valor:40}];
  const d={recebimentos:[{baixaId:'b1',origem:'MOTORISTA' as const},{baixaId:'b2',origem:'EMPRESA' as const}],conferencia:[{forma:'DINHEIRO' as const,valor:25.5}]};
  expect(conferirRecebimentos(baixas,d).esperado.toString()).toBe('25.5');
  expect(()=>conferirRecebimentos(baixas,{...d,recebimentos:d.recebimentos.slice(0,1)})).toThrow('Classifique todos');
  expect(()=>conferirRecebimentos(baixas,{...d,recebimentos:[d.recebimentos[0],d.recebimentos[0]]})).toThrow('duplicada');
  expect(()=>conferirRecebimentos(baixas,{...d,conferencia:[{forma:'PIX',valor:25.5}]})).toThrow('divergências');
  expect(concluirAcertoDto.safeParse({...d,revisao:0,assinatura:'a'.repeat(64),observacao:'Conferido QA'}).success).toBe(true);
 });
});
