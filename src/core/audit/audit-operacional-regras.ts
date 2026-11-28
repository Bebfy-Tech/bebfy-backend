// Explicit allowlist of completed operational actions; do not log preview, read or authentication routes.
// Existing transactional audit for employees and settings is kept independent.
const areas:Record<string,{entidade:string;acoes:Record<string,string>}>={
 VendasController:{entidade:'Venda',acoes:{create:'REGISTRAR_VENDA',cancelarVenda:'CANCELAR_VENDA',atualizarEntrega:'ATUALIZAR_ENTREGA',confirmarAcertoDelivery:'ACERTO_DELIVERY'}},
 CaixaController:{entidade:'Caixa',acoes:{abrirCaixa:'ABRIR_CAIXA',adicionarMovimentacao:'MOVIMENTAR_CAIXA',fecharCaixa:'FECHAR_CAIXA'}},
 ProdutosController:{entidade:'Produto',acoes:{create:'CADASTRAR_PRODUTO',update:'ALTERAR_PRODUTO',alterarSituacao:'SITUACAO_PRODUTO',remove:'REMOVER_PRODUTO',salvarFoto:'SALVAR_FOTO_PRODUTO',excluirFoto:'EXCLUIR_FOTO_PRODUTO'}},
 CategoriasController:{entidade:'Categoria',acoes:{create:'CADASTRAR_CATEGORIA',update:'ALTERAR_CATEGORIA',remove:'REMOVER_CATEGORIA'}},
 FornecedoresController:{entidade:'Fornecedor',acoes:{create:'CADASTRAR_FORNECEDOR',update:'ALTERAR_FORNECEDOR',situacao:'SITUACAO_FORNECEDOR',remove:'REMOVER_FORNECEDOR'}},
 LotesController:{entidade:'Lote',acoes:{create:'CADASTRAR_LOTE',remove:'REMOVER_LOTE'}},
 MovimentacoesEstoqueController:{entidade:'Estoque',acoes:{create:'MOVIMENTAR_ESTOQUE'}},
 InventariosController:{entidade:'Inventario',acoes:{criar:'ABRIR_INVENTARIO',salvar:'REGISTRAR_CONTAGEM',salvarLotes:'REGISTRAR_CONTAGEM_LOTES',fechar:'FECHAR_INVENTARIO',cancelar:'CANCELAR_INVENTARIO'}},
 ComprasController:{entidade:'Compra',acoes:{criar:'CADASTRAR_COMPRA',confirmar:'CONFIRMAR_COMPRA',encerrar:'ENCERRAR_COMPRA',receber:'RECEBER_COMPRA',estornar:'ESTORNAR_RECEBIMENTO'}},
 FiadosController:{entidade:'Fiado',acoes:{create:'REGISTRAR_FIADO',registrarPagamento:'RECEBER_FIADO'}},
 ClientesController:{entidade:'Cliente',acoes:{create:'CADASTRAR_CLIENTE',update:'ALTERAR_CLIENTE',situacao:'SITUACAO_CLIENTE',remove:'REMOVER_CLIENTE'}},
 VasilhamesController:{entidade:'Vasilhame',acoes:{criarTipo:'CADASTRAR_TIPO_VASILHAME',associar:'ASSOCIAR_VASILHAME',registrarMovimentacao:'MOVIMENTAR_VASILHAME'}},
 ImportacaoXmlController:{entidade:'ImportacaoXML',acoes:{confirmar:'CONFIRMAR_XML'}},
 UnidadesController:{entidade:'Unidade',acoes:{criar:'CADASTRAR_UNIDADE',editar:'ALTERAR_UNIDADE',situacao:'SITUACAO_UNIDADE',excluir:'EXCLUIR_UNIDADE'}},
 FinanceiroController:{entidade:'Financeiro',acoes:{criarPagar:'CADASTRAR_CONTA_PAGAR',criarReceber:'CADASTRAR_CONTA_RECEBER',baixarPagar:'BAIXAR_CONTA_PAGAR',baixarReceber:'BAIXAR_CONTA_RECEBER',estornarPagar:'ESTORNAR_CONTA_PAGAR',estornarReceber:'ESTORNAR_CONTA_RECEBER',pagar:'QUITAR_CONTA_PAGAR',receber:'QUITAR_CONTA_RECEBER',cancelarPagar:'CANCELAR_CONTA_PAGAR',cancelarReceber:'CANCELAR_CONTA_RECEBER'}},
 MovimentosFinanceirosController:{entidade:'MovimentoFinanceiro',acoes:{transferir:'TRANSFERIR_FINANCEIRO',conciliar:'CONCILIAR_FINANCEIRO',estornar:'ESTORNAR_MOVIMENTO_FINANCEIRO'}},
};
export function acaoOperacional(controller:string,handler:string,method:string){
 if(!['POST','PATCH','PUT','DELETE'].includes(method))return null;
 if(!Object.prototype.hasOwnProperty.call(areas,controller))return null;
 const area=areas[controller];if(!Object.prototype.hasOwnProperty.call(area.acoes,handler))return null;
 return {entidade:area.entidade,acao:area.acoes[handler]};
}
export function idEstrutural(value:unknown):string|null{
 if(typeof value==='number'&&Number.isSafeInteger(value)&&value>0)return String(value);
 return typeof value==='string'&&/^(?:[1-9][0-9]{0,15}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(value)?value:null;
}
