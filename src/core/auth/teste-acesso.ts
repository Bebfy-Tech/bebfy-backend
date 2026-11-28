export function testeExpirado(empresa:{status:string;testeAte?:Date|null}, agora=Date.now()):boolean {
 return empresa.status==='EM_TESTE' && !!empresa.testeAte && empresa.testeAte.getTime()<=agora;
}
