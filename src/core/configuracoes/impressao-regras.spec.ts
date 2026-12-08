import {describe,it,expect} from 'vitest';
import {documentos,padrao,perfilSchema,perfisValidos,impressaoSchema} from './impressao-regras';
describe('Perfis de impressão',()=>{
 it('gera padrões válidos para todos os documentos',()=>{expect(impressaoSchema.safeParse({perfis:perfisValidos(null),revisao:null}).success).toBe(true);expect(Object.keys(perfisValidos(null))).toHaveLength(documentos.length);});
 it('mantem os perfis comerciais independentes e migra preferencias antigas sem sobrescrever',()=>{
  const antigos={venda:{...padrao('venda'),tamanho:12}};
  const novos=perfisValidos(antigos);
  expect(novos.venda.tamanho).toBe(12);
  expect(novos.orcamentoAtacado.papel).toBe('A4');
  expect(novos.pedidoAtacado.papel).toBe('A4');
  expect(novos.orcamentoAtacado).not.toBe(novos.pedidoAtacado);
 });
 it('rejeita medidas inválidas, CSS e margem excessiva',()=>{const p=padrao('venda');for(const v of [{...p,largura:210},{...p,esquerda:40,direita:40},{...p,orientacao:'PAISAGEM'},{...p,css:'body{}'},{...p,tamanho:100}])expect(perfilSchema.safeParse(v).success).toBe(false);});
 it('preserva configurações válidas e normaliza dados antigos',()=>{expect(perfisValidos({venda:{...padrao('venda'),tamanho:12},dre:{papel:'errado'}}).venda.tamanho).toBe(12);expect(perfisValidos({dre:{papel:'errado'}}).dre).toEqual(padrao('dre'));});
});

describe('P07 — homologação dos contratos de impressão',()=>{
 const base=padrao('venda');
 it.each([
  ['58',58,null],['80',80,null],['A4',210,297],['A5',148,210],
  ['PERSONALIZADO',100,180],
 ] as const)('aceita papel %s com dimensões exatas',(papel,largura,altura)=>{
  expect(perfilSchema.safeParse({...base,papel,largura,altura}).success).toBe(true);
 });
 it('valida a área útil nas duas orientações, incluindo os limites',()=>{
  const p={...base,papel:'PERSONALIZADO',largura:60,altura:100,esquerda:20,direita:20,superior:15,inferior:15};
  expect(perfilSchema.safeParse(p).success).toBe(false);
  expect(perfilSchema.safeParse({...p,orientacao:'PAISAGEM'}).success).toBe(true);
  expect(perfilSchema.safeParse({...p,esquerda:15,direita:20}).success).toBe(true);
  expect(perfilSchema.safeParse({...p,esquerda:15.1,direita:20}).success).toBe(false);
  expect(perfilSchema.safeParse({...p,orientacao:'PAISAGEM',superior:15.1}).success).toBe(false);
 });
 it('rejeita papel contínuo em paisagem e valores não finitos',()=>{
  for(const entrada of [
   {...base,papel:'PERSONALIZADO',altura:null,orientacao:'PAISAGEM'},
   {...base,largura:Infinity},{...base,superior:NaN},{...base,tamanho:10.5},
   {...base,papel:'58',largura:58,altura:60},{...base,papel:'A4',largura:210,altura:null},
   {...base,papel:'PERSONALIZADO',largura:39.9},{...base,papel:'PERSONALIZADO',altura:1001},
  ])expect(perfilSchema.safeParse(entrada).success).toBe(false);
 });
 it('mantém todos os perfis independentes e exige o contrato completo na gravação',()=>{
  const perfis=perfisValidos(null);
  expect(new Set(Object.values(perfis)).size).toBe(documentos.length);
  perfis.venda.tamanho=14;
  expect(perfis.fiado.tamanho).toBe(padrao('fiado').tamanho);
  const {venda,...incompletos}=perfis;
  expect(impressaoSchema.safeParse({perfis:incompletos,revisao:null}).success).toBe(false);
  expect(impressaoSchema.safeParse({perfis:{...perfis,desconhecido:venda},revisao:null}).success).toBe(false);
  expect(impressaoSchema.safeParse({perfis,revisao:'invalida'}).success).toBe(false);
  expect(impressaoSchema.safeParse({perfis,revisao:'2026-12-08T12:00:00.000Z'}).success).toBe(true);
 });
 it('normaliza somente o perfil inválido sem perder preferências válidas de outros documentos',()=>{
  const valido={...padrao('compra'),papel:'A5',largura:148,altura:210,endereco:false,operador:false,rodape:false};
  const perfis=perfisValidos({compra:valido,venda:{...base,largura:210},desconhecido:base});
  expect(perfis.compra).toEqual(valido);
  expect(perfis.venda).toEqual(base);
  expect(Object.keys(perfis)).toEqual([...documentos]);
 });
});
