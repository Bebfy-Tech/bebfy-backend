import {describe,it,expect} from 'vitest';
import {apurarEstoqueBi,filtrosEstoqueBi,EntradaEstoqueBi} from './bi-estoque-regras';
const f=filtrosEstoqueBi.parse({dias:30}),base:EntradaEstoqueBi={id:1,nome:'Bebida QA',codigoBarras:null,estoqueAtual:100,estoqueMinimo:10,saidas:300,movimentos:20,saidasInvalidas:0,saldos:[{quantidade:100,reservada:10,avariada:5,quarentena:5,vencida:20,habilitadoVenda:true}]};
describe('BI estoque',()=>{
 it('deduz bloqueios, reserva e vencidos sem presumir sobreposição',()=>{expect(apurarEstoqueBi([base],f).itens[0]).toMatchObject({disponivelEstimado:60,mediaDiaria:'10.000',coberturaDias:'6.0',situacao:'BAIXA_COBERTURA'});});
 it('não considera depósito sem venda e sinaliza reposição',()=>{expect(apurarEstoqueBi([{...base,saldos:[{...base.saldos[0],habilitadoVenda:false}]}],f).itens[0]).toMatchObject({disponivelEstimado:0,situacao:'REPOSICAO'});});
 it('sem demanda não inventa cobertura infinita',()=>{const r=apurarEstoqueBi([{...base,saidas:0,movimentos:0}],f);expect(r.itens[0]).toMatchObject({mediaDiaria:'0.000',coberturaDias:null,situacao:'SEM_SAIDA'});expect(r.indicadores.semSaidaComEstoque).toBe(1);});
 it('não mascara divergência física e movimentos inválidos',()=>{for(const p of [{...base,estoqueAtual:99},{...base,saidasInvalidas:1}])expect(apurarEstoqueBi([p],f).itens[0]).toMatchObject({disponivelEstimado:null,coberturaDias:null,situacao:'INCONSISTENTE'});});
 it('filtra linhas sem alterar indicadores gerais',()=>{const r=apurarEstoqueBi([base],{...f,q:'inexistente'});expect(r.total).toBe(0);expect(r.indicadores.produtos).toBe(1);});
});
